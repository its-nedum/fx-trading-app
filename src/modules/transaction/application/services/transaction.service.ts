import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Transaction } from '../../domain/entities/transaction.entity';
import { TransactionQueryDto } from '../../application/dtos/transaction-query.dto';

export interface PaginatedTransactions {
    data: Transaction[];
    meta: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    };
}

@Injectable()
export class TransactionsService {
    constructor(
        @InjectRepository(Transaction)
        private transactionRepository: Repository<Transaction>,
    ) { }

    async findByUser(
        userId: string,
        query: TransactionQueryDto,
    ): Promise<PaginatedTransactions> {
        const { page = 1, limit = 20, type, status, currency, startDate, endDate } = query;

        const qb = this.transactionRepository
            .createQueryBuilder('tx')
            .where('tx.userId = :userId', { userId });

        if (type) qb.andWhere('tx.type = :type', { type });
        if (status) qb.andWhere('tx.status = :status', { status });
        if (currency) {
            qb.andWhere(
                '(tx.fromCurrency = :currency OR tx.toCurrency = :currency)',
                { currency },
            );
        }
        if (startDate) {
            qb.andWhere('tx.createdAt >= :startDate', {
                startDate: new Date(startDate),
            });
        }
        if (endDate) {
            const end = new Date(endDate);
            end.setHours(23, 59, 59, 999);
            qb.andWhere('tx.createdAt <= :endDate', { endDate: end });
        }

        qb.orderBy('tx.createdAt', 'DESC')
            .skip((page - 1) * limit)
            .take(limit);

        const [data, total] = await qb.getManyAndCount();

        return {
            data,
            meta: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            },
        };
    }

    async findOneByUser(userId: string, transactionId: string): Promise<Transaction> {
        const tx = await this.transactionRepository.findOne({
            where: { id: transactionId, userId },
        });

        if (!tx) throw new NotFoundException('Transaction not found');
        return tx;
    }

    async getTransactionStats(userId: string) {
        const result = await this.transactionRepository
            .createQueryBuilder('tx')
            .select('tx.type', 'type')
            .addSelect('tx.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .addSelect('SUM(CAST(tx.fromAmount AS DECIMAL))', 'totalAmount')
            .where('tx.userId = :userId', { userId })
            .groupBy('tx.type')
            .addGroupBy('tx.status')
            .getRawMany();

        return result;
    }
}
