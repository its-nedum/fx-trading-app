import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionsService } from './application/services/transaction.service';
import { TransactionsController } from './presentation/controllers/transaction.controller';
import { Transaction } from './domain/entities/transaction.entity';

@Module({
    imports: [TypeOrmModule.forFeature([Transaction])],
    providers: [TransactionsService],
    controllers: [TransactionsController],
    exports: [TransactionsService],
})
export class TransactionsModule { }
