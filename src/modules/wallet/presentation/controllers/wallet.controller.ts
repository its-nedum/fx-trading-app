import {
    Controller,
    Get,
    Post,
    Body,
    HttpCode,
    HttpStatus,
    UseGuards,
} from '@nestjs/common';
import {
    ApiTags,
    ApiOperation,
    ApiResponse,
    ApiBearerAuth,
} from '@nestjs/swagger';
import { WalletService } from '../../application/services/wallet.service';
import { FundWalletDto, ConvertCurrencyDto, TradeDto } from '../../application/dtos/wallet.dto';
import { JwtAuthGuard } from '../../../auth/infrastructure/guards/jwt-auth.guard';
import { GetUser } from '../../../../shared/decorators/get-user.decorator';
import { User } from '../../../user/domain/entities/user.entity';

@ApiTags('Wallet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('wallet')
export class WalletController {
    constructor(private readonly walletService: WalletService) { }

    @Get()
    @ApiOperation({ summary: 'Get all wallet balances for the authenticated user' })
    @ApiResponse({ status: 200, description: 'Wallet balances retrieved' })
    async getWallet(@GetUser() user: User) {
        return this.walletService.getWalletBalances(user.id);
    }

    @Post('fund')
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Fund wallet in NGN or any supported currency' })
    @ApiResponse({ status: 201, description: 'Wallet funded successfully' })
    @ApiResponse({ status: 400, description: 'Invalid amount or currency' })
    async fundWallet(
        @GetUser() user: User,
        @Body() fundWalletDto: FundWalletDto,
    ) {
        return this.walletService.fundWallet(user.id, fundWalletDto);
    }

    @Post('convert')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Convert between any two supported currencies using real-time FX rates',
    })
    @ApiResponse({ status: 200, description: 'Currency conversion successful' })
    @ApiResponse({ status: 400, description: 'Insufficient balance or invalid pair' })
    @ApiResponse({ status: 503, description: 'FX rate unavailable' })
    async convertCurrency(
        @GetUser() user: User,
        @Body() convertDto: ConvertCurrencyDto,
    ) {
        return this.walletService.convertCurrency(user.id, convertDto);
    }

    @Post('trade')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Trade NGN against other currencies (must involve NGN)',
        description:
            'Trade Naira (NGN) for a foreign currency or vice versa. ' +
            'One side of the pair must be NGN. Use /wallet/convert for non-NGN pairs.',
    })
    @ApiResponse({ status: 200, description: 'Trade executed successfully' })
    @ApiResponse({ status: 400, description: 'Insufficient balance, same currency, or no NGN in pair' })
    @ApiResponse({ status: 503, description: 'FX rate service unavailable' })
    async trade(@GetUser() user: User, @Body() tradeDto: TradeDto) {
        return this.walletService.trade(user.id, tradeDto);
    }
}
