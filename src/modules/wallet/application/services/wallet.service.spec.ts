import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import { WalletService } from './wallet.service';
import { WalletBalance, SupportedCurrency } from '../../domain/entities/wallet-balance.entity';
import { Transaction, TransactionStatus } from '../../../transaction/domain/entities/transaction.entity';
import { FxService } from '../../../fx/application/services/fx.service';

const mockWalletBalanceRepository = () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
});

const mockTransactionRepository = () => ({
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
});

const mockFxService = () => ({
    convertAmount: jest.fn(),
    getRate: jest.fn(),
});

const mockQueryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    manager: {
        create: jest.fn(),
        save: jest.fn(),
        update: jest.fn(),
        createQueryBuilder: jest.fn(() => ({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            getOne: jest.fn(),
            update: jest.fn().mockReturnThis(),
            set: jest.fn().mockReturnThis(),
            execute: jest.fn(),
        })),
    },
};

const mockDataSource = () => ({
    createQueryRunner: jest.fn(() => mockQueryRunner),
});

describe('WalletService', () => {
    let service: WalletService;
    let walletBalanceRepo: any;
    let transactionRepo: any;
    let fxService: any;
    let dataSource: any;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                WalletService,
                { provide: getRepositoryToken(WalletBalance), useFactory: mockWalletBalanceRepository },
                { provide: getRepositoryToken(Transaction), useFactory: mockTransactionRepository },
                { provide: FxService, useFactory: mockFxService },
                { provide: DataSource, useFactory: mockDataSource },
            ],
        }).compile();

        service = module.get<WalletService>(WalletService);
        walletBalanceRepo = module.get(getRepositoryToken(WalletBalance));
        transactionRepo = module.get(getRepositoryToken(Transaction));
        fxService = module.get<FxService>(FxService);
        dataSource = module.get<DataSource>(DataSource);
    });

    afterEach(() => jest.clearAllMocks());


    describe('getWalletBalances', () => {
        it('should return wallet summary for a user', async () => {
            const userId = 'user-1';
            const mockBalances = [
                { currency: SupportedCurrency.NGN, balance: '50000.00', updatedAt: new Date() },
                { currency: SupportedCurrency.USD, balance: '100.00', updatedAt: new Date() },
            ];

            walletBalanceRepo.find.mockResolvedValue(mockBalances);

            const result = await service.getWalletBalances(userId);

            expect(result.userId).toBe(userId);
            expect(result.balances).toHaveLength(2);
            expect(result.balances[0].currency).toBe(SupportedCurrency.NGN);
            expect(walletBalanceRepo.find).toHaveBeenCalledWith({
                where: { userId },
                order: { currency: 'ASC' },
            });
        });

        it('should throw NotFoundException if wallet not found', async () => {
            walletBalanceRepo.find.mockResolvedValue([]);
            await expect(service.getWalletBalances('unknown')).rejects.toThrow('Wallet not found');
        });
    });


    describe('initializeUserWallet', () => {
        it('should create balances for all supported currencies not yet present', async () => {
            const userId = 'user-1';
            walletBalanceRepo.find.mockResolvedValue([
                { currency: SupportedCurrency.NGN },
            ]);
            walletBalanceRepo.create.mockImplementation((data) => data);
            walletBalanceRepo.save.mockResolvedValue([]);

            await service.initializeUserWallet(userId);

            // Should create entries for all currencies except NGN (already exists)
            expect(walletBalanceRepo.save).toHaveBeenCalledTimes(1);
            const savedBalances = walletBalanceRepo.save.mock.calls[0][0];
            expect(savedBalances.every((b: any) => b.currency !== SupportedCurrency.NGN)).toBe(true);
        });

        it('should not create duplicate balances', async () => {
            const userId = 'user-1';
            // All currencies already exist
            const allBalances = Object.values(SupportedCurrency).map((c) => ({ currency: c }));
            walletBalanceRepo.find.mockResolvedValue(allBalances);

            await service.initializeUserWallet(userId);
            expect(walletBalanceRepo.save).not.toHaveBeenCalled();
        });
    });


    describe('fundWallet', () => {
        it('should return existing transaction when idempotency key matches', async () => {
            const userId = 'user-1';
            const existingTx = {
                id: 'tx-123',
                status: TransactionStatus.COMPLETED,
                idempotencyKey: 'idem-key-1',
            };

            transactionRepo.findOne.mockResolvedValue(existingTx);

            const result = await service.fundWallet(userId, {
                amount: 5000,
                currency: SupportedCurrency.NGN,
                idempotencyKey: 'idem-key-1',
            });

            expect(result).toEqual(existingTx);
            expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
        });
    });


    describe('convertCurrency', () => {
        it('should throw BadRequestException when converting same currency', async () => {
            await expect(
                service.convertCurrency('user-1', {
                    fromCurrency: SupportedCurrency.NGN,
                    toCurrency: SupportedCurrency.NGN,
                    amount: 1000,
                }),
            ).rejects.toThrow(BadRequestException);
        });

        it('should return existing transaction on duplicate idempotency key', async () => {
            const existingTx = { id: 'tx-dup', status: TransactionStatus.COMPLETED };
            transactionRepo.findOne.mockResolvedValue(existingTx);

            const result = await service.convertCurrency('user-1', {
                fromCurrency: SupportedCurrency.NGN,
                toCurrency: SupportedCurrency.USD,
                amount: 1000,
                idempotencyKey: 'dup-key',
            });

            expect(result).toEqual(existingTx);
        });
    });


    describe('trade', () => {
        it('should throw BadRequestException when neither currency is NGN', async () => {
            await expect(
                service.trade('user-1', {
                    fromCurrency: SupportedCurrency.USD,
                    toCurrency: SupportedCurrency.EUR,
                    amount: 100,
                }),
            ).rejects.toThrow('Trades must involve NGN');
        });

        it('should throw BadRequestException when trading same currency', async () => {
            await expect(
                service.trade('user-1', {
                    fromCurrency: SupportedCurrency.NGN,
                    toCurrency: SupportedCurrency.NGN,
                    amount: 1000,
                }),
            ).rejects.toThrow(BadRequestException);
        });
    });
});
