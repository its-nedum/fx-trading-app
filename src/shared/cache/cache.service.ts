import { Inject, Injectable, Logger } from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { envConfig } from '../../config/env.config.js';

@Injectable()
export class CacheService {
    private readonly logger = new Logger(CacheService.name);
    private readonly defaultTtl = envConfig.fxCacheTtl;

    constructor(@Inject(CACHE_MANAGER) private readonly cacheManager: Cache) { }

    /**
     * Build a consistent cache key from parts
     */
    buildKey(prefix: string, ...parts: (string | number)[]): string {
        return `${prefix}:${parts.join(':')}`;
    }

    async get<T>(key: string): Promise<T | undefined> {
        try {
            const value = await this.cacheManager.get<T>(key);
            if (value !== null && value !== undefined) {
                this.logger.debug(`Cache HIT for key: ${key}`);
                return value;
            } else {
                this.logger.debug(`Cache MISS for key: ${key}`);
                return undefined;
            }
        } catch (error) {
            this.logger.error(`Cache GET error for key ${key}:`, error);
            return undefined;
        }
    }

    async set<T>(key: string, value: T, ttl?: number): Promise<void> {
        try {
            await this.cacheManager.set(key, value, ttl ?? this.defaultTtl);
            this.logger.debug(`Cache SET for key: ${key}`);
        } catch (error) {
            this.logger.error(`Cache SET error for key ${key}:`, error);
        }
    }

    async del(key: string): Promise<void> {
        try {
            await this.cacheManager.del(key);
            this.logger.debug(`Cache DEL for key: ${key}`);
        } catch (error) {
            this.logger.error(`Cache DEL error for key ${key}:`, error);
        }
    }

    async reset(): Promise<void> {
        try {
            await this.cacheManager.clear();
            this.logger.debug('Cache RESET');
        } catch (error) {
            this.logger.error('Cache RESET error:', error);
        }
    }

    /**
     * Get or set pattern - retrieves from cache or executes factory function.
     */
    async getOrSet<T>(
        key: string,
        factory: () => Promise<T>,
        ttl?: number,
    ): Promise<T> {
        const cached = await this.get<T>(key);
        if (cached !== undefined) {
            return cached;
        }

        const value = await factory();
        await this.set(key, value, ttl);
        return value;
    }

    /**
     * Invalidate multiple keys by pattern prefix
     */
    async invalidateByPrefix(prefix: string): Promise<void> {
        this.logger.debug(`Cache invalidation requested for prefix: ${prefix}`);

        try {
            await this.cacheManager.clear();
            this.logger.debug(`Cache cleared for prefix: ${prefix}`);
        } catch (error) {
            this.logger.error(
                `Cache invalidation error for prefix ${prefix}:`,
                error,
            );
            // Don't throw - cache invalidation failure shouldn't break the app
        }
    }
}
