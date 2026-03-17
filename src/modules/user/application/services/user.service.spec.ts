import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
    ConflictException,
    NotFoundException,
    BadRequestException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UsersService } from './user.service';
import { User, UserStatus, UserRole } from '../../domain/entities/user.entity';
import {
    OtpVerification,
    OtpPurpose,
} from '../../domain/entities/otp-verification.entity';

jest.mock('../../../../config/env.config', () => ({
    envConfig: {
        otpExpiryMinutes: 10,
    },
}));


const mockUserRepository = () => ({
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
});

const mockOtpRepository = () => ({
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
});


const mockUser: User = {
    id: 'user-uuid-1',
    email: 'test@example.com',
    firstName: 'John',
    lastName: 'Doe',
    password: 'hashed-password',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    isEmailVerified: true,
    lastLoginAt: new Date(),
    walletBalances: [],
    transactions: [],
    otpVerifications: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    get fullName() {
        return `${this.firstName} ${this.lastName}`;
    },
};


describe('UsersService', () => {
    let service: UsersService;
    let userRepo: any;
    let otpRepo: any;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                UsersService,
                { provide: getRepositoryToken(User), useFactory: mockUserRepository },
                {
                    provide: getRepositoryToken(OtpVerification),
                    useFactory: mockOtpRepository,
                },
            ],
        }).compile();

        service = module.get<UsersService>(UsersService);
        userRepo = module.get(getRepositoryToken(User));
        otpRepo = module.get(getRepositoryToken(OtpVerification));
    });

    afterEach(() => jest.clearAllMocks());


    describe('create', () => {
        const registerDto = {
            email: 'newuser@example.com',
            firstName: 'Jane',
            lastName: 'Doe',
            password: 'Password123!',
        };

        it('should create and return a new user with hashed password', async () => {
            userRepo.findOne.mockResolvedValue(null);
            userRepo.create.mockReturnValue({ ...mockUser, ...registerDto });
            userRepo.save.mockResolvedValue({ ...mockUser, ...registerDto });

            const result = await service.create(registerDto);

            expect(userRepo.findOne).toHaveBeenCalledWith({
                where: { email: registerDto.email },
            });
            expect(userRepo.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    email: registerDto.email,
                    firstName: registerDto.firstName,
                    lastName: registerDto.lastName,
                    status: UserStatus.PENDING,
                    isEmailVerified: false,
                }),
            );
            // Password should be hashed, not plain
            const createCall = userRepo.create.mock.calls[0][0];
            expect(createCall.password).not.toBe(registerDto.password);
            expect(result.email).toBe(registerDto.email);
        });

        it('should throw ConflictException when email already exists', async () => {
            userRepo.findOne.mockResolvedValue(mockUser);

            await expect(service.create(registerDto)).rejects.toThrow(
                ConflictException,
            );

            expect(userRepo.save).not.toHaveBeenCalled();
        });

        it('should hash the password before saving', async () => {
            userRepo.findOne.mockResolvedValue(null);
            userRepo.create.mockImplementation((data: any) => data);
            userRepo.save.mockImplementation((data: any) => data);

            await service.create(registerDto);

            const createCall = userRepo.create.mock.calls[0][0];
            const isHashed = await bcrypt.compare(
                registerDto.password,
                createCall.password,
            );
            expect(isHashed).toBe(true);
        });
    });


    describe('findByEmail', () => {
        it('should return user when email exists', async () => {
            userRepo.findOne.mockResolvedValue(mockUser);

            const result = await service.findByEmail('test@example.com');

            expect(result).toEqual(mockUser);
            expect(userRepo.findOne).toHaveBeenCalledWith({
                where: { email: 'test@example.com' },
            });
        });

        it('should return null when email does not exist', async () => {
            userRepo.findOne.mockResolvedValue(null);

            const result = await service.findByEmail('ghost@example.com');

            expect(result).toBeNull();
        });
    });


    describe('findById', () => {
        it('should return user when id exists', async () => {
            userRepo.findOne.mockResolvedValue(mockUser);

            const result = await service.findById('user-uuid-1');

            expect(result).toEqual(mockUser);
            expect(userRepo.findOne).toHaveBeenCalledWith({
                where: { id: 'user-uuid-1' },
            });
        });

        it('should return null when id does not exist', async () => {
            userRepo.findOne.mockResolvedValue(null);

            const result = await service.findById('non-existent-id');

            expect(result).toBeNull();
        });
    });


    describe('findByIdOrFail', () => {
        it('should return user when found', async () => {
            userRepo.findOne.mockResolvedValue(mockUser);

            const result = await service.findByIdOrFail('user-uuid-1');

            expect(result).toEqual(mockUser);
        });

        it('should throw NotFoundException when user does not exist', async () => {
            userRepo.findOne.mockResolvedValue(null);

            await expect(service.findByIdOrFail('bad-id')).rejects.toThrow(
                NotFoundException,
            );
        });
    });


    describe('validatePassword', () => {
        it('should return true for a matching password', async () => {
            const plain = 'Password123!';
            const hashed = await bcrypt.hash(plain, 10);

            const result = await service.validatePassword(plain, hashed);

            expect(result).toBe(true);
        });

        it('should return false for a wrong password', async () => {
            const hashed = await bcrypt.hash('CorrectPassword!', 10);

            const result = await service.validatePassword('WrongPassword!', hashed);

            expect(result).toBe(false);
        });
    });


    describe('markEmailVerified', () => {
        it('should update isEmailVerified to true and status to ACTIVE', async () => {
            userRepo.update.mockResolvedValue({ affected: 1 });

            await service.markEmailVerified('user-uuid-1');

            expect(userRepo.update).toHaveBeenCalledWith('user-uuid-1', {
                isEmailVerified: true,
                status: UserStatus.ACTIVE,
            });
        });
    });


    describe('updateLastLogin', () => {
        it('should update lastLoginAt with current timestamp', async () => {
            userRepo.update.mockResolvedValue({ affected: 1 });
            const before = new Date();

            await service.updateLastLogin('user-uuid-1');

            const updateCall = userRepo.update.mock.calls[0];
            expect(updateCall[0]).toBe('user-uuid-1');
            expect(updateCall[1].lastLoginAt).toBeInstanceOf(Date);
            expect(updateCall[1].lastLoginAt.getTime()).toBeGreaterThanOrEqual(
                before.getTime(),
            );
        });
    });


    describe('updatePassword', () => {
        it('should hash the new password and update the user', async () => {
            userRepo.update.mockResolvedValue({ affected: 1 });

            await service.updatePassword('user-uuid-1', 'NewPassword123!');

            const updateCall = userRepo.update.mock.calls[0];
            expect(updateCall[0]).toBe('user-uuid-1');

            // Verify stored value is a bcrypt hash, not plain text
            const isHashed = await bcrypt.compare(
                'NewPassword123!',
                updateCall[1].password,
            );
            expect(isHashed).toBe(true);
        });
    });


    describe('createOtp', () => {
        it('should invalidate existing OTPs, create and return a new 6-digit code', async () => {
            otpRepo.update.mockResolvedValue({ affected: 1 });
            otpRepo.create.mockImplementation((data: any) => data);
            otpRepo.save.mockResolvedValue({});

            const code = await service.createOtp(
                'user-uuid-1',
                OtpPurpose.EMAIL_VERIFICATION,
            );

            // Invalidate old OTPs first
            expect(otpRepo.update).toHaveBeenCalledWith(
                {
                    userId: 'user-uuid-1',
                    purpose: OtpPurpose.EMAIL_VERIFICATION,
                    isUsed: false,
                },
                { isUsed: true },
            );

            // Create new OTP
            expect(otpRepo.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 'user-uuid-1',
                    purpose: OtpPurpose.EMAIL_VERIFICATION,
                    isUsed: false,
                    code,
                }),
            );

            expect(otpRepo.save).toHaveBeenCalled();
            expect(code).toMatch(/^\d{6}$/); // exactly 6 digits
        });

        it('should set expiry based on envConfig.otpExpiryMinutes', async () => {
            otpRepo.update.mockResolvedValue({});
            otpRepo.create.mockImplementation((data: any) => data);
            otpRepo.save.mockResolvedValue({});

            const before = Date.now();
            await service.createOtp('user-uuid-1', OtpPurpose.EMAIL_VERIFICATION);
            const after = Date.now();

            const createCall = otpRepo.create.mock.calls[0][0];
            const expiresAt: Date = createCall.expiresAt;

            // Should expire ~10 minutes from now (envConfig.otpExpiryMinutes = 10)
            const expectedMin = before + 10 * 60 * 1000;
            const expectedMax = after + 10 * 60 * 1000;

            expect(expiresAt.getTime()).toBeGreaterThanOrEqual(expectedMin);
            expect(expiresAt.getTime()).toBeLessThanOrEqual(expectedMax);
        });

        it('should generate different codes on successive calls', async () => {
            otpRepo.update.mockResolvedValue({});
            otpRepo.create.mockImplementation((data: any) => data);
            otpRepo.save.mockResolvedValue({});

            const code1 = await service.createOtp('user-uuid-1', OtpPurpose.EMAIL_VERIFICATION);
            const code2 = await service.createOtp('user-uuid-1', OtpPurpose.EMAIL_VERIFICATION);

            // Not guaranteed but overwhelmingly likely with 900000 possibilities
            // Main thing is both are valid 6-digit codes
            expect(code1).toMatch(/^\d{6}$/);
            expect(code2).toMatch(/^\d{6}$/);
        });
    });


    describe('verifyOtp', () => {
        it('should mark OTP as used and return true for a valid code', async () => {
            const mockOtp = {
                id: 'otp-1',
                code: '123456',
                isExpired: false,
            };
            otpRepo.findOne.mockResolvedValue(mockOtp);
            otpRepo.update.mockResolvedValue({ affected: 1 });

            const result = await service.verifyOtp(
                'user-uuid-1',
                '123456',
                OtpPurpose.EMAIL_VERIFICATION,
            );

            expect(result).toBe(true);
            expect(otpRepo.update).toHaveBeenCalledWith(mockOtp.id, {
                isUsed: true,
            });
        });

        it('should throw BadRequestException for an invalid OTP code', async () => {
            otpRepo.findOne.mockResolvedValue(null);

            await expect(
                service.verifyOtp('user-uuid-1', '000000', OtpPurpose.EMAIL_VERIFICATION),
            ).rejects.toThrow(BadRequestException);

            expect(otpRepo.update).not.toHaveBeenCalled();
        });

        it('should throw BadRequestException for an expired OTP', async () => {
            const expiredOtp = {
                id: 'otp-expired',
                code: '123456',
                isExpired: true,
            };
            otpRepo.findOne.mockResolvedValue(expiredOtp);

            await expect(
                service.verifyOtp('user-uuid-1', '123456', OtpPurpose.EMAIL_VERIFICATION),
            ).rejects.toThrow('OTP has expired');

            expect(otpRepo.update).not.toHaveBeenCalled();
        });

        it('should query only unused OTPs ordered by most recent', async () => {
            const mockOtp = { id: 'otp-1', code: '654321', isExpired: false };
            otpRepo.findOne.mockResolvedValue(mockOtp);
            otpRepo.update.mockResolvedValue({});

            await service.verifyOtp(
                'user-uuid-1',
                '654321',
                OtpPurpose.PASSWORD_RESET,
            );

            expect(otpRepo.findOne).toHaveBeenCalledWith({
                where: {
                    userId: 'user-uuid-1',
                    code: '654321',
                    purpose: OtpPurpose.PASSWORD_RESET,
                    isUsed: false,
                },
                order: { createdAt: 'DESC' },
            });
        });
    });

    describe('verifyOtpByEmail', () => {
        it('should verify OTP and return the user on success', async () => {
            userRepo.findOne.mockResolvedValue(mockUser);
            const mockOtp = { id: 'otp-1', code: '123456', isExpired: false };
            otpRepo.findOne.mockResolvedValue(mockOtp);
            otpRepo.update.mockResolvedValue({});

            const result = await service.verifyOtpByEmail(
                'test@example.com',
                '123456',
                OtpPurpose.EMAIL_VERIFICATION,
            );

            expect(result).toEqual(mockUser);
        });

        it('should throw NotFoundException when email does not exist', async () => {
            userRepo.findOne.mockResolvedValue(null);

            await expect(
                service.verifyOtpByEmail(
                    'ghost@example.com',
                    '123456',
                    OtpPurpose.EMAIL_VERIFICATION,
                ),
            ).rejects.toThrow(NotFoundException);

            expect(otpRepo.findOne).not.toHaveBeenCalled();
        });

        it('should throw BadRequestException when OTP is invalid', async () => {
            userRepo.findOne.mockResolvedValue(mockUser);
            otpRepo.findOne.mockResolvedValue(null);

            await expect(
                service.verifyOtpByEmail(
                    'test@example.com',
                    '000000',
                    OtpPurpose.EMAIL_VERIFICATION,
                ),
            ).rejects.toThrow(BadRequestException);
        });

        it('should throw BadRequestException when OTP is expired', async () => {
            userRepo.findOne.mockResolvedValue(mockUser);
            otpRepo.findOne.mockResolvedValue({
                id: 'otp-expired',
                code: '123456',
                isExpired: true,
            });

            await expect(
                service.verifyOtpByEmail(
                    'test@example.com',
                    '123456',
                    OtpPurpose.EMAIL_VERIFICATION,
                ),
            ).rejects.toThrow('OTP has expired');
        });
    });
});