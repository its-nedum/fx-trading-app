import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './application/services/auth.service';
import { AuthController } from './presentation/controllers/auth.controller';
import { JwtStrategy } from './infrastructure/strategies/jwt.strategy';
import { UserModule } from '../user/user.module';
import { WalletModule } from '../wallet/wallet.module';
import { MailService } from '../../shared/services/mail.service';
import { envConfig } from '../../config/env.config';

@Module({
    imports: [
        UserModule,
        WalletModule,
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.registerAsync({
            imports: [],
            useFactory: () => ({
                secret: envConfig.jwtSecret,
                signOptions: {
                    expiresIn: envConfig.jwtExpiresIn,
                },
            }),
            inject: [],
        }),
    ],
    providers: [AuthService, JwtStrategy, MailService],
    controllers: [AuthController],
    exports: [AuthService, JwtModule],
})
export class AuthModule { }
