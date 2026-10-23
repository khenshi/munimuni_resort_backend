import { emailProviderSchema } from './email-provider.schema';

describe('emailProviderSchema', () => {
  it('preserves the online provider when omitted', () => {
    expect(emailProviderSchema.parse(undefined)).toBe('resend');
  });

  it.each(['resend', 'disabled'])('accepts %s', (provider) => {
    expect(emailProviderSchema.parse(provider)).toBe(provider);
  });

  it.each(['', 'smtp', 'RESEND', null, false])('rejects %j', (provider) => {
    expect(emailProviderSchema.safeParse(provider).success).toBe(false);
  });
});
