import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ServiceUnavailableException } from '@nestjs/common';
import { FxService } from './fx.service';
import { FxRate } from '../../domain/entities/fx-rate.entity';
import { SupportedCurrency } from '../../../wallet/domain/entities/wallet-balance.entity';
import { CacheService } from '../../../../shared/cache/cache.service';

const mockFxRateRepository = () => ({
    findOne: jest.fn(),
    upsert: jest.fn(),
});

const mockCacheService = () => ({
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
});

jest.mock('../../../../config/env.config', () => ({
    envConfig: {
        fxApiKey: 'test-api-key',
        fxApiBaseUrl: 'https://v6.exchangerate-api.com/v6',
        fxCacheTtl: 300,
    },
}));

describe('FxService', () => {
    let service: FxService;
    let fxRateRepo: any;
    let cacheManager: any;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                FxService,
                { provide: getRepositoryToken(FxRate), useFactory: mockFxRateRepository },
                { provide: CacheService, useFactory: mockCacheService },
            ],
        }).compile();

        service = module.get<FxService>(FxService);
        fxRateRepo = module.get(getRepositoryToken(FxRate));
        cacheManager = module.get(CacheService);
    });

    afterEach(() => jest.clearAllMocks());

    describe('getRate', () => {
        it('should return rate of 1 for same currency pair', async () => {
            const result = await service.getRate(SupportedCurrency.NGN, SupportedCurrency.NGN);

            expect(result.rate).toBe('1');
            expect(result.source).toBe('live');
            expect(cacheManager.get).not.toHaveBeenCalled();
        });

        it('should return rate from cache when available', async () => {
            cacheManager.get.mockResolvedValue('1550.00000000');

            const result = await service.getRate(SupportedCurrency.NGN, SupportedCurrency.USD);

            expect(result.rate).toBe('1550.00000000');
            expect(result.source).toBe('cache');
        });

        it('should fall back to DB when cache miss and API fails', async () => {
            cacheManager.get.mockResolvedValue(null);
            // Simulate API failure by making fetch throw
            global.fetch = jest.fn().mockRejectedValue(new Error('Network error'));

            const dbRate = {
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '1500.00000000',
                fetchedAt: new Date(Date.now() - 600_000), // 10 min ago (stale)
            };
            fxRateRepo.findOne.mockResolvedValue(dbRate);

            const result = await service.getRate(SupportedCurrency.NGN, SupportedCurrency.USD);

            expect(result.rate).toBe('1500.00000000');
            expect(result.source).toBe('db_fallback');
        });

        it('should throw ServiceUnavailableException when no rate is available anywhere', async () => {
            cacheManager.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockRejectedValue(new Error('Network error'));
            fxRateRepo.findOne.mockResolvedValue(null);

            await expect(
                service.getRate(SupportedCurrency.NGN, SupportedCurrency.USD),
            ).rejects.toThrow(ServiceUnavailableException);
        });
    });

    describe('convertAmount', () => {
        it('should correctly compute converted amount', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '0.00064516', // 1 NGN ≈ 0.00065 USD
                source: 'cache',
                fetchedAt: new Date(),
            });

            const result = await service.convertAmount(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
                '1000.00000000',
            );

            expect(parseFloat(result.toAmount)).toBeCloseTo(0.64516, 4);
            expect(result.rate).toBe('0.00064516');
        });
    });
});
