import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { WalletService } from './wallet.service';
import {
    WalletBalance,
    SupportedCurrency,
    SUPPORTED_CURRENCIES,
} from '../../domain/entities/wallet-balance.entity';
import {
    Transaction,
    TransactionStatus,
    TransactionType,
} from '../../../transaction/domain/entities/transaction.entity';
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
});


const mockExecute = jest.fn().mockResolvedValue({ affected: 1 });
const mockGetOne = jest.fn();

const mockQueryBuilder = {
    setLock: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    execute: mockExecute,
    getOne: mockGetOne,
};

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
        createQueryBuilder: jest.fn(() => mockQueryBuilder),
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

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                WalletService,
                {
                    provide: getRepositoryToken(WalletBalance),
                    useFactory: mockWalletBalanceRepository,
                },
                {
                    provide: getRepositoryToken(Transaction),
                    useFactory: mockTransactionRepository,
                },
                { provide: FxService, useFactory: mockFxService },
                { provide: DataSource, useFactory: mockDataSource },
            ],
        }).compile();

        service = module.get<WalletService>(WalletService);
        walletBalanceRepo = module.get(getRepositoryToken(WalletBalance));
        transactionRepo = module.get(getRepositoryToken(Transaction));
        fxService = module.get<FxService>(FxService);
    });

    afterEach(() => jest.clearAllMocks());


    describe('initializeUserWallet', () => {
        it('should create balance rows for all currencies not yet present', async () => {
            walletBalanceRepo.find.mockResolvedValue([
                { currency: SupportedCurrency.NGN },
            ]);
            walletBalanceRepo.create.mockImplementation((data: any) => data);
            walletBalanceRepo.save.mockResolvedValue([]);

            await service.initializeUserWallet('user-1');

            expect(walletBalanceRepo.save).toHaveBeenCalledTimes(1);
            const saved = walletBalanceRepo.save.mock.calls[0][0];
            expect(saved.every((b: any) => b.currency !== SupportedCurrency.NGN)).toBe(true);
            expect(saved.length).toBe(SUPPORTED_CURRENCIES.length - 1);
        });

        it('should not call save when all currencies already exist', async () => {
            const allBalances = SUPPORTED_CURRENCIES.map((currency) => ({ currency }));
            walletBalanceRepo.find.mockResolvedValue(allBalances);

            await service.initializeUserWallet('user-1');

            expect(walletBalanceRepo.save).not.toHaveBeenCalled();
        });

        it('should create all currency rows for a brand new user', async () => {
            walletBalanceRepo.find.mockResolvedValue([]);
            walletBalanceRepo.create.mockImplementation((data: any) => data);
            walletBalanceRepo.save.mockResolvedValue([]);

            await service.initializeUserWallet('user-new');

            const saved = walletBalanceRepo.save.mock.calls[0][0];
            expect(saved.length).toBe(SUPPORTED_CURRENCIES.length);
            expect(saved.every((b: any) => b.balance === '0')).toBe(true);
        });
    });


    describe('getWalletBalances', () => {
        it('should return a wallet summary with all balances', async () => {
            const userId = 'user-1';
            const mockBalances = [
                {
                    currency: SupportedCurrency.NGN,
                    balance: '50000.00000000',
                    updatedAt: new Date(),
                },
                {
                    currency: SupportedCurrency.USD,
                    balance: '100.00000000',
                    updatedAt: new Date(),
                },
            ];

            walletBalanceRepo.find.mockResolvedValue(mockBalances);

            const result = await service.getWalletBalances(userId);

            expect(result.userId).toBe(userId);
            expect(result.balances).toHaveLength(2);
            expect(result.balances[0].currency).toBe(SupportedCurrency.NGN);
            expect(result.balances[0].balance).toBe('50000.00000000');
            expect(walletBalanceRepo.find).toHaveBeenCalledWith({
                where: { userId },
                order: { currency: 'ASC' },
            });
        });

        it('should throw NotFoundException when wallet has no balances', async () => {
            walletBalanceRepo.find.mockResolvedValue([]);

            await expect(service.getWalletBalances('unknown-user')).rejects.toThrow(
                NotFoundException,
            );
        });
    });


    describe('getBalanceByCurrency', () => {
        it('should return the balance for a specific currency', async () => {
            walletBalanceRepo.findOne.mockResolvedValue({
                currency: SupportedCurrency.USD,
                balance: '250.50000000',
            });

            const result = await service.getBalanceByCurrency(
                'user-1',
                SupportedCurrency.USD,
            );

            expect(result).toBe('250.50000000');
        });

        it('should return "0" when balance row does not exist', async () => {
            walletBalanceRepo.findOne.mockResolvedValue(null);

            const result = await service.getBalanceByCurrency(
                'user-1',
                SupportedCurrency.EUR,
            );

            expect(result).toBe('0');
        });
    });


    describe('fundWallet', () => {
        const userId = 'user-1';
        const fundDto = {
            amount: 50000,
            currency: SupportedCurrency.NGN,
            description: 'Test funding',
        };

        const mockSavedTx = {
            id: 'tx-1',
            type: TransactionType.FUNDING,
            status: TransactionStatus.PENDING,
            fromAmount: '50000.00000000',
        };

        beforeEach(() => {
            mockQueryRunner.manager.create.mockReturnValue(mockSavedTx);
            mockQueryRunner.manager.save.mockResolvedValue(mockSavedTx);
            mockQueryRunner.manager.update.mockResolvedValue({ affected: 1 });
            mockExecute.mockResolvedValue({ affected: 1 });
        });

        it('should fund wallet and return completed transaction', async () => {
            transactionRepo.findOne.mockResolvedValue(null);

            const result = await service.fundWallet(userId, fundDto);

            expect(mockQueryRunner.connect).toHaveBeenCalled();
            expect(mockQueryRunner.startTransaction).toHaveBeenCalledWith('SERIALIZABLE');
            expect(mockQueryRunner.manager.create).toHaveBeenCalledWith(
                Transaction,
                expect.objectContaining({
                    userId,
                    type: TransactionType.FUNDING,
                    status: TransactionStatus.PENDING,
                    fromCurrency: SupportedCurrency.NGN,
                    toCurrency: SupportedCurrency.NGN,
                    rate: '1',
                    fee: '0',
                }),
            );
            expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
            expect(mockQueryRunner.release).toHaveBeenCalled();
            expect(result.status).toBe(TransactionStatus.COMPLETED);
        });

        it('should return existing transaction on duplicate idempotency key', async () => {
            const existingTx = {
                id: 'tx-existing',
                status: TransactionStatus.COMPLETED,
                idempotencyKey: 'idem-key-1',
            };
            transactionRepo.findOne.mockResolvedValue(existingTx);

            const result = await service.fundWallet(userId, {
                ...fundDto,
                idempotencyKey: 'idem-key-1',
            });

            expect(result).toEqual(existingTx);
            expect(mockQueryRunner.connect).not.toHaveBeenCalled();
        });

        it('should rollback and rethrow on unexpected error', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            mockQueryRunner.manager.save.mockRejectedValue(new Error('DB error'));

            await expect(service.fundWallet(userId, fundDto)).rejects.toThrow('DB error');

            expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
            expect(mockQueryRunner.release).toHaveBeenCalled();
        });

        it('should use dto.currency as description fallback when no description provided', async () => {
            transactionRepo.findOne.mockResolvedValue(null);

            await service.fundWallet(userId, {
                amount: 1000,
                currency: SupportedCurrency.USD,
            });

            expect(mockQueryRunner.manager.create).toHaveBeenCalledWith(
                Transaction,
                expect.objectContaining({
                    description: `Wallet funding in ${SupportedCurrency.USD}`,
                }),
            );
        });
    });


    describe('convertCurrency', () => {
        const userId = 'user-1';
        const convertDto = {
            fromCurrency: SupportedCurrency.NGN,
            toCurrency: SupportedCurrency.USD,
            amount: 1000,
        };

        const mockSavedTx = {
            id: 'tx-convert-1',
            type: TransactionType.CONVERSION,
            status: TransactionStatus.PENDING,
        };

        beforeEach(() => {
            fxService.convertAmount.mockResolvedValue({
                toAmount: '0.64516000',
                rate: '0.00064516',
                source: 'live',
            });
            mockGetOne.mockResolvedValue({
                balance: '50000.00000000',
                currency: SupportedCurrency.NGN,
            });
            mockQueryRunner.manager.create.mockReturnValue(mockSavedTx);
            mockQueryRunner.manager.save.mockResolvedValue(mockSavedTx);
            mockQueryRunner.manager.update.mockResolvedValue({ affected: 1 });
            mockExecute.mockResolvedValue({ affected: 1 });
        });

        it('should convert currency and return completed transaction', async () => {
            transactionRepo.findOne.mockResolvedValue(null);

            const result = await service.convertCurrency(userId, convertDto);

            expect(fxService.convertAmount).toHaveBeenCalledWith(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
                '1000.00000000',
            );
            expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
            expect(result.status).toBe(TransactionStatus.COMPLETED);
        });

        it('should throw BadRequestException when converting same currency', async () => {
            await expect(
                service.convertCurrency(userId, {
                    fromCurrency: SupportedCurrency.NGN,
                    toCurrency: SupportedCurrency.NGN,
                    amount: 1000,
                }),
            ).rejects.toThrow(BadRequestException);

            expect(fxService.convertAmount).not.toHaveBeenCalled();
        });

        it('should throw BadRequestException when balance is insufficient', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            // Balance lower than requested amount
            mockGetOne.mockResolvedValue({
                balance: '500.00000000',
                currency: SupportedCurrency.NGN,
            });

            await expect(
                service.convertCurrency(userId, {
                    ...convertDto,
                    amount: 1000,
                }),
            ).rejects.toThrow(BadRequestException);

            expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
        });

        it('should return existing transaction on duplicate idempotency key', async () => {
            const existingTx = { id: 'tx-dup', status: TransactionStatus.COMPLETED };
            transactionRepo.findOne.mockResolvedValue(existingTx);

            const result = await service.convertCurrency(userId, {
                ...convertDto,
                idempotencyKey: 'dup-key',
            });

            expect(result).toEqual(existingTx);
            expect(fxService.convertAmount).not.toHaveBeenCalled();
        });

        it('should rollback and record failed transaction on unexpected error', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            mockQueryRunner.manager.save.mockRejectedValue(new Error('Unexpected DB error'));
            transactionRepo.create.mockReturnValue({});
            transactionRepo.save.mockResolvedValue({});

            await expect(
                service.convertCurrency(userId, convertDto),
            ).rejects.toThrow('Unexpected DB error');

            expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
            expect(transactionRepo.save).toHaveBeenCalled();
        });

        it('should NOT record failed transaction for BadRequestException', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            mockGetOne.mockResolvedValue({
                balance: '10.00000000',
            });

            await expect(
                service.convertCurrency(userId, { ...convertDto, amount: 1000 }),
            ).rejects.toThrow(BadRequestException);

            expect(transactionRepo.save).not.toHaveBeenCalled();
        });
    });


    describe('trade', () => {
        const userId = 'user-1';
        const tradeDto = {
            fromCurrency: SupportedCurrency.NGN,
            toCurrency: SupportedCurrency.USD,
            amount: 5000,
        };

        const mockSavedTx = {
            id: 'tx-trade-1',
            type: TransactionType.TRADE,
            status: TransactionStatus.PENDING,
        };

        beforeEach(() => {
            fxService.convertAmount.mockResolvedValue({
                toAmount: '3.22580000',
                rate: '0.00064516',
                source: 'live',
            });
            mockGetOne.mockResolvedValue({
                balance: '100000.00000000',
                currency: SupportedCurrency.NGN,
            });
            mockQueryRunner.manager.create.mockReturnValue(mockSavedTx);
            mockQueryRunner.manager.save.mockResolvedValue(mockSavedTx);
            mockQueryRunner.manager.update.mockResolvedValue({ affected: 1 });
            mockExecute.mockResolvedValue({ affected: 1 });
        });

        it('should execute a NGN → foreign currency trade successfully', async () => {
            transactionRepo.findOne.mockResolvedValue(null);

            const result = await service.trade(userId, tradeDto);

            expect(fxService.convertAmount).toHaveBeenCalledWith(
                SupportedCurrency.NGN,
                SupportedCurrency.USD,
                '5000.00000000',
            );
            expect(mockQueryRunner.manager.create).toHaveBeenCalledWith(
                Transaction,
                expect.objectContaining({
                    type: TransactionType.TRADE,
                    fromCurrency: SupportedCurrency.NGN,
                    toCurrency: SupportedCurrency.USD,
                }),
            );
            expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
            expect(result.status).toBe(TransactionStatus.COMPLETED);
        });

        it('should execute a foreign currency → NGN trade successfully', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            mockGetOne.mockResolvedValue({
                balance: '500.00000000',
                currency: SupportedCurrency.USD,
            });
            fxService.convertAmount.mockResolvedValue({
                toAmount: '775000.00000000',
                rate: '1550.00000000',
                source: 'live',
            });

            const result = await service.trade(userId, {
                fromCurrency: SupportedCurrency.USD,
                toCurrency: SupportedCurrency.NGN,
                amount: 500,
            });

            expect(result.status).toBe(TransactionStatus.COMPLETED);
        });

        it('should throw BadRequestException when neither currency is NGN', async () => {
            await expect(
                service.trade(userId, {
                    fromCurrency: SupportedCurrency.USD,
                    toCurrency: SupportedCurrency.EUR,
                    amount: 100,
                }),
            ).rejects.toThrow('Trades must involve NGN');

            expect(fxService.convertAmount).not.toHaveBeenCalled();
        });

        it('should throw BadRequestException when trading same currency', async () => {
            await expect(
                service.trade(userId, {
                    fromCurrency: SupportedCurrency.NGN,
                    toCurrency: SupportedCurrency.NGN,
                    amount: 1000,
                }),
            ).rejects.toThrow(BadRequestException);
        });

        it('should throw BadRequestException when balance is insufficient', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            mockGetOne.mockResolvedValue({
                balance: '100.00000000',
                currency: SupportedCurrency.NGN,
            });

            await expect(
                service.trade(userId, { ...tradeDto, amount: 5000 }),
            ).rejects.toThrow(BadRequestException);

            expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
        });

        it('should return existing transaction on duplicate idempotency key', async () => {
            const existingTx = { id: 'tx-dup-trade', status: TransactionStatus.COMPLETED };
            transactionRepo.findOne.mockResolvedValue(existingTx);

            const result = await service.trade(userId, {
                ...tradeDto,
                idempotencyKey: 'trade-dup-key',
            });

            expect(result).toEqual(existingTx);
            expect(fxService.convertAmount).not.toHaveBeenCalled();
        });

        it('should rollback and record failed transaction on unexpected error', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            mockQueryRunner.manager.save.mockRejectedValue(new Error('DB failure'));
            transactionRepo.create.mockReturnValue({});
            transactionRepo.save.mockResolvedValue({});

            await expect(service.trade(userId, tradeDto)).rejects.toThrow('DB failure');

            expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
            expect(transactionRepo.save).toHaveBeenCalled();
        });

        it('should always release queryRunner even when an error occurs', async () => {
            transactionRepo.findOne.mockResolvedValue(null);
            mockQueryRunner.manager.save.mockRejectedValue(new Error('Any error'));
            transactionRepo.create.mockReturnValue({});
            transactionRepo.save.mockResolvedValue({});

            await expect(service.trade(userId, tradeDto)).rejects.toThrow();

            expect(mockQueryRunner.release).toHaveBeenCalled();
        });
    });
});