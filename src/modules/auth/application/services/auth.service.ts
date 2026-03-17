import {
    Injectable,
    UnauthorizedException,
    BadRequestException,
    ForbiddenException,
    Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../../../user/application/services/user.service';
import { WalletService } from '../../../wallet/application/services/wallet.service';
import { MailService } from '../../../../shared/services/mail.service';
import { OtpPurpose } from '../../../user/domain/entities/otp-verification.entity';
import { UserStatus } from '../../../user/domain/entities/user.entity';
import {
    RegisterDto,
    VerifyEmailDto,
    LoginDto,
    ResendOtpDto,
    ForgotPasswordDto,
    ResetPasswordDto,
} from '../dtos/auth.dto';
import { envConfig } from '../../../../config/env.config';

export interface AuthTokens {
    accessToken: string;
    tokenType: string;
    expiresIn: string;
}

export interface AuthResponse {
    user: {
        id: string;
        email: string;
        firstName: string;
        lastName: string;
        role: string;
        isEmailVerified: boolean;
        status: string;
    };
    tokens?: AuthTokens;
    message?: string;
}

@Injectable()
export class AuthService {
    private readonly logger = new Logger(AuthService.name);

    constructor(
        private usersService: UsersService,
        private jwtService: JwtService,
        private walletService: WalletService,
        private mailService: MailService,
    ) { }

    async register(registerDto: RegisterDto): Promise<AuthResponse> {
        const user = await this.usersService.create(registerDto);

        // Generate OTP
        const otp = await this.usersService.createOtp(
            user.id,
            OtpPurpose.EMAIL_VERIFICATION,
        );

        // Send OTP email
        try {
            await this.mailService.sendOtpEmail(
                user.email,
                user.firstName,
                otp,
                'verification',
            );
        } catch (err) {
            this.logger.error(`Failed to send OTP email: ${err.message}`);
        }

        // Initialize wallet balances for all supported currencies
        await this.walletService.initializeUserWallet(user.id);

        this.logger.log(`User registered: ${user.email}`);

        return {
            user: this.sanitizeUser(user),
            message:
                'Registration successful. Please check your email for the verification OTP.',
        };
    }

    async verifyEmail(verifyDto: VerifyEmailDto): Promise<AuthResponse> {
        const user = await this.usersService.verifyOtpByEmail(
            verifyDto.email,
            verifyDto.otp,
            OtpPurpose.EMAIL_VERIFICATION,
        );

        if (user.isEmailVerified) {
            throw new BadRequestException('Email is already verified');
        }

        await this.usersService.markEmailVerified(user.id);

        // Send welcome email
        try {
            await this.mailService.sendWelcomeEmail(user.email, user.firstName);
        } catch (err) {
            this.logger.error(`Failed to send welcome email: ${err.message}`);
        }

        const tokens = this.generateTokens(user.id, user.email, user.role);
        const updatedUser = await this.usersService.findByIdOrFail(user.id);

        this.logger.log(`Email verified for user: ${user.email}`);

        return {
            user: this.sanitizeUser(updatedUser),
            tokens,
            message: 'Email verified successfully. Welcome!',
        };
    }

    async login(loginDto: LoginDto): Promise<AuthResponse> {
        const user = await this.usersService.findByEmail(loginDto.email);

        if (!user) {
            throw new UnauthorizedException('Invalid email or password');
        }

        const isPasswordValid = await this.usersService.validatePassword(
            loginDto.password,
            user.password,
        );

        if (!isPasswordValid) {
            throw new UnauthorizedException('Invalid email or password');
        }

        if (!user.isEmailVerified) {
            throw new ForbiddenException(
                'Please verify your email before logging in',
            );
        }

        if (user.status === UserStatus.SUSPENDED) {
            throw new ForbiddenException(
                'Your account has been suspended. Contact support.',
            );
        }

        await this.usersService.updateLastLogin(user.id);

        const tokens = this.generateTokens(user.id, user.email, user.role);

        this.logger.log(`User logged in: ${user.email}`);

        return {
            user: this.sanitizeUser(user),
            tokens,
        };
    }

    async resendOtp(resendDto: ResendOtpDto): Promise<{ message: string }> {
        const user = await this.usersService.findByEmail(resendDto.email);

        if (!user) {
            // For security we don't reveal whether email exists
            return {
                message: 'If that email exists, a new OTP has been sent.',
            };
        }

        if (user.isEmailVerified) {
            throw new BadRequestException('Email is already verified');
        }

        const otp = await this.usersService.createOtp(
            user.id,
            OtpPurpose.EMAIL_VERIFICATION,
        );

        try {
            await this.mailService.sendOtpEmail(
                user.email,
                user.firstName,
                otp,
                'verification',
            );
        } catch (err) {
            this.logger.error(`Failed to resend OTP: ${err.message}`);
        }

        return { message: 'If that email exists, a new OTP has been sent.' };
    }

    async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
        const user = await this.usersService.findByEmail(dto.email);

        if (user && user.isEmailVerified) {
            const otp = await this.usersService.createOtp(
                user.id,
                OtpPurpose.PASSWORD_RESET,
            );
            try {
                await this.mailService.sendOtpEmail(
                    user.email,
                    user.firstName,
                    otp,
                    'password_reset',
                );
            } catch (err) {
                this.logger.error(`Failed to send password reset email: ${err.message}`);
            }
        }

        return {
            message:
                'If a verified account exists with that email, a password reset OTP has been sent.',
        };
    }

    async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
        const user = await this.usersService.verifyOtpByEmail(
            dto.email,
            dto.otp,
            OtpPurpose.PASSWORD_RESET,
        );

        await this.usersService.updatePassword(user.id, dto.newPassword);

        return { message: 'Password reset successfully. Please log in.' };
    }

    private generateTokens(
        userId: string,
        email: string,
        role: string,
    ): AuthTokens {
        const payload = { sub: userId, email, role };

        return {
            accessToken: this.jwtService.sign(payload),
            tokenType: 'Bearer',
            expiresIn: String(envConfig.jwtExpiresIn),
        };
    }

    private sanitizeUser(user: any) {
        return {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
            status: user.status,
        };
    }
}
