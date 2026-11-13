import { guestPhoneInputSchema } from './guest-normalization';

describe('guestPhoneInputSchema', () => {
  it('normalizes ordinary phone display separators', () => {
    expect(guestPhoneInputSchema.parse('+63 (917) 123-4567')).toBe(
      '+639171234567',
    );
  });

  it('preserves a local number without adding a country prefix', () => {
    expect(guestPhoneInputSchema.parse('0917 123 4567')).toBe('09171234567');
  });

  it.each(['+63 2 8123 4567', '02 8123 4567'])(
    'accepts Philippine landlines %s',
    (phone) => {
      expect(() => guestPhoneInputSchema.parse(phone)).not.toThrow();
    },
  );

  it.each([
    '123',
    '+14155552671',
    '0917123456',
    '+63-ABC-1234',
    '++639171234567',
    '639171234567#',
  ])('rejects invalid phone input %s', (phone) => {
    expect(() => guestPhoneInputSchema.parse(phone)).toThrow();
  });
});
