# FX Trading App — Backend

A production-grade FX trading backend built with **NestJS**, **TypeORM**, and **PostgreSQL**.  
Users can register, verify their email, fund multi-currency wallets, and trade/convert currencies at real-time FX rates.

---

## Table of Contents

1. [Features](#features)
2. [Tech Stack](#tech-stack)
3. [Architecture Overview](#architecture-overview)
4. [Setup Instructions](#setup-instructions)
5. [API Documentation](#api-documentation)
6. [Key Assumptions](#key-assumptions)
7. [Architectural Decisions](#architectural-decisions)
8. [Security Considerations](#security-considerations)
9. [Scalability Notes](#scalability-notes)
10. [Running Tests](#running-tests)

---

## Features

- **User Registration & Email Verification** — OTP sent via SMTP; only verified users access trading features
- **Role-Based Access** — `user` and `admin` roles via JWT claims
- **Multi-Currency Wallet** — 12 supported currencies: NGN, USD, EUR, GBP, CAD, JPY, AUD, CHF, CNY, ZAR, GHS, KES
- **Wallet Funding** — fund in any supported currency with idempotency key support
- **Currency Conversion** — convert between any two supported currencies using live FX rates
- **NGN Trading** — dedicated trade endpoint enforcing NGN involvement (Naira ↔ foreign currency)
- **Real-time FX Rates** — via [ExchangeRate-API](https://www.exchangerate-api.com), cached in-memory, with DB fallback
- **Transaction History** — full audit trail with pagination and filtering by type, status, currency, date
- **Idempotency** — duplicate funding/conversion/trade requests are safely deduplicated
- **Atomic Operations** — all balance mutations run inside serializable DB transactions with row-level locks
- **Rate Limiting** — per-endpoint throttling via `@nestjs/throttler`
- **Swagger UI** — auto-generated interactive docs at `/api/docs`

---

## Tech Stack

| Layer          | Technology                                     |
|----------------|------------------------------------------------|
| Framework      | NestJS 11                                      |
| Language       | TypeScript 5                                   |
| ORM            | TypeORM 0.3                                    |
| Database       | PostgreSQL 15                                  |
| Caching        | Redis                                          |
| Authentication | JWT (passport-jwt) + bcrypt                    |
| Mail           | Nodemailer (Gmail SMTP or any provider)        |
| FX Rates       | ExchangeRate-API v6                            |
| Validation     | class-validator + class-transformer            |
| Docs           | Swagger / OpenAPI 3                            |
| Testing        | Jest + @nestjs/testing                         |

---

## Architecture Overview

```
src/
├── config/                         # Typed configuration namespaces
├── database/                       # DatabaseModule, DataSource, migrations/
├── modules/
│   ├── auth/
│   │   ├── application/
│   │   │   ├── dtos/               # RegisterDto, LoginDto, VerifyEmailDto, ...
│   │   │   └── services/           # AuthService
│   │   ├── infrastructure/
│   │   │   ├── guards/             # JwtAuthGuard, RolesGuard
│   │   │   └── strategies/         # JwtStrategy (passport)
│   │   ├── presentation/
│   │   │   └── controllers/        # AuthController
│   │   └── auth.module.ts
│   ├── fx/
│   │   ├── application/
│   │   │   └── services/           # FxService (live rates + cache + DB fallback)
│   │   ├── infrastructure/
│   │   │   └── entities/           # FxRate entity
│   │   ├── presentation/
│   │   │   └── controllers/        # FxController
│   │   └── fx.module.ts
│   ├── transaction/
│   │   ├── application/
│   │   │   └── services/           # TransactionsService (history + stats)
│   │   ├── infrastructure/
│   │   │   └── entities/           # Transaction entity
│   │   ├── presentation/
│   │   │   └── controllers/        # TransactionsController
│   │   └── transaction.module.ts
│   ├── user/
│   │   ├── application/
│   │   │   └── services/           # UsersService
│   │   ├── infrastructure/
│   │   │   └── entities/           # User entity, OtpVerification entity
│   │   └── user.module.ts
│   └── wallet/
│       ├── application/
│       │   ├── dtos/               # FundWalletDto, ConvertCurrencyDto, TradeDto
│       │   └── services/           # WalletService (fund/convert/trade)
│       ├── infrastructure/
│       │   └── entities/           # WalletBalance entity
│       ├── presentation/
│       │   └── controllers/        # WalletController
│       └── wallet.module.ts
├── shared/                         # Shared filters, interceptors, decorators, services
├── app.module.ts
└── main.ts                         # Bootstrap: helmet, CORS, ValidationPipe, Swagger
```

This follows a **layered modular architecture** where each module is self-contained and divided into four layers:
- **Application** — business logic (services, DTOs)
- **Infrastructure** — database concerns (repositories)
- **Domain** — domain logic (entities, value objects)
- **Presentation** — HTTP layer (controllers)

### Request Flow (Trade Example)

```
Client → POST /api/v1/wallet/trade
  → JwtAuthGuard (validate Bearer token)
  → RolesGuard (check role if required)
  → ThrottlerGuard (rate limit)
  → ValidationPipe (DTO validation)
  → WalletController.trade()
  → WalletService.trade()
      ├── Idempotency check (transactionRepo)
      ├── FxService.convertAmount()  ← live rate fetch (outside DB transaction)
      ├── DataSource.createQueryRunner() → BEGIN SERIALIZABLE
      ├── SELECT ... FOR UPDATE (row-level lock on source WalletBalance)
      ├── Insufficient balance check
      ├── INSERT transaction (PENDING)
      ├── UPDATE source balance (decrement, with CHECK constraint guard)
      ├── UPDATE target balance (increment)
      ├── UPDATE transaction (COMPLETED)
      └── COMMIT / ROLLBACK on error
  → ResponseInterceptor wraps result { success, data, timestamp }
  → Client
```

---

## Setup Instructions

### Prerequisites

- Node.js ≥ 20
- PostgreSQL 15
- Redis
- An ExchangeRate-API key (free tier: https://www.exchangerate-api.com)
- A Gmail App Password (or any SMTP credentials)

### 1. Clone & Install

```bash
git clone <repo-url>
cd fx-trading-app
pnpm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your values:

```env
# Required
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your_db_password
DB_NAME=fx_trading_db

JWT_SECRET=change-this-to-a-long-random-string

MAIL_HOST=smtp.gmail.com
MAIL_PORT=587
MAIL_USER=your@gmail.com
MAIL_PASSWORD=your-app-password

FX_API_KEY=your-exchangerate-api-key
```

### 3a. Run Locally

```bash
# Ensure PostgreSQL is running, then:
pnpm run start:dev
```
This starts the app, PostgreSQL, and Redis.  
App available at: `http://localhost:3000/api/v1`  
Swagger UI: `http://localhost:3000/api/docs`

`synchronize: true` is enabled in development — TypeORM will create tables automatically.

### 4. Run Migrations (Production)

```bash
pnpm run migration:run
```

---

## API Documentation

Swagger UI is available at **`http://localhost:3000/api/docs`** (non-production only).

### Base URL
```
http://localhost:3000/api/v1
```

### Authentication
All endpoints except `/auth/*` require:
```
Authorization: Bearer <accessToken>
```

---

### Auth Endpoints

#### `POST /auth/register`
Register a new user. Triggers OTP email.

**Request Body:**
```json
{
  "email": "user@example.com",
  "firstName": "John",
  "lastName": "Doe",
  "password": "Password123!"
}
```

**Response `201`:**
```json
{
  "success": true,
  "data": {
    "user": { "id": "uuid", "email": "user@example.com", ... },
    "message": "Registration successful. Please check your email for the verification OTP."
  }
}
```

---

#### `POST /auth/verify`
Verify email with OTP. Returns JWT on success.

```json
{ "email": "user@example.com", "otp": "123456" }
```

---

#### `POST /auth/login`
Login with email + password.

```json
{ "email": "user@example.com", "password": "Password123!" }
```

**Response:**
```json
{
  "success": true,
  "data": {
    "user": { ... },
    "tokens": {
      "accessToken": "eyJ...",
      "tokenType": "Bearer",
      "expiresIn": "7d"
    }
  }
}
```

---

#### `POST /auth/resend-otp`
Resend email verification OTP.
```json
{ "email": "user@example.com" }
```

---

#### `POST /auth/forgot-password`
Request a password reset OTP.
```json
{ "email": "user@example.com" }
```

---

#### `POST /auth/reset-password`
Reset password using OTP.
```json
{ "email": "user@example.com", "otp": "654321", "newPassword": "NewPass123!" }
```

---

### Wallet Endpoints

All require `Authorization: Bearer <token>`.

#### `GET /wallet`
Get all wallet balances.

**Response:**
```json
{
  "success": true,
  "data": {
    "userId": "uuid",
    "balances": [
      { "currency": "NGN", "balance": "50000.00000000", "updatedAt": "..." },
      { "currency": "USD", "balance": "100.00000000", "updatedAt": "..." }
    ]
  }
}
```

---

#### `POST /wallet/fund`
Fund wallet in any supported currency.

```json
{
  "amount": 50000,
  "currency": "NGN",
  "description": "Bank transfer",
  "idempotencyKey": "unique-request-id-123"
}
```

---

#### `POST /wallet/convert`
Convert between any two currencies using live FX rates.

```json
{
  "fromCurrency": "NGN",
  "toCurrency": "USD",
  "amount": 1000,
  "idempotencyKey": "convert-abc-123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "id": "tx-uuid",
    "type": "conversion",
    "status": "completed",
    "fromCurrency": "NGN",
    "toCurrency": "USD",
    "fromAmount": "1000.00000000",
    "toAmount": "0.64516000",
    "rate": "0.00064516",
    "createdAt": "2024-01-15T10:30:00.000Z"
  }
}
```

---

#### `POST /wallet/trade`
Trade NGN ↔ foreign currency. **One side must be NGN.**

```json
{
  "fromCurrency": "NGN",
  "toCurrency": "USD",
  "amount": 5000,
  "idempotencyKey": "trade-xyz-456"
}
```

> Use `/wallet/convert` for non-NGN pairs (e.g., USD → EUR).

---

### FX Rate Endpoints

#### `GET /fx/rates?base=NGN`
Get all FX rates for a base currency (default: NGN).

**Response:**
```json
{
  "success": true,
  "data": {
    "baseCurrency": "NGN",
    "rates": [
      { "baseCurrency": "NGN", "targetCurrency": "USD", "rate": "0.00064516", "source": "live" },
      ...
    ],
    "supportedCurrencies": ["NGN","USD","EUR","GBP",...]
  }
}
```

---

#### `GET /fx/rates/:from/:to`
Get a specific rate, e.g. `GET /fx/rates/NGN/USD`.

---

#### `GET /fx/currencies` *(public)*
List all supported currencies.

---

### Transaction Endpoints

#### `GET /transactions`
Paginated transaction history with optional filters.

**Query Parameters:**
| Param       | Type   | Description                                 |
|-------------|--------|---------------------------------------------|
| `type`      | enum   | `funding`, `conversion`, `trade`, ...       |
| `status`    | enum   | `pending`, `completed`, `failed`, `reversed`|
| `currency`  | enum   | Filter by any involved currency             |
| `startDate` | string | ISO date, e.g. `2024-01-01`                 |
| `endDate`   | string | ISO date                                    |
| `page`      | int    | Default: 1                                  |
| `limit`     | int    | Default: 20, max: 100                       |

**Response:**
```json
{
  "success": true,
  "data": {
    "data": [ { "id": "...", "type": "conversion", ... } ],
    "meta": { "total": 42, "page": 1, "limit": 20, "totalPages": 3 }
  }
}
```

---

#### `GET /transactions/stats`
Aggregated stats (count + total amount) grouped by type and status.

---

#### `GET /transactions/:id`
Get a single transaction by UUID.

---

## Key Assumptions

1. **Wallet Initialization** — On successful registration, a `WalletBalance` row is created for every supported currency (balance = 0). This simplifies balance lookups and avoids NULL checks.

2. **FX Rate Caching** — Rates are cached in Redis (default 300 s / 5 min). Stale DB rates are used as a fallback only when both cache and live API fail.

3. **No Real Payment Gateway** — Wallet funding is simulated; there is no real bank/card integration. In production, integrate with Flutterwave/Paystack and trigger funding from a webhook.

4. **Spread** — A 0.5% spread is applied when persisting rates to the DB (`buyRate`/`sellRate`). The live `rate` field is the mid-market rate and is used for all conversions.

5. **Fee Structure** — Transaction fees are recorded but set to `0` by default. The field is included so fees can be introduced without a schema change.

6. **Trade vs Convert** — `/wallet/trade` enforces that one side is NGN (the primary Naira trading endpoint). `/wallet/convert` allows any pair. Both use identical atomic balance logic but are recorded with different `TransactionType` for analytics.

7. **Password Policy** — Min 8 chars, must contain uppercase, lowercase, digit, and special character.

8. **OTP Expiry** — 10 minutes (configurable via `OTP_EXPIRY_MINUTES`). Old unused OTPs are invalidated when a new one is generated.

9. **Email Security** — `resendOtp` and `forgotPassword` always return a generic message regardless of whether the email exists, to prevent user enumeration attacks.

10. **Database `synchronize`** — Enabled only in `development`. Use explicit migrations in staging/production.

---

## Architectural Decisions

### 1. SERIALIZABLE Transactions with Row-Level Locks
All balance mutations (`fundWallet`, `convertCurrency`, `trade`) run inside a PostgreSQL `SERIALIZABLE` transaction. The source `WalletBalance` is locked with `SELECT ... FOR UPDATE` before the balance check, preventing double-spend race conditions even under high concurrency.

### 2. Database-Level CHECK Constraint on `balance >= 0`
Even if application logic has a bug, PostgreSQL will refuse to set a balance below zero. This is a hard safety net at the data layer (migration adds `CHECK (balance >= 0)`).

### 3. Idempotency Keys
Clients can pass an `idempotencyKey` on funding/conversion/trade requests. If a duplicate key is detected (unique index in the DB), the original transaction is returned rather than executing again. This handles retries from network failures safely.

### 4. FX Rate Fetch Outside the DB Transaction
The external API call (`fetch`) is deliberately made *before* opening the database transaction. This avoids holding a DB connection/lock while waiting on a network call, which would reduce throughput significantly under load.

### 5. Decimal.js for Financial Arithmetic
All monetary calculations use `Decimal.js` (precision 28, `ROUND_DOWN`) rather than JavaScript floating point. This avoids classic float rounding bugs (e.g., `0.1 + 0.2 !== 0.3`). All amounts are stored as `DECIMAL(20,8)` in PostgreSQL.

### 6. Three-Layer Rate Fallback
`live API → Redis cache → DB (stale)`. If the FX API is down, users can still trade using the last known rate stored in the DB, with a logged warning. If no rate has ever been fetched, a `503 Service Unavailable` is returned.

### 7. Global Guards Applied via APP_GUARD
`JwtAuthGuard`, `RolesGuard`, and `ThrottlerGuard` are registered globally. Individual public routes use the `@Public()` decorator to opt out of auth. This is safer than marking routes protected individually (secure by default).

### 8. Response Envelope
All responses are wrapped by `ResponseInterceptor`:
```json
{ "success": true, "data": { ... }, "timestamp": "..." }
```
Errors are wrapped by `GlobalExceptionFilter`:
```json
{ "success": false, "statusCode": 400, "message": "...", "timestamp": "...", "path": "..." }
```

---

## Security Considerations

| Concern | Mitigation |
|---|---|
| SQL Injection | TypeORM parameterised queries; no raw string interpolation |
| Password storage | bcrypt with cost factor 12 |
| JWT secrets | Environment variable; never committed to source control |
| Race conditions / double-spend | SERIALIZABLE isolation + `SELECT ... FOR UPDATE` |
| Negative balances | DB `CHECK (balance >= 0)` constraint |
| Brute-force login | Per-endpoint throttling (`@Throttle`) |
| Sensitive headers | `helmet` middleware applied globally |
| User enumeration | Generic messages on OTP/forgot-password endpoints |
| Mass assignment | `whitelist: true` on `ValidationPipe` strips unknown fields |
| Password in responses | `@Exclude()` on `password` field + `ClassSerializerInterceptor` |

---

## Scalability Notes

- **Horizontal scaling**: The app is stateless (JWT auth, external cache). Run multiple instances behind a load balancer.
- **Redis caching**: Use `keyv-redis` for shared rate cache across instances.
- **DB connection pooling**: `extra.max: 20` is configured; tune per instance count.
- **Read replicas**: Heavy transaction history queries can be routed to a read replica by configuring a second TypeORM connection.
- **Message queue**: For production, wallet funding should be triggered by a payment webhook processed via a queue (BullMQ/RabbitMQ) to handle retries and ensure exactly-once delivery.
- **FX rate pre-warming**: A scheduled task (`@nestjs/schedule`) can refresh all rates every 5 minutes in the background, so user requests never hit a cold cache.

---

## Running Tests

```bash
# Unit tests
pnpm run test

# Watch mode
pnpm run test:watch

# Coverage report
pnpm run test:cov
```

Test files are co-located with source files (`*.spec.ts`). Coverage includes:
- `auth.service.spec.ts` — register, login, verify, resend OTP edge cases
- `wallet.service.spec.ts` — balance reads, idempotency, same-currency guard, NGN trade guard
- `fx.service.spec.ts` — cache hit, API fallback to DB, `ServiceUnavailableException`, amount conversion precision

---

## Supported Currencies

| Code | Currency          |
|------|-------------------|
| NGN  | Nigerian Naira    |
| USD  | US Dollar         |
| EUR  | Euro              |
| GBP  | British Pound     |
| CAD  | Canadian Dollar   |
| JPY  | Japanese Yen      |
| AUD  | Australian Dollar |
| CHF  | Swiss Franc       |
| CNY  | Chinese Yuan      |
| ZAR  | South African Rand|
| GHS  | Ghanaian Cedi     |
| KES  | Kenyan Shilling   |

Adding new currencies requires only adding to the `SupportedCurrency` enum and running a migration.
