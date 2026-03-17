import {
    Injectable,
    ConflictException,
    NotFoundException,
    BadRequestException,
    Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserStatus } from '../../domain/entities/user.entity';
import { OtpVerification, OtpPurpose } from '../../domain/entities/otp-verification.entity';
import { RegisterDto } from '../../../auth/application/dtos/auth.dto';
import { envConfig } from '../../../../config/env.config';

@Injectable()
export class UsersService {
    private readonly logger = new Logger(UsersService.name);
    private readonly SALT_ROUNDS = 12;

    constructor(
        @InjectRepository(User)
        private userRepository: Repository<User>,
        @InjectRepository(OtpVerification)
        private otpRepository: Repository<OtpVerification>,
    ) { }

    async create(registerDto: RegisterDto): Promise<User> {
        const existing = await this.userRepository.findOne({
            where: { email: registerDto.email },
        });
        if (existing) {
            throw new ConflictException('An account with this email already exists');
        }

        const hashedPassword = await bcrypt.hash(
            registerDto.password,
            this.SALT_ROUNDS,
        );

        const user = this.userRepository.create({
            email: registerDto.email,
            firstName: registerDto.firstName,
            lastName: registerDto.lastName,
            password: hashedPassword,
            status: UserStatus.PENDING,
            isEmailVerified: false,
        });

        return this.userRepository.save(user);
    }

    async findByEmail(email: string): Promise<User | null> {
        return this.userRepository.findOne({ where: { email } });
    }

    async findById(id: string): Promise<User | null> {
        return this.userRepository.findOne({ where: { id } });
    }

    async findByIdOrFail(id: string): Promise<User> {
        const user = await this.findById(id);
        if (!user) throw new NotFoundException('User not found');
        return user;
    }

    async validatePassword(
        plainPassword: string,
        hashedPassword: string,
    ): Promise<boolean> {
        return bcrypt.compare(plainPassword, hashedPassword);
    }

    async markEmailVerified(userId: string): Promise<void> {
        await this.userRepository.update(userId, {
            isEmailVerified: true,
            status: UserStatus.ACTIVE,
        });
    }

    async updateLastLogin(userId: string): Promise<void> {
        await this.userRepository.update(userId, { lastLoginAt: new Date() });
    }

    async updatePassword(userId: string, newPassword: string): Promise<void> {
        const hashed = await bcrypt.hash(newPassword, this.SALT_ROUNDS);
        await this.userRepository.update(userId, { password: hashed });
    }

    async createOtp(userId: string, purpose: OtpPurpose): Promise<string> {
        // Invalidate any existing unused OTPs for this user+purpose
        await this.otpRepository.update(
            { userId, purpose, isUsed: false },
            { isUsed: true },
        );

        const code = this.generateOtpCode();
        const expiryMinutes = envConfig.otpExpiryMinutes;
        const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);

        const otp = this.otpRepository.create({
            userId,
            code,
            purpose,
            isUsed: false,
            expiresAt,
        });

        await this.otpRepository.save(otp);
        return code;
    }

    async verifyOtp(
        userId: string,
        code: string,
        purpose: OtpPurpose,
    ): Promise<boolean> {
        const otp = await this.otpRepository.findOne({
            where: { userId, code, purpose, isUsed: false },
            order: { createdAt: 'DESC' },
        });

        if (!otp) {
            throw new BadRequestException('Invalid OTP code');
        }

        if (otp.isExpired) {
            throw new BadRequestException('OTP has expired. Please request a new one.');
        }

        await this.otpRepository.update(otp.id, { isUsed: true });
        return true;
    }

    async verifyOtpByEmail(
        email: string,
        code: string,
        purpose: OtpPurpose,
    ): Promise<User> {
        const user = await this.findByEmail(email);
        if (!user) throw new NotFoundException('User not found');
        await this.verifyOtp(user.id, code, purpose);
        return user;
    }

    private generateOtpCode(): string {
        return Math.floor(100000 + Math.random() * 900000).toString();
    }
}
