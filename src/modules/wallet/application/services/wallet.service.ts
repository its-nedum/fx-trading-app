import {
    Injectable,
    BadRequestException,
    NotFoundException,
    Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, QueryRunner } from 'typeorm';
import Decimal from 'decimal.js';
import {
    WalletBalance,
    SupportedCurrency,
    SUPPORTED_CURRENCIES,
} from '../../domain/entities/wallet-balance.entity';
import {
    Transaction,
    TransactionType,
    TransactionStatus,
} from '../../../transaction/domain/entities/transaction.entity';
import { FxService } from '../../../fx/application/services/fx.service';
import { FundWalletDto, ConvertCurrencyDto, TradeDto } from '../dtos/wallet.dto';

// Configure Decimal.js for financial precision
Decimal.set({ precision: 28, rounding: Decimal.ROUND_DOWN });

export interface WalletSummary {
    balances: Array<{
        currency: SupportedCurrency;
        balance: string;
        updatedAt: Date;
    }>;
    userId: string;
}

@Injectable()
export class WalletService {
    private readonly logger = new Logger(WalletService.name);

    constructor(
        @InjectRepository(WalletBalance)
        private walletBalanceRepository: Repository<WalletBalance>,
        @InjectRepository(Transaction)
        private transactionRepository: Repository<Transaction>,
        private fxService: FxService,
        private dataSource: DataSource,
    ) { }

    async initializeUserWallet(userId: string): Promise<void> {
        const existing = await this.walletBalanceRepository.find({
            where: { userId },
        });
        const existingCurrencies = new Set(existing.map((b) => b.currency));

        const toCreate = SUPPORTED_CURRENCIES.filter(
            (c) => !existingCurrencies.has(c),
        ).map((currency) =>
            this.walletBalanceRepository.create({ userId, currency, balance: '0' }),
        );

        if (toCreate.length > 0) {
            await this.walletBalanceRepository.save(toCreate);
        }
    }

    async getWalletBalances(userId: string): Promise<WalletSummary> {
        const balances = await this.walletBalanceRepository.find({
            where: { userId },
            order: { currency: 'ASC' },
        });

        if (!balances.length) {
            throw new NotFoundException('Wallet not found');
        }

        return {
            userId,
            balances: balances.map((b) => ({
                currency: b.currency,
                balance: b.balance,
                updatedAt: b.updatedAt,
            })),
        };
    }

    async getBalanceByCurrency(
        userId: string,
        currency: SupportedCurrency,
    ): Promise<string> {
        const balance = await this.walletBalanceRepository.findOne({
            where: { userId, currency },
        });
        return balance?.balance ?? '0';
    }

    async fundWallet(
        userId: string,
        dto: FundWalletDto,
    ): Promise<Transaction> {
        // Idempotency check
        if (dto.idempotencyKey) {
            const existing = await this.transactionRepository.findOne({
                where: { idempotencyKey: dto.idempotencyKey, userId },
            });
            if (existing) {
                this.logger.warn(`Duplicate funding request: ${dto.idempotencyKey}`);
                return existing;
            }
        }

        const amount = new Decimal(dto.amount);

        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction('SERIALIZABLE');

        try {
            // Create pending transaction
            const transaction = queryRunner.manager.create(Transaction, {
                userId,
                type: TransactionType.FUNDING,
                status: TransactionStatus.PENDING,
                fromCurrency: dto.currency,
                toCurrency: dto.currency,
                fromAmount: amount.toFixed(8),
                toAmount: amount.toFixed(8),
                rate: '1',
                fee: '0',
                description: dto.description || `Wallet funding in ${dto.currency}`,
                idempotencyKey: dto.idempotencyKey ? dto.idempotencyKey : undefined,
            });

            const savedTx = await queryRunner.manager.save(Transaction, transaction);

            // Update wallet balance with row-level lock
            await this.incrementBalance(
                queryRunner,
                userId,
                dto.currency,
                amount.toFixed(8),
            );

            // Mark transaction complete
            await queryRunner.manager.update(Transaction, savedTx.id, {
                status: TransactionStatus.COMPLETED,
            });

            await queryRunner.commitTransaction();

            this.logger.log(
                `Wallet funded: userId=${userId}, amount=${amount} ${dto.currency}`,
            );

            return { ...savedTx, status: TransactionStatus.COMPLETED };
        } catch (err) {
            await queryRunner.rollbackTransaction();
            this.logger.error(`Wallet funding failed: ${err.message}`);
            throw err;
        } finally {
            await queryRunner.release();
        }
    }

