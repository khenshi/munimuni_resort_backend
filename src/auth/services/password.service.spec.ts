import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes and verifies a password with Argon2id', async () => {
    const password = 'a-secure-test-password';
    const passwordHash = await service.hash(password);

    expect(passwordHash).not.toBe(password);
    await expect(service.verify(passwordHash, password)).resolves.toBe(true);
    await expect(
      service.verify(passwordHash, 'incorrect-password'),
    ).resolves.toBe(false);
  });
});
