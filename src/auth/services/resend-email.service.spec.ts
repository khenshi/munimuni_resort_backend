import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { Environment } from '../../config/environment.schema';
import { ResendEmailService } from './resend-email.service';

describe('ResendEmailService', () => {
  const config = {
    getOrThrow: (key: string) =>
      key === 'RESEND_API_KEY'
        ? 'private-api-key'
        : key === 'EMAIL_PROVIDER'
          ? 'resend'
          : 'security@example.com',
  };
  const logger = { warn: jest.fn() };
  const service = new ResendEmailService(
    config as unknown as ConfigService<Environment, true>,
    logger as unknown as PinoLogger,
  );
  let fetchMock: jest.SpiedFunction<typeof fetch>;
  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => fetchMock.mockRestore());

  it('sends through Resend with an idempotency key and a bounded timeout', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    expect(
      await service.sendPasswordOtp(
        'recipient@example.com',
        '001234',
        'challenge-id',
      ),
    ).toBe(true);
    const options = fetchMock.mock.calls[0][1]!;
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.resend.com/emails');
    expect(options.headers).toEqual(
      expect.objectContaining({
        Authorization: 'Bearer private-api-key',
        'Idempotency-Key': 'password-recovery/challenge-id',
      }),
    );
    const body = JSON.parse(options.body as string) as {
      to: string[];
      text: string;
      from: string;
    };
    expect(body.to).toEqual(['recipient@example.com']);
    expect(body.text).toContain('001234');
    expect(body.from).toBe('security@example.com');
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it.each(['rejected', 'timeout', 'network'])(
    'returns failure and logs no secrets on %s delivery',
    async (kind) => {
      if (kind === 'rejected')
        fetchMock.mockResolvedValue(
          new Response('private provider details', { status: 429 }),
        );
      else
        fetchMock.mockRejectedValue(
          new Error('private-api-key recipient@example.com 001234'),
        );
      expect(
        await service.sendPasswordOtp(
          'recipient@example.com',
          '001234',
          'challenge-id',
        ),
      ).toBe(false);
      const log = JSON.stringify(logger.warn.mock.calls);
      for (const secret of [
        'private-api-key',
        'recipient@example.com',
        '001234',
        'private provider details',
      ])
        expect(log).not.toContain(secret);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    },
  );

  it('does not call Resend when email delivery is disabled', async () => {
    const disabledConfig = {
      getOrThrow: (key: string) =>
        key === 'EMAIL_PROVIDER' ? 'disabled' : 'private-api-key',
    };
    const disabled = new ResendEmailService(
      disabledConfig as unknown as ConfigService<Environment, true>,
      logger as unknown as PinoLogger,
    );

    await expect(
      disabled.sendPasswordOtp('staff@example.com', '123456', 'challenge-id'),
    ).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
