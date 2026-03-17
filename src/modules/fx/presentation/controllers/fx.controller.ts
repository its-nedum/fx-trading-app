import {
    Controller,
    Get,
    Query,
    UseGuards,
    Param,
} from '@nestjs/common';
import {
    ApiTags,
    ApiOperation,
    ApiResponse,
    ApiBearerAuth,
    ApiQuery,
} from '@nestjs/swagger';
import { FxService } from '../../application/services/fx.service';
import { JwtAuthGuard } from '../../../auth/infrastructure/guards/jwt-auth.guard';
import { Public } from '../../../../shared/decorators/public.decorator';
import {
    SupportedCurrency,
    SUPPORTED_CURRENCIES,
} from '../../../wallet/domain/entities/wallet-balance.entity';

@ApiTags('FX Rates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('fx')
export class FxController {
    constructor(private readonly fxService: FxService) { }

    @Get('rates')
    @ApiOperation({
        summary: 'Get current FX rates (NGN as base by default)',
        description:
            'Retrieves real-time FX rates. Results are cached for performance. ' +
            'Optionally pass a base currency to get rates relative to it.',
    })
    @ApiQuery({
        name: 'base',
        required: false,
        enum: SupportedCurrency,
        description: 'Base currency (default: NGN)',
    })
    @ApiResponse({ status: 200, description: 'FX rates retrieved' })
    async getRates(
        @Query('base') base?: SupportedCurrency,
    ) {
        const baseCurrency = base || SupportedCurrency.NGN;
        const rates = await this.fxService.getRatesForCurrency(baseCurrency);
        return {
            baseCurrency,
            rates,
            supportedCurrencies: SUPPORTED_CURRENCIES,
        };
    }

    @Get('rates/:from/:to')
    @ApiOperation({ summary: 'Get a specific FX rate between two currencies' })
    @ApiResponse({ status: 200, description: 'Rate returned' })
    @ApiResponse({ status: 503, description: 'Rate unavailable' })
    async getSpecificRate(
        @Param('from') from: SupportedCurrency,
        @Param('to') to: SupportedCurrency,
    ) {
        return this.fxService.getRate(from, to);
    }

    @Get('currencies')
    @Public()
    @ApiOperation({ summary: 'List all supported currencies' })
    getSupportedCurrencies() {
        return { currencies: SUPPORTED_CURRENCIES };
    }
}
