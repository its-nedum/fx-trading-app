import {
    Injectable,
    Logger,
    ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Inject } from '@nestjs/common';
import { FxRate } from '../../domain/entities/fx-rate.entity';
import {
    SupportedCurrency,
    SUPPORTED_CURRENCIES,
} from '../../../wallet/domain/entities/wallet-balance.entity';
import Decimal from 'decimal.js';
import { envConfig } from '../../../../config/env.config';
import { CacheService } from '../../../../shared/cache/cache.service';

export interface RateResult {
    baseCurrency: SupportedCurrency;
    targetCurrency: SupportedCurrency;
    rate: string;
    source: 'live' | 'cache' | 'db_fallback';
    fetchedAt: Date;
}

@Injectable()
export class FxService {
    private readonly logger = new Logger(FxService.name);
    private readonly CACHE_KEY_PREFIX = 'fx_rate:';
    private readonly SPREAD_PERCENTAGE = 0.005; // 0.5% spread for buy/sell rates
    private readonly FX_CACHE_TTL = envConfig.fxCacheTtl * 1000;

    constructor(
        @InjectRepository(FxRate)
        private fxRateRepository: Repository<FxRate>,
        @Inject(CacheService) private cacheService: CacheService,
    ) { }

    async getRate(
        fromCurrency: SupportedCurrency,
        toCurrency: SupportedCurrency,
    ): Promise<RateResult> {
        if (fromCurrency === toCurrency) {
            return {
                baseCurrency: fromCurrency,
                targetCurrency: toCurrency,
                rate: '1',
                source: 'live',
                fetchedAt: new Date(),
            };
        }

        // Try in-memory cache
        const cacheKey = `${this.CACHE_KEY_PREFIX}${fromCurrency}_${toCurrency}`;
        const cached = await this.cacheService.get<string>(cacheKey);
        if (cached) {
            this.logger.debug(`Cache hit for ${fromCurrency}/${toCurrency}`);
            return {
                baseCurrency: fromCurrency,
                targetCurrency: toCurrency,
                rate: cached,
                source: 'cache',
                fetchedAt: new Date(),
            };
        }

        // Try fetching from external API
        try {
            this.logger.log(`Fetching rate for ${fromCurrency}/${toCurrency} from external API`);
            const rate = await this.fetchRateFromApi(fromCurrency, toCurrency);
            await this.cacheService.set(cacheKey, rate.toString(), this.FX_CACHE_TTL);
            await this.upsertRateInDb(fromCurrency, toCurrency, rate.toString());

            return {
                baseCurrency: fromCurrency,
                targetCurrency: toCurrency,
                rate: rate.toString(),
                source: 'live',
                fetchedAt: new Date(),
            };
        } catch (error) {
            this.logger.warn(
                `External FX API failed for ${fromCurrency}/${toCurrency}: ${error.message}. Falling back to DB.`,
            );
        }

        // DB fallback — use last known rate
        const dbRate = await this.fxRateRepository.findOne({
            where: { baseCurrency: fromCurrency, targetCurrency: toCurrency },
        });

        if (dbRate) {
            this.logger.warn(
                `Using stale DB rate for ${fromCurrency}/${toCurrency} from ${dbRate.fetchedAt}`,
            );
            return {
                baseCurrency: fromCurrency,
                targetCurrency: toCurrency,
                rate: dbRate.rate,
                source: 'db_fallback',
                fetchedAt: dbRate.fetchedAt,
            };
        }

        throw new ServiceUnavailableException(
            `FX rate unavailable for ${fromCurrency}/${toCurrency}. Please try again later.`,
        );
    }

    async getAllRates(): Promise<RateResult[]> {
        // Fetch all rates with NGN as base (primary trading currency)
        const results: RateResult[] = [];
        const currencies = SUPPORTED_CURRENCIES.filter(
            (c) => c !== SupportedCurrency.NGN,
        );

        for (const currency of currencies) {
            try {
                const rate = await this.getRate(SupportedCurrency.NGN, currency);
                results.push(rate);
            } catch (err) {
                this.logger.warn(`Could not fetch rate for NGN/${currency}`);
            }
        }
        return results;
    }

    async getRatesForCurrency(baseCurrency: SupportedCurrency): Promise<RateResult[]> {
        const results: RateResult[] = [];
        const targets = SUPPORTED_CURRENCIES.filter((c) => c !== baseCurrency);

        for (const target of targets) {
            try {
                const rate = await this.getRate(baseCurrency, target);
                results.push(rate);
            } catch (err) {
                this.logger.warn(`Could not fetch rate for ${baseCurrency}/${target}`);
            }
        }
        return results;
    }

    private async fetchRateFromApi(
        fromCurrency: SupportedCurrency,
        toCurrency: SupportedCurrency,
    ): Promise<string> {
        const apiKey = envConfig.fxApiKey;
        const baseUrl = envConfig.fxApiBaseUrl;

        if (!apiKey) {
            throw new Error('FX API key not configured');
        }

        const url = `${baseUrl}/${apiKey}/pair/${fromCurrency}/${toCurrency}`;

        const response = await fetch(url, {
            signal: AbortSignal.timeout(5000),
        });

        if (!response.ok) {
            throw new Error(`FX API returned ${response.status}`);
        }

        const data = await response.json();

        if (data.result !== 'success') {
            throw new Error(`FX API error: ${data['error-type'] || 'Unknown error'}`);
        }

        return new Decimal(data.conversion_rate).toDecimalPlaces(8).toString();
    }

    private async upsertRateInDb(
        baseCurrency: SupportedCurrency,
        targetCurrency: SupportedCurrency,
        rate: string,
    ): Promise<void> {
        const cacheTtlSeconds = envConfig.fxCacheTtl;
        const expiresAt = new Date(Date.now() + cacheTtlSeconds * 1000);
        const rateDecimal = new Decimal(rate);
        const spread = rateDecimal.mul(this.SPREAD_PERCENTAGE);

        try {
            await this.fxRateRepository.upsert(
                {
                    baseCurrency,
                    targetCurrency,
                    rate,
                    buyRate: rateDecimal.plus(spread).toDecimalPlaces(8).toString(),
                    sellRate: rateDecimal.minus(spread).toDecimalPlaces(8).toString(),
                    source: 'exchangerate-api',
                    fetchedAt: new Date(),
                    expiresAt,
                },
                ['baseCurrency', 'targetCurrency'],
            );
        } catch (err) {
            this.logger.error(`Failed to upsert rate in DB: ${err.message}`);
        }
    }

    async convertAmount(
        fromCurrency: SupportedCurrency,
        toCurrency: SupportedCurrency,
        amount: string,
    ): Promise<{ toAmount: string; rate: string; source: string }> {
        const rateResult = await this.getRate(fromCurrency, toCurrency);
        const toAmount = new Decimal(amount)
            .mul(new Decimal(rateResult.rate))
            .toDecimalPlaces(8)
            .toString();

        return {
            toAmount,
            rate: rateResult.rate,
            source: rateResult.source,
        };
    }
}
