import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { Environment } from '../../config/environment.schema';

@Injectable()
export class ResendEmailService {
  constructor(
    private readonly config: ConfigService<Environment, true>,
    private readonly logger: PinoLogger,
  ) {}

  async sendPasswordOtp(
    email: string,
    otp: string,
    challengeId: string,
  ): Promise<boolean> {
    if (this.config.getOrThrow('EMAIL_PROVIDER', { infer: true }) !== 'resend')
      return false;
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.getOrThrow('RESEND_API_KEY', { infer: true })}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `password-recovery/${challengeId}`,
        },
        body: JSON.stringify({
          from: this.config.getOrThrow('RESEND_FROM_EMAIL', { infer: true }),
          to: [email],
          subject: 'MuniMuni password recovery code',
          text: `Your MuniMuni password recovery code is ${otp}. It expires in 10 minutes. Do not share this code. If you did not request it, you can ignore this email.`,
        }),
        signal: AbortSignal.timeout(2000),
      });
      await response.body?.cancel();
      if (!response.ok)
        this.logger.warn({
          event: 'password_recovery_delivery_failed',
          category: 'provider_rejected',
        });
      return response.ok;
    } catch {
      this.logger.warn({
        event: 'password_recovery_delivery_failed',
        category: 'transport_failure',
      });
      return false;
    }
  }
}
