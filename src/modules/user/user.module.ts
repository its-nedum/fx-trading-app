import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersService } from './application/services/user.service';
import { User } from './domain/entities/user.entity';
import { OtpVerification } from './domain/entities/otp-verification.entity';

@Module({
    imports: [TypeOrmModule.forFeature([User, OtpVerification])],
    providers: [UsersService],
    exports: [UsersService],
})
export class UserModule { }
