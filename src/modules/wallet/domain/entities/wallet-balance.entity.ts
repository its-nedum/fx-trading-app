import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Check,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { User } from '../../../user/domain/entities/user.entity';

export enum SupportedCurrency {
  NGN = 'NGN',
  USD = 'USD',
  EUR = 'EUR',
  GBP = 'GBP',
  CAD = 'CAD',
  JPY = 'JPY',
  AUD = 'AUD',
  CHF = 'CHF',
  CNY = 'CNY',
  ZAR = 'ZAR',
  GHS = 'GHS',
  KES = 'KES',
}

export const SUPPORTED_CURRENCIES = Object.values(SupportedCurrency);

@Entity('wallet_balances')
@Index(['userId', 'currency'], { unique: true })
@Check('"balance" >= 0')
export class WalletBalance {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, (user) => user.walletBalances, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @ApiProperty({ enum: SupportedCurrency })
  @Column({ type: 'enum', enum: SupportedCurrency })
  currency: SupportedCurrency;

  @ApiProperty()
  @Column({
    type: 'decimal',
    precision: 20,
    scale: 8,
    default: '0.00000000',
  })
  balance: string;

  @ApiProperty()
  @CreateDateColumn()
  createdAt: Date;

  @ApiProperty()
  @UpdateDateColumn()
  updatedAt: Date;
}
