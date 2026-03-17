import { Module, Global, Logger } from '@nestjs/common';
import { CacheModule as NestCacheModule } from '@nestjs/cache-manager';
import { CacheService } from './cache.service.js';
import { envConfig } from '../../config/env.config.js';
import Keyv from 'keyv';
import KeyvRedis from '@keyv/redis';

const logger = new Logger('CacheModule');

@Global()
@Module({
    imports: [
        NestCacheModule.registerAsync({
            useFactory: async () => {
                const redisUrl = `redis://:${envConfig.redisPassword}@${envConfig.redisHost}:${envConfig.redisPort}`;

                try {
                    const keyvRedis = new KeyvRedis(redisUrl);
                    const keyv = new Keyv({ store: keyvRedis, namespace: 'fx-trading-app' });

                    logger.log(`Redis cache configured at ${redisUrl}`);

                    return {
                        stores: [keyv],
                        ttl: 300000, // 5 minutes default in ms
                    };
                } catch (error) {
                    logger.warn(
                        `Redis connection failed, falling back to in-memory cache: ${error}`,
                    );
                    return {
                        ttl: 300000,
                        max: 100,
                    };
                }
            },
        }),
    ],
    providers: [CacheService],
    exports: [CacheService, NestCacheModule],
})
export class CacheModule { }
