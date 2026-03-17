import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { UsersService } from '../../../user/application/services/user.service';
import { WalletService } from '../../../wallet/application/services/wallet.service';
import { MailService } from '../../../../shared/services/mail.service';
import { OtpPurpose } from '../../../user/domain/entities/otp-verification.entity';
import { UserStatus, UserRole } from '../../../user/domain/entities/user.entity';

const mockUser = {
    id: 'user-uuid-1',
    email: 'test@example.com',
    firstName: 'John',
    lastName: 'Doe',
    password: 'hashed-password',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    isEmailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
};

const mockUsersService = () => ({
    create: jest.fn(),
    findByEmail: jest.fn(),
    findById: jest.fn(),
    findByIdOrFail: jest.fn(),
    validatePassword: jest.fn(),
    markEmailVerified: jest.fn(),
    updateLastLogin: jest.fn(),
    updatePassword: jest.fn(),
    createOtp: jest.fn(),
    verifyOtp: jest.fn(),
    verifyOtpByEmail: jest.fn(),
});

const mockWalletService = () => ({
    initializeUserWallet: jest.fn(),
});

const mockMailService = () => ({
    sendOtpEmail: jest.fn(),
    sendWelcomeEmail: jest.fn(),
});

const mockJwtService = () => ({
    sign: jest.fn(() => 'mock-jwt-token'),
});

jest.mock('../../../../config/env.config', () => ({
    envConfig: {
        jwtExpiresIn: '7d',
        otpExpiryMinutes: 10,
    },
}));

describe('AuthService', () => {
    let service: AuthService;
    let usersService: any;
    let walletService: any;
    let mailService: any;
    let jwtService: any;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                AuthService,
                { provide: UsersService, useFactory: mockUsersService },
                { provide: WalletService, useFactory: mockWalletService },
                { provide: MailService, useFactory: mockMailService },
                { provide: JwtService, useFactory: mockJwtService },
            ],
        }).compile();

        service = module.get<AuthService>(AuthService);
        usersService = module.get<UsersService>(UsersService);
        walletService = module.get<WalletService>(WalletService);
        mailService = module.get<MailService>(MailService);
        jwtService = module.get<JwtService>(JwtService);
    });

    afterEach(() => jest.clearAllMocks());

    describe('register', () => {
        const registerDto = {
            email: 'test@example.com',
            firstName: 'John',
            lastName: 'Doe',
            password: 'Password123!',
        };

        it('should register a new user, send OTP, and initialize wallet', async () => {
            const newUser = { ...mockUser, isEmailVerified: false, status: UserStatus.PENDING };
            usersService.create.mockResolvedValue(newUser);
            usersService.createOtp.mockResolvedValue('123456');
            mailService.sendOtpEmail.mockResolvedValue(undefined);
            walletService.initializeUserWallet.mockResolvedValue(undefined);

            const result = await service.register(registerDto);

            expect(usersService.create).toHaveBeenCalledWith(registerDto);
            expect(usersService.createOtp).toHaveBeenCalledWith(
                newUser.id,
                OtpPurpose.EMAIL_VERIFICATION,
            );
            expect(mailService.sendOtpEmail).toHaveBeenCalledWith(
                newUser.email,
                newUser.firstName,
                '123456',
                'verification',
            );
            expect(walletService.initializeUserWallet).toHaveBeenCalledWith(newUser.id);
            expect(result.message).toContain('verification OTP');
            expect(result.user.email).toBe(newUser.email);
            expect((result.user as any).password).toBeUndefined();
        });

        it('should succeed even if mail sending fails (non-blocking)', async () => {
            const newUser = { ...mockUser, isEmailVerified: false };
            usersService.create.mockResolvedValue(newUser);
            usersService.createOtp.mockResolvedValue('654321');
            mailService.sendOtpEmail.mockRejectedValue(new Error('SMTP error'));
            walletService.initializeUserWallet.mockResolvedValue(undefined);

            // Should NOT throw despite mail failure
            await expect(service.register(registerDto)).resolves.toBeDefined();
        });
    });

    describe('login', () => {
        const loginDto = { email: 'test@example.com', password: 'Password123!' };

        it('should login a verified active user and return tokens', async () => {
            usersService.findByEmail.mockResolvedValue(mockUser);
            usersService.validatePassword.mockResolvedValue(true);
            usersService.updateLastLogin.mockResolvedValue(undefined);

            const result = await service.login(loginDto);

            expect(result.tokens?.accessToken).toBe('mock-jwt-token');
            expect(result.user.email).toBe(mockUser.email);
        });

        it('should throw UnauthorizedException for wrong password', async () => {
            usersService.findByEmail.mockResolvedValue(mockUser);
            usersService.validatePassword.mockResolvedValue(false);

            await expect(service.login(loginDto)).rejects.toThrow(UnauthorizedException);
        });

        it('should throw UnauthorizedException for non-existent user', async () => {
            usersService.findByEmail.mockResolvedValue(null);

            await expect(service.login(loginDto)).rejects.toThrow(UnauthorizedException);
        });

        it('should throw ForbiddenException for unverified email', async () => {
            usersService.findByEmail.mockResolvedValue({
                ...mockUser,
                isEmailVerified: false,
            });
            usersService.validatePassword.mockResolvedValue(true);

            await expect(service.login(loginDto)).rejects.toThrow(ForbiddenException);
        });

        it('should throw ForbiddenException for suspended account', async () => {
            usersService.findByEmail.mockResolvedValue({
                ...mockUser,
                status: UserStatus.SUSPENDED,
            });
            usersService.validatePassword.mockResolvedValue(true);

            await expect(service.login(loginDto)).rejects.toThrow(ForbiddenException);
        });
    });

    describe('verifyEmail', () => {
        it('should verify email, mark user verified, and return token', async () => {
            const unverifiedUser = { ...mockUser, isEmailVerified: false };
            usersService.verifyOtpByEmail.mockResolvedValue(unverifiedUser);
            usersService.markEmailVerified.mockResolvedValue(undefined);
            usersService.findByIdOrFail.mockResolvedValue({ ...mockUser });
            mailService.sendWelcomeEmail.mockResolvedValue(undefined);

            const result = await service.verifyEmail({
                email: 'test@example.com',
                otp: '123456',
            });

            expect(usersService.markEmailVerified).toHaveBeenCalledWith(unverifiedUser.id);
            expect(result.tokens?.accessToken).toBe('mock-jwt-token');
        });
    });

    describe('resendOtp', () => {
        it('should return generic message regardless of whether user exists (security)', async () => {
            usersService.findByEmail.mockResolvedValue(null);

            const result = await service.resendOtp({ email: 'nonexistent@test.com' });

            expect(result.message).toContain('If that email exists');
            expect(usersService.createOtp).not.toHaveBeenCalled();
        });
    });
});
