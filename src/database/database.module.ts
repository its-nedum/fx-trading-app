import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { envConfig } from '../config/env.config';

@Module({
    imports: [
        TypeOrmModule.forRootAsync({
            imports: [],
            useFactory: () => ({
                type: 'postgres',
                host: envConfig.dbHost,
                port: envConfig.dbPort,
                username: envConfig.dbUsername,
                password: envConfig.dbPassword,
                database: envConfig.dbName,
                entities: [__dirname + '/../**/*.entity{.ts,.js}'],
                migrations: [__dirname + '/migrations/**/*{.ts,.js}'],
                synchronize: envConfig.nodeEnv === 'development',
                logging: envConfig.nodeEnv === 'development',
                ssl: envConfig.nodeEnv === 'production'
                    ? { rejectUnauthorized: false }
                    : false,
                extra: {
                    max: 20,
                    idleTimeoutMillis: 30000,
                    connectionTimeoutMillis: 2000,
                },
            }),
            inject: [],
        }),
    ],
})
export class DatabaseModule { }
