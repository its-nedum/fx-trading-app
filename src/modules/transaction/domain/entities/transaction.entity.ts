import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { User } from '../../../user/domain/entities/user.entity';
import { SupportedCurrency } from '../../../wallet/domain/entities/wallet-balance.entity';

export enum TransactionType {
  FUNDING = 'funding',
  CONVERSION = 'conversion',
  TRADE = 'trade',
  WITHDRAWAL = 'withdrawal',
  TRANSFER = 'transfer',
}

export enum TransactionStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  FAILED = 'failed',
  REVERSED = 'reversed',
}

@Entity('transactions')
@Index(['userId', 'createdAt'])
@Index(['idempotencyKey'], { unique: true, where: '"idempotency_key" IS NOT NULL' })
export class Transaction {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, (user) => user.transactions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @ApiProperty({ enum: TransactionType })
  @Column({ type: 'enum', enum: TransactionType })
  type: TransactionType;

  @ApiProperty({ enum: TransactionStatus })
  @Column({
    type: 'enum',
    enum: TransactionStatus,
    default: TransactionStatus.PENDING,
  })
  status: TransactionStatus;

  @ApiProperty()
  @Column({ type: 'enum', enum: SupportedCurrency, nullable: true })
  fromCurrency: SupportedCurrency;

  @ApiProperty()
  @Column({ type: 'enum', enum: SupportedCurrency, nullable: true })
  toCurrency: SupportedCurrency;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 20, scale: 8 })
  fromAmount: string;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 20, scale: 8, nullable: true })
  toAmount: string;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 20, scale: 8, nullable: true })
  rate: string;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 20, scale: 8, default: '0' })
  fee: string;

  @ApiProperty()
  @Column({ nullable: true, length: 255 })
  description: string;

  @ApiProperty()
  @Column({ nullable: true, length: 255, name: 'idempotency_key' })
  idempotencyKey: string;

  @ApiProperty()
  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any>;

  @ApiProperty()
  @Column({ nullable: true })
  failureReason: string;

  @ApiProperty()
  @CreateDateColumn()
  createdAt: Date;

  @ApiProperty()
  @UpdateDateColumn()
  updatedAt: Date;
}