    async convertCurrency(
        userId: string,
        dto: ConvertCurrencyDto,
    ): Promise<Transaction> {
        if (dto.fromCurrency === dto.toCurrency) {
            throw new BadRequestException('Cannot convert to the same currency');
        }

        // Idempotency check
        if (dto.idempotencyKey) {
            const existing = await this.transactionRepository.findOne({
                where: { idempotencyKey: dto.idempotencyKey, userId },
            });
            if (existing) return existing;
        }

        const fromAmount = new Decimal(dto.amount);

        // Get FX rate before locking
        const { toAmount, rate, source } = await this.fxService.convertAmount(
            dto.fromCurrency,
            dto.toCurrency,
            fromAmount.toFixed(8),
        );

        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction('SERIALIZABLE');

        try {
            // Verify and deduct source balance with lock
            const currentBalance = await this.getLockedBalance(
                queryRunner,
                userId,
                dto.fromCurrency,
            );

            if (new Decimal(currentBalance).lt(fromAmount)) {
                throw new BadRequestException(
                    `Insufficient ${dto.fromCurrency} balance. Available: ${currentBalance}`,
                );
            }

            // Create pending transaction
            const transaction = queryRunner.manager.create(Transaction, {
                userId,
                type: TransactionType.CONVERSION,
                status: TransactionStatus.PENDING,
                fromCurrency: dto.fromCurrency,
                toCurrency: dto.toCurrency,
                fromAmount: fromAmount.toFixed(8),
                toAmount,
                rate,
                fee: '0',
                description: `Convert ${fromAmount} ${dto.fromCurrency} to ${dto.toCurrency}`,
                idempotencyKey: dto.idempotencyKey ? dto.idempotencyKey : undefined,
                metadata: { rateSource: source },
            });

            const savedTx = await queryRunner.manager.save(Transaction, transaction);

            // Deduct from source
            await this.decrementBalance(
                queryRunner,
                userId,
                dto.fromCurrency,
                fromAmount.toFixed(8),
            );

            // Credit to target
            await this.incrementBalance(queryRunner, userId, dto.toCurrency, toAmount);

            // Complete transaction
            await queryRunner.manager.update(Transaction, savedTx.id, {
                status: TransactionStatus.COMPLETED,
            });

            await queryRunner.commitTransaction();

            this.logger.log(
                `Conversion: userId=${userId}, ${fromAmount} ${dto.fromCurrency} -> ${toAmount} ${dto.toCurrency} @ ${rate}`,
            );

            return { ...savedTx, status: TransactionStatus.COMPLETED };
        } catch (err) {
            await queryRunner.rollbackTransaction();

            // Record failed transaction for audit
            if (!(err instanceof BadRequestException)) {
                await this.recordFailedTransaction(userId, dto, err.message);
            }

            throw err;
        } finally {
            await queryRunner.release();
        }
    }

