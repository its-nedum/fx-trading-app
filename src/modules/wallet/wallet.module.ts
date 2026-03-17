import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletService } from './application/services/wallet.service';
import { WalletController } from './presentation/controllers/wallet.controller';
import { WalletBalance } from './domain/entities/wallet-balance.entity';
import { Transaction } from '../transaction/domain/entities/transaction.entity';
import { FxModule } from '../fx/fx.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([WalletBalance, Transaction]),
        FxModule,
    ],
    providers: [WalletService],
    controllers: [WalletController],
    exports: [WalletService],
})
export class WalletModule { }
