import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FxService } from './application/services/fx.service';
import { FxController } from './presentation/controllers/fx.controller';
import { FxRate } from './domain/entities/fx-rate.entity';

@Module({
    imports: [
        TypeOrmModule.forFeature([FxRate]),
    ],
    providers: [FxService],
    controllers: [FxController],
    exports: [FxService],
})
export class FxModule { }
