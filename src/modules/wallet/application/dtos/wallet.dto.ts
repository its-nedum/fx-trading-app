import {
  IsEnum,
  IsNumber,
  IsPositive,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { SupportedCurrency } from '../../domain/entities/wallet-balance.entity';

export class FundWalletDto {
  @ApiProperty({ example: 50000, description: 'Amount to fund (in specified currency)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  @Min(100)
  amount: number;

  @ApiProperty({ enum: SupportedCurrency, example: SupportedCurrency.NGN })
  @IsEnum(SupportedCurrency, { message: 'Invalid currency' })
  currency: SupportedCurrency;

  @ApiPropertyOptional({ example: 'Bank transfer', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional({ description: 'Idempotency key to prevent duplicate funding' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  idempotencyKey?: string;
}

export class ConvertCurrencyDto {
  @ApiProperty({ enum: SupportedCurrency, example: SupportedCurrency.NGN })
  @IsEnum(SupportedCurrency, { message: 'Invalid source currency' })
  fromCurrency: SupportedCurrency;

  @ApiProperty({ enum: SupportedCurrency, example: SupportedCurrency.USD })
  @IsEnum(SupportedCurrency, { message: 'Invalid target currency' })
  toCurrency: SupportedCurrency;

  @ApiProperty({ example: 1000, description: 'Amount of source currency to convert' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  amount: number;

  @ApiPropertyOptional({ description: 'Idempotency key to prevent duplicate conversions' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  idempotencyKey?: string;
}

export class TradeDto {
  @ApiProperty({ enum: SupportedCurrency, example: SupportedCurrency.NGN })
  @IsEnum(SupportedCurrency, { message: 'Invalid source currency' })
  fromCurrency: SupportedCurrency;

  @ApiProperty({ enum: SupportedCurrency, example: SupportedCurrency.USD })
  @IsEnum(SupportedCurrency, { message: 'Invalid target currency' })
  toCurrency: SupportedCurrency;

  @ApiProperty({ example: 5000, description: 'Amount to trade' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  amount: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  idempotencyKey?: string;
}
