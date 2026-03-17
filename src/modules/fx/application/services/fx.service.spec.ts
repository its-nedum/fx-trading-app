import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ServiceUnavailableException } from '@nestjs/common';
import { FxService } from './fx.service';
import { FxRate } from '../../domain/entities/fx-rate.entity';
import {
    SupportedCurrency,
    SUPPORTED_CURRENCIES,
} from '../../../wallet/domain/entities/wallet-balance.entity';
import { CacheService } from '../../../../shared/cache/cache.service';

jest.mock('../../../../config/env.config', () => ({
    envConfig: {
        fxApiKey: 'test-api-key',
        fxApiBaseUrl: 'https://v6.exchangerate-api.com/v6',
        fxCacheTtl: 300,
    },
}));


const mockFxRateRepository = () => ({
    findOne: jest.fn(),
    upsert: jest.fn(),
});

const mockCacheService = () => ({
    get: jest.fn(),
    set: jest.fn(),
});


const makeSuccessfulFetchResponse = (rate: number) =>
    Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ result: 'success', conversion_rate: rate }),
    } as Response);

const makeFailedFetchResponse = (status: number) =>
    Promise.resolve({
        ok: false,
        status,
        json: () => Promise.resolve({}),
    } as Response);


describe('FxService', () => {
    let service: FxService;
    let fxRateRepo: any;
    let cacheService: any;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                FxService,
                {
                    provide: getRepositoryToken(FxRate),
                    useFactory: mockFxRateRepository,
                },
                { provide: CacheService, useFactory: mockCacheService },
            ],
        }).compile();

        service = module.get<FxService>(FxService);
        fxRateRepo = module.get(getRepositoryToken(FxRate));
        cacheService = module.get(CacheService);
    });

    afterEach(() => jest.clearAllMocks());


    describe('getRate', () => {
        it('should return rate of "1" immediately for same currency pair', async () => {
            const result = await service.getRate(
                SupportedCurrency.NGN,
                SupportedCurrency.NGN,
            );

            expect(result.rate).toBe('1');
            expect(result.source).toBe('live');
            expect(cacheService.get).not.toHaveBeenCalled();
        });

        it('should return cached rate when cache has a value', async () => {
            cacheService.get.mockResolvedValue('1550.00000000');

            const result = await service.getRate(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
            );

            expect(result.rate).toBe('1550.00000000');
            expect(result.source).toBe('cache');
            expect(result.baseCurrency).toBe(SupportedCurrency.NGN);
            expect(result.targetCurrency).toBe(SupportedCurrency.USD);
            expect(cacheService.set).not.toHaveBeenCalled();
        });

        it('should fetch from API, cache and upsert DB on cache miss', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockImplementation(() =>
                makeSuccessfulFetchResponse(0.00064516),
            );
            fxRateRepo.upsert.mockResolvedValue({});

            const result = await service.getRate(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
            );

            expect(result.source).toBe('live');
            expect(result.rate).toBe('0.00064516');
            expect(cacheService.set).toHaveBeenCalledWith(
                'fx_rate:NGN_USD',
                '0.00064516',
                300 * 1000,
            );
            expect(fxRateRepo.upsert).toHaveBeenCalled();
        });

        it('should fall back to DB when cache miss and API fails', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockRejectedValue(new Error('Network error'));

            const dbRate = {
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '1500.00000000',
                fetchedAt: new Date(Date.now() - 600_000),
            };
            fxRateRepo.findOne.mockResolvedValue(dbRate);

            const result = await service.getRate(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
            );

            expect(result.rate).toBe('1500.00000000');
            expect(result.source).toBe('db_fallback');
            expect(result.fetchedAt).toEqual(dbRate.fetchedAt);
        });

        it('should fall back to DB when API returns non-ok status', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockImplementation(() =>
                makeFailedFetchResponse(429),
            );

            fxRateRepo.findOne.mockResolvedValue({
                rate: '1480.00000000',
                fetchedAt: new Date(),
            });

            const result = await service.getRate(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
            );

            expect(result.source).toBe('db_fallback');
            expect(result.rate).toBe('1480.00000000');
        });

        it('should fall back to DB when API returns result !== "success"', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockImplementation(() =>
                Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            result: 'error',
                            'error-type': 'invalid-key',
                        }),
                } as Response),
            );

            fxRateRepo.findOne.mockResolvedValue({
                rate: '1490.00000000',
                fetchedAt: new Date(),
            });

            const result = await service.getRate(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
            );

            expect(result.source).toBe('db_fallback');
        });

        it('should throw ServiceUnavailableException when cache, API and DB all fail', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockRejectedValue(new Error('Network error'));
            fxRateRepo.findOne.mockResolvedValue(null);

            await expect(
                service.getRate(SupportedCurrency.NGN, SupportedCurrency.USD),
            ).rejects.toThrow(ServiceUnavailableException);
        });

        it('should throw ServiceUnavailableException when API key is not configured', async () => {
            cacheService.get.mockResolvedValue(null);
            fxRateRepo.findOne.mockResolvedValue(null);

            // Temporarily override envConfig.fxApiKey
            jest.resetModules();
            jest.doMock('../../../../config/env.config', () => ({
                envConfig: {
                    fxApiKey: '',
                    fxApiBaseUrl: 'https://v6.exchangerate-api.com/v6',
                    fxCacheTtl: 300,
                },
            }));

            global.fetch = jest.fn().mockRejectedValue(new Error('FX API key not configured'));

            await expect(
                service.getRate(SupportedCurrency.NGN, SupportedCurrency.USD),
            ).rejects.toThrow(ServiceUnavailableException);
        });

        it('should use correct cache key format', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockImplementation(() =>
                makeSuccessfulFetchResponse(1.18),
            );
            fxRateRepo.upsert.mockResolvedValue({});

            await service.getRate(SupportedCurrency.USD, SupportedCurrency.EUR);

            expect(cacheService.get).toHaveBeenCalledWith('fx_rate:USD_EUR');
            expect(cacheService.set).toHaveBeenCalledWith(
                'fx_rate:USD_EUR',
                expect.any(String),
                expect.any(Number),
            );
        });
    });

    describe('getAllRates', () => {
        it('should return rates for all non-NGN currencies', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '0.00064516',
                source: 'cache',
                fetchedAt: new Date(),
            });

            const results = await service.getAllRates();

            const expectedCount = SUPPORTED_CURRENCIES.filter(
                (c) => c !== SupportedCurrency.NGN,
            ).length;

            expect(results).toHaveLength(expectedCount);
            expect(service.getRate).toHaveBeenCalledTimes(expectedCount);
            results.forEach((r) =>
                expect(r.baseCurrency).toBe(SupportedCurrency.NGN),
            );
        });

        it('should skip currencies where getRate throws and continue', async () => {
            jest.spyOn(service, 'getRate')
                .mockRejectedValueOnce(new ServiceUnavailableException('unavailable'))
                .mockResolvedValue({
                    baseCurrency: SupportedCurrency.NGN,
                    targetCurrency: SupportedCurrency.USD,
                    rate: '0.00064516',
                    source: 'live',
                    fetchedAt: new Date(),
                });

            const results = await service.getAllRates();

            // Should have one fewer result due to the skipped failure
            const expectedCount = SUPPORTED_CURRENCIES.filter(
                (c) => c !== SupportedCurrency.NGN,
            ).length - 1;

            expect(results).toHaveLength(expectedCount);
        });

        it('should return empty array when all rates fail', async () => {
            jest
                .spyOn(service, 'getRate')
                .mockRejectedValue(new ServiceUnavailableException('unavailable'));

            const results = await service.getAllRates();

            expect(results).toHaveLength(0);
        });
    });

    describe('getRatesForCurrency', () => {
        it('should return rates for all currencies except the base', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.USD,
                targetCurrency: SupportedCurrency.EUR,
                rate: '0.92000000',
                source: 'live',
                fetchedAt: new Date(),
            });

            const results = await service.getRatesForCurrency(SupportedCurrency.USD);

            const expectedCount = SUPPORTED_CURRENCIES.filter(
                (c) => c !== SupportedCurrency.USD,
            ).length;

            expect(results).toHaveLength(expectedCount);
            expect(service.getRate).toHaveBeenCalledTimes(expectedCount);
        });

        it('should not include the base currency in the targets', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '0.00064516',
                source: 'cache',
                fetchedAt: new Date(),
            });

            await service.getRatesForCurrency(SupportedCurrency.NGN);

            const calls = (service.getRate as jest.Mock).mock.calls;
            const targetCurrencies = calls.map((call) => call[1]);
            expect(targetCurrencies).not.toContain(SupportedCurrency.NGN);
        });

        it('should skip failed currencies and return successful ones', async () => {
            jest.spyOn(service, 'getRate')
                .mockRejectedValueOnce(new ServiceUnavailableException('unavailable'))
                .mockResolvedValue({
                    baseCurrency: SupportedCurrency.EUR,
                    targetCurrency: SupportedCurrency.USD,
                    rate: '1.08000000',
                    source: 'live',
                    fetchedAt: new Date(),
                });

            const results = await service.getRatesForCurrency(SupportedCurrency.EUR);

            const expectedCount = SUPPORTED_CURRENCIES.filter(
                (c) => c !== SupportedCurrency.EUR,
            ).length - 1;

            expect(results).toHaveLength(expectedCount);
        });
    });

    describe('convertAmount', () => {
        it('should correctly compute the converted amount', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '0.00064516',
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
            expect(result.source).toBe('cache');
        });

        it('should return "1" as toAmount when converting same currency', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.NGN,
                rate: '1',
                source: 'live',
                fetchedAt: new Date(),
            });

            const result = await service.convertAmount(
                SupportedCurrency.NGN,
                SupportedCurrency.NGN,
                '5000.00000000',
            );

            expect(parseFloat(result.toAmount)).toBe(5000);
            expect(result.rate).toBe('1');
        });

        it('should propagate source from the rate result', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '0.00064516',
                source: 'db_fallback',
                fetchedAt: new Date(),
            });

            const result = await service.convertAmount(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
                '500.00000000',
            );

            expect(result.source).toBe('db_fallback');
        });

        it('should handle large NGN amounts with precision', async () => {
            jest.spyOn(service, 'getRate').mockResolvedValue({
                baseCurrency: SupportedCurrency.NGN,
                targetCurrency: SupportedCurrency.USD,
                rate: '0.00064516',
                source: 'live',
                fetchedAt: new Date(),
            });

            const result = await service.convertAmount(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
                '1000000.00000000',
            );

            expect(parseFloat(result.toAmount)).toBeCloseTo(645.16, 2);
        });

        it('should throw ServiceUnavailableException when rate is unavailable', async () => {
            jest.spyOn(service, 'getRate').mockRejectedValue(
                new ServiceUnavailableException('Rate unavailable'),
            );

            await expect(
                service.convertAmount(
                    SupportedCurrency.NGN,
                    SupportedCurrency.USD,
                    '1000.00000000',
                ),
            ).rejects.toThrow(ServiceUnavailableException);
        });
    });

    describe('upsertRateInDb (via getRate)', () => {
        it('should upsert rate with correct buy and sell spread values', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockImplementation(() =>
                makeSuccessfulFetchResponse(0.001),
            );
            fxRateRepo.upsert.mockResolvedValue({});

            await service.getRate(SupportedCurrency.NGN, SupportedCurrency.USD);

            const upsertCall = fxRateRepo.upsert.mock.calls[0][0];
            const rate = parseFloat(upsertCall.rate);
            const buyRate = parseFloat(upsertCall.buyRate);
            const sellRate = parseFloat(upsertCall.sellRate);

            // buyRate should be 0.5% above mid rate
            expect(buyRate).toBeCloseTo(rate * 1.005, 8);
            // sellRate should be 0.5% below mid rate
            expect(sellRate).toBeCloseTo(rate * 0.995, 8);
            expect(upsertCall.source).toBe('exchangerate-api');
            expect(upsertCall.baseCurrency).toBe(SupportedCurrency.NGN);
            expect(upsertCall.targetCurrency).toBe(SupportedCurrency.USD);
        });

        it('should upsert using baseCurrency and targetCurrency as conflict keys', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockImplementation(() =>
                makeSuccessfulFetchResponse(1.18),
            );
            fxRateRepo.upsert.mockResolvedValue({});

            await service.getRate(SupportedCurrency.USD, SupportedCurrency.EUR);

            expect(fxRateRepo.upsert).toHaveBeenCalledWith(
                expect.any(Object),
                ['baseCurrency', 'targetCurrency'],
            );
        });

        it('should not throw when upsert fails — error is swallowed gracefully', async () => {
            cacheService.get.mockResolvedValue(null);
            global.fetch = jest.fn().mockImplementation(() =>
                makeSuccessfulFetchResponse(0.00064516),
            );
            fxRateRepo.upsert.mockRejectedValue(new Error('DB upsert error'));

            // Should still return the live rate despite DB upsert failure
            const result = await service.getRate(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
            );

            expect(result.source).toBe('live');
            expect(result.rate).toBe('0.00064516');
        });
    });
});