import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { INestApplication } from '@nestjs/common';

export function setupSwagger(app: INestApplication): void {
    const swaggerConfig = new DocumentBuilder()
        .setTitle('FX Trading App API')
        .setDescription(
            `## FX Trading App Backend API

A full-featured FX trading backend supporting:
- **User Registration & Email Verification** via OTP
- **Multi-currency Wallets** (NGN, USD, EUR, GBP, CAD, JPY, AUD, CHF, CNY, ZAR, GHS, KES)
- **Real-time FX Rates** from ExchangeRate-API with in-memory caching & DB fallback
- **Currency Conversion** between any two supported currencies
- **NGN Trading** — trade Naira against all other currencies
- **Transaction History** with filtering and pagination

### Authentication
All endpoints (except \`/auth/*\`) require a Bearer JWT token.
Register → verify email → login → use the returned \`accessToken\`.
      `,
        )
        .setVersion('1.0')
        .addBearerAuth()
        .addTag('Authentication', 'Register, verify, login, password reset')
        .addTag('Wallet', 'Fund, convert, and trade currencies')
        .addTag('FX Rates', 'Real-time foreign exchange rates')
        .addTag('Transactions', 'Transaction history and details')
        .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
        swaggerOptions: {
            persistAuthorization: true,
            tagsSorter: 'alpha',
            operationsSorter: 'alpha',
            docExpansion: 'list',
            filter: true,
            showRequestDuration: true,
        },
    });

}