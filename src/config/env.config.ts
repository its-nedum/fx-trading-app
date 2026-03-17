
export const envConfig = {
    get nodeEnv(): string {
        return process.env.NODE_ENV || 'development';
    },
    get port(): number {
        return parseInt(process.env.PORT as string, 10) || 3000;
    },
    get appUrl(): string {
        return process.env.APP_URL || 'http://localhost:3000';
    },

    get dbHost(): string {
        return process.env.DB_HOST || 'localhost';
    },
    get dbPort(): number {
        return parseInt(process.env.DB_PORT as string, 10) || 5432;
    },
    get dbUsername(): string {
        return process.env.DB_USERNAME || 'postgres';
    },
    get dbPassword(): string {
        return process.env.DB_PASSWORD || 'postgres';
    },
    get dbName(): string {
        return process.env.DB_NAME || 'fx_trading_db';
    },


    get jwtSecret(): string {
        return process.env.JWT_SECRET || 'fx-trading-secret';
    },
    get jwtExpiresIn(): number {
        const value = process.env.JWT_EXPIRES_IN || '7d';
        const match = value.match(/^(\d+)(s|m|h|d)$/);
        if (!match) return 75 * 60;
        const num = parseInt(match[1], 10);
        const unit = match[2];
        switch (unit) {
            case 's':
                return num;
            case 'm':
                return num * 60;
            case 'h':
                return num * 60 * 60;
            case 'd':
                return num * 60 * 60 * 24;
            default:
                return 75 * 60;
        }
    },

    get mailHost(): string {
        return process.env.MAIL_HOST || 'smtp.gmail.com';
    },
    get mailPort(): number {
        return parseInt(process.env.MAIL_PORT as string, 10) || 587;
    },
    get mailSecure(): boolean {
        return process.env.MAIL_SECURE === 'true';
    },
    get mailUser(): string {
        return process.env.MAIL_USER || '';
    },
    get mailPassword(): string {
        return process.env.MAIL_PASSWORD || '';
    },
    get mailFrom(): string {
        return process.env.MAIL_FROM || 'FX Trading App <noreply@fxtrading.com>';
    },

    get fxApiKey(): string {
        return process.env.FX_API_KEY || '';
    },
    get fxApiBaseUrl(): string {
        return process.env.FX_API_BASE_URL || 'https://v6.exchangerate-api.com/v6';
    },
    get fxCacheTtl(): number {
        return parseInt(process.env.FX_CACHE_TTL as string, 10) || 300;
    },

    get redisHost(): string {
        return process.env.REDIS_HOST || 'localhost';
    },
    get redisPort(): number {
        return parseInt(process.env.REDIS_PORT as string, 10) || 6379;
    },
    get redisPassword(): string {
        return process.env.REDIS_PASSWORD || '';
    },
    get redisTtl(): number {
        return parseInt(process.env.REDIS_TTL as string, 10) || 300;
    },

    get otpExpiryMinutes(): number {
        return parseInt(process.env.OTP_EXPIRY_MINUTES as string, 10) || 10;
    },

    get initialWalletBalance(): number {
        return parseFloat(process.env.INITIAL_WALLET_BALANCE as string) || 0;
    },
    get minFundAmount(): number {
        return parseFloat(process.env.MIN_FUND_AMOUNT as string) || 100;
    },

    get throttleTtl(): number {
        return parseInt(process.env.THROTTLE_TTL as string, 10) || 60000;
    },
    get throttleLimit(): number {
        return parseInt(process.env.THROTTLE_LIMIT as string, 10) || 100;
    },
}

