import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { envConfig } from '../../config/env.config';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: envConfig.mailHost,
      port: envConfig.mailPort,
      secure: envConfig.mailSecure,
      auth: {
        user: envConfig.mailUser,
        pass: envConfig.mailPassword,
      },
    });
  }

  async sendOtpEmail(
    email: string,
    name: string,
    otp: string,
    purpose: 'verification' | 'password_reset' = 'verification',
  ): Promise<void> {
    const subject =
      purpose === 'verification'
        ? 'Verify Your Email - FX Trading App'
        : 'Reset Your Password - FX Trading App';

    const heading =
      purpose === 'verification' ? 'Email Verification' : 'Password Reset';

    const message =
      purpose === 'verification'
        ? 'Please use the OTP below to verify your email address. This code expires in 10 minutes.'
        : 'Please use the OTP below to reset your password. This code expires in 10 minutes.';

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <title>${subject}</title>
          <style>
            body { font-family: Arial, sans-serif; background: #f4f4f4; margin: 0; padding: 0; }
            .container { max-width: 600px; margin: 40px auto; background: #fff; border-radius: 8px; padding: 40px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
            .header { text-align: center; border-bottom: 2px solid #3b82f6; padding-bottom: 20px; margin-bottom: 30px; }
            .header h1 { color: #1e40af; font-size: 28px; margin: 0; }
            .otp-box { background: #eff6ff; border: 2px dashed #3b82f6; border-radius: 8px; padding: 20px; text-align: center; margin: 30px 0; }
            .otp-code { font-size: 42px; font-weight: bold; color: #1e40af; letter-spacing: 8px; }
            .footer { text-align: center; color: #6b7280; font-size: 12px; margin-top: 30px; border-top: 1px solid #e5e7eb; padding-top: 20px; }
            p { color: #374151; line-height: 1.6; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>FX Trading App</h1>
            </div>
            <h2 style="color: #1f2937;">${heading}</h2>
            <p>Hi ${name},</p>
            <p>${message}</p>
            <div class="otp-box">
              <div class="otp-code">${otp}</div>
            </div>
            <p><strong>This code will expire in 10 minutes.</strong></p>
            <p>If you did not request this, please ignore this email or contact support immediately.</p>
            <div class="footer">
              <p>© ${new Date().getFullYear()} FX Trading App. All rights reserved.</p>
              <p>This is an automated message, please do not reply.</p>
            </div>
          </div>
        </body>
      </html>
    `;

    try {
      await this.transporter.sendMail({
        from: envConfig.mailFrom,
        to: email,
        subject,
        html,
      });
      this.logger.log(`OTP email sent to ${email}`);
    } catch (error) {
      this.logger.error(`Failed to send email to ${email}: ${error.message}`);
      // In production, you might want to throw or use a queue for retries
      throw error;
    }
  }

  async sendWelcomeEmail(email: string, name: string): Promise<void> {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: Arial, sans-serif; background: #f4f4f4; }
            .container { max-width: 600px; margin: 40px auto; background: #fff; border-radius: 8px; padding: 40px; }
            h1 { color: #1e40af; }
            p { color: #374151; line-height: 1.6; }
          </style>
        </head>
        <body>
          <div class="container">
            <h1>Welcome to FX Trading App! 🎉</h1>
            <p>Hi ${name},</p>
            <p>Your account has been successfully verified. You can now start trading currencies!</p>
            <p>Here's what you can do:</p>
            <ul>
              <li>Fund your wallet with NGN or other currencies</li>
              <li>Convert between 12+ supported currencies</li>
              <li>Trade at real-time FX rates</li>
              <li>Track all your transactions</li>
            </ul>
            <p>Happy trading!</p>
            <p>The FX Trading App Team</p>
          </div>
        </body>
      </html>
    `;

    try {
      await this.transporter.sendMail({
        from: envConfig.mailFrom,
        to: email,
        subject: 'Welcome to FX Trading App!',
        html,
      });
    } catch (error) {
      this.logger.error(`Failed to send welcome email: ${error.message}`);
    }
  }
}