    async trade(userId: string, dto: TradeDto): Promise<Transaction> {
        const isNgnTrade =
            dto.fromCurrency === SupportedCurrency.NGN ||
            dto.toCurrency === SupportedCurrency.NGN;

        if (!isNgnTrade) {
            throw new BadRequestException(
                'Trades must involve NGN (Naira). Use /wallet/convert for non-NGN pairs.',
            );
        }

        if (dto.fromCurrency === dto.toCurrency) {
            throw new BadRequestException('Cannot trade the same currency');
        }

        // Idempotency check
        if (dto.idempotencyKey) {
            const existing = await this.transactionRepository.findOne({
                where: { idempotencyKey: dto.idempotencyKey, userId },
            });
            if (existing) return existing;
        }

        const fromAmount = new Decimal(dto.amount);

        // Fetch rate outside transaction
        const { toAmount, rate, source } = await this.fxService.convertAmount(
            dto.fromCurrency,
            dto.toCurrency,
            fromAmount.toFixed(8),
        );

        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction('SERIALIZABLE');

        try {
            // Lock and check balance
            const currentBalance = await this.getLockedBalance(
                queryRunner,
                userId,
                dto.fromCurrency,
            );

            if (new Decimal(currentBalance).lt(fromAmount)) {
                throw new BadRequestException(
                    `Insufficient ${dto.fromCurrency} balance. Available: ${currentBalance}`,
                );
            }

            const transaction = queryRunner.manager.create(Transaction, {
                userId,
                type: TransactionType.TRADE,
                status: TransactionStatus.PENDING,
                fromCurrency: dto.fromCurrency,
                toCurrency: dto.toCurrency,
                fromAmount: fromAmount.toFixed(8),
                toAmount,
                rate,
                fee: '0',
                description: `Trade ${fromAmount} ${dto.fromCurrency} for ${dto.toCurrency}`,
                idempotencyKey: dto.idempotencyKey ? dto.idempotencyKey : undefined,
                metadata: { rateSource: source },
            });

            const savedTx = await queryRunner.manager.save(Transaction, transaction);

            await this.decrementBalance(
                queryRunner,
                userId,
                dto.fromCurrency,
                fromAmount.toFixed(8),
            );
            await this.incrementBalance(queryRunner, userId, dto.toCurrency, toAmount);

            await queryRunner.manager.update(Transaction, savedTx.id, {
                status: TransactionStatus.COMPLETED,
            });

            await queryRunner.commitTransaction();

            this.logger.log(
                `Trade: userId=${userId}, ${fromAmount} ${dto.fromCurrency} -> ${toAmount} ${dto.toCurrency} @ ${rate}`,
            );

            return { ...savedTx, status: TransactionStatus.COMPLETED };
        } catch (err) {
            await queryRunner.rollbackTransaction();
            if (!(err instanceof BadRequestException)) {
                await this.recordFailedTransaction(userId, dto, err.message);
            }
            throw err;
        } finally {
            await queryRunner.release();
        }
    }

    private async getLockedBalance(
        queryRunner: QueryRunner,
        userId: string,
        currency: SupportedCurrency,
    ): Promise<string> {
        const result = await queryRunner.manager
            .createQueryBuilder(WalletBalance, 'wb')
            .setLock('pessimistic_write')
            .where('wb.userId = :userId AND wb.currency = :currency', {
                userId,
                currency,
            })
            .getOne();

        if (!result) {
            throw new NotFoundException(`Wallet balance for ${currency} not found`);
        }

        return result.balance;
    }

    private async incrementBalance(
        queryRunner: QueryRunner,
        userId: string,
        currency: SupportedCurrency,
        amount: string,
    ): Promise<void> {
        await queryRunner.manager
            .createQueryBuilder()
            .update(WalletBalance)
            .set({
                balance: () => `balance + ${new Decimal(amount).toFixed(8)}`,
            })
            .where('userId = :userId AND currency = :currency', { userId, currency })
            .execute();
    }

    private async decrementBalance(
        queryRunner: QueryRunner,
        userId: string,
        currency: SupportedCurrency,
        amount: string,
    ): Promise<void> {
        const result = await queryRunner.manager
            .createQueryBuilder()
            .update(WalletBalance)
            .set({
                balance: () => `balance - ${new Decimal(amount).toFixed(8)}`,
            })
            .where(
                'userId = :userId AND currency = :currency AND balance >= :amount',
                { userId, currency, amount: new Decimal(amount).toFixed(8) },
            )
            .execute();

        if (result.affected === 0) {
            throw new BadRequestException(
                `Insufficient ${currency} balance or balance not found`,
            );
        }
    }

    private async recordFailedTransaction(
        userId: string,
        dto: any,
        reason: string,
    ): Promise<void> {
        try {
            await this.transactionRepository.save(
                this.transactionRepository.create({
                    userId,
                    type: dto.fromCurrency ? TransactionType.CONVERSION : TransactionType.FUNDING,
                    status: TransactionStatus.FAILED,
                    fromCurrency: dto.fromCurrency || dto.currency,
                    toCurrency: dto.toCurrency || dto.currency,
                    fromAmount: String(dto.amount),
                    toAmount: '0',
                    rate: '0',
                    fee: '0',
                    failureReason: reason,
                }),
            );
        } catch (err) {
            this.logger.error(`Failed to record failed transaction: ${err.message}`);
        }
    }
}
