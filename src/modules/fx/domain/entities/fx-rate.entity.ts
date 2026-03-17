import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { SupportedCurrency } from '../../../wallet/domain/entities/wallet-balance.entity';

@Entity('fx_rates')
@Index(['baseCurrency', 'targetCurrency'], { unique: true })
export class FxRate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ApiProperty()
  @Column({ type: 'enum', enum: SupportedCurrency })
  baseCurrency: SupportedCurrency;

  @ApiProperty()
  @Column({ type: 'enum', enum: SupportedCurrency })
  targetCurrency: SupportedCurrency;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 20, scale: 8 })
  rate: string;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 20, scale: 8, default: '0' })
  buyRate: string;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 20, scale: 8, default: '0' })
  sellRate: string;

  @ApiProperty()
  @Column({ nullable: true })
  source: string;

  @ApiProperty()
  @Column({ type: 'timestamp' })
  fetchedAt: Date;

  @ApiProperty()
  @Column({ type: 'timestamp' })
  expiresAt: Date;

  @ApiProperty()
  @CreateDateColumn()
  createdAt: Date;

  @ApiProperty()
  @UpdateDateColumn()
  updatedAt: Date;

  get isExpired(): boolean {
    return new Date() > this.expiresAt;
  }
}
