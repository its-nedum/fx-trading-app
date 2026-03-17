import { plainToInstance } from 'class-transformer';
import {
    IsEnum,
    IsNumber,
    IsString,
    IsBoolean,
    validateSync,
} from 'class-validator';

class EnvironmentVariables {
    @IsEnum(['development', 'staging', 'production'])
    NODE_ENV: string;

    @IsNumber()
    PORT: number;

    @IsString()
    APP_URL: string;

    @IsString()
    DB_HOST: string;

    @IsNumber()
    DB_PORT: number;

    @IsString()
    DB_USERNAME: string;

    @IsString()
    DB_PASSWORD: string;

    @IsString()
    DB_NAME: string;

    @IsString()
    JWT_SECRET: string;

    @IsString()
    JWT_EXPIRES_IN: string;

    @IsString()
    MAIL_HOST: string;

    @IsNumber()
    MAIL_PORT: number;

    @IsBoolean()
    MAIL_SECURE: boolean;

    @IsString()
    MAIL_USER: string;

    @IsString()
    MAIL_PASSWORD: string;

    @IsString()
    MAIL_FROM: string;

    @IsString()
    FX_API_KEY: string;

    @IsString()
    FX_API_BASE_URL: string;

    @IsNumber()
    FX_CACHE_TTL: number;

    @IsString()
    REDIS_HOST: string;

    @IsNumber()
    REDIS_PORT: number;

    @IsNumber()
    REDIS_TTL: number;

    @IsString()
    OTP_EXPIRY_MINUTES: string;

    @IsNumber()
    INITIAL_WALLET_BALANCE: number;

    @IsNumber()
    MIN_FUND_AMOUNT: number;

    @IsNumber()
    THROTTLE_TTL: number;

    @IsNumber()
    THROTTLE_LIMIT: number;

    @IsString()
    CORS_ORIGIN: string
}

export function validate(config: Record<string, unknown>) {

    const validatedConfig = plainToInstance(EnvironmentVariables, config, {
        enableImplicitConversion: true,
    });

    const errors = validateSync(validatedConfig, {
        skipMissingProperties: false,
    });

    if (errors.length > 0) {
        const errorMessages = errors
            .map((err) => {
                const constraints = Object.values(err.constraints || {}).join(', ');
                return `  - ${err.property}: ${constraints}`;
            })
            .join('\n');

        throw new Error(
            `❌ Environment variables validation failed:\n\n${errorMessages}\n\nApp startup prevented.`
        );
    }

    return validatedConfig;

}