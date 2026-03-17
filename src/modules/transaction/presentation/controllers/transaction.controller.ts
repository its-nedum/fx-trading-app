import {
    Controller,
    Get,
    Param,
    Query,
    UseGuards,
    ParseUUIDPipe,
} from '@nestjs/common';
import {
    ApiTags,
    ApiOperation,
    ApiResponse,
    ApiBearerAuth,
} from '@nestjs/swagger';
import { TransactionsService } from '../../application/services/transaction.service';
import { TransactionQueryDto } from '../../application/dtos/transaction-query.dto';
import { JwtAuthGuard } from '../../../auth/infrastructure/guards/jwt-auth.guard';
import { GetUser } from '../../../../shared/decorators/get-user.decorator';
import { User } from '../../../user/domain/entities/user.entity';

@ApiTags('Transactions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('transactions')
export class TransactionsController {
    constructor(private readonly transactionsService: TransactionsService) { }

    @Get()
    @ApiOperation({
        summary: 'Get paginated transaction history with optional filters',
    })
    @ApiResponse({ status: 200, description: 'Transactions retrieved' })
    async getTransactions(
        @GetUser() user: User,
        @Query() query: TransactionQueryDto,
    ) {
        return this.transactionsService.findByUser(user.id, query);
    }

    @Get('stats')
    @ApiOperation({ summary: 'Get transaction statistics for the current user' })
    async getStats(@GetUser() user: User) {
        return this.transactionsService.getTransactionStats(user.id);
    }

    @Get(':id')
    @ApiOperation({ summary: 'Get a single transaction by ID' })
    @ApiResponse({ status: 200, description: 'Transaction found' })
    @ApiResponse({ status: 404, description: 'Transaction not found' })
    async getTransaction(
        @GetUser() user: User,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.transactionsService.findOneByUser(user.id, id);
    }
}
