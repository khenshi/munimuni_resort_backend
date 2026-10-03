import { Prisma } from '../../generated/prisma/client';

export async function lockAccount(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await transaction.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
}

export async function invalidatePasswordRecovery(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await transaction.passwordRecovery.updateMany({
    where: { userId },
    data: {
      otpHash: null,
      otpExpiresAt: null,
      deliveredAt: null,
      resetTokenHash: null,
      resetExpiresAt: null,
    },
  });
}

export async function replaceAccountPassword(
  transaction: Prisma.TransactionClient,
  userId: string,
  passwordHash: string,
  mustChangePassword: boolean,
  revokedAt: Date = new Date(),
): Promise<void> {
  await transaction.user.update({
    where: { id: userId },
    data: { passwordHash, mustChangePassword },
  });
  await invalidatePasswordRecovery(transaction, userId);
  await transaction.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt },
  });
}
