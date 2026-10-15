import { PaymentMethod, Prisma } from '../src/generated/prisma/client';

export type DemoPaymentAccount = {
  id: string;
  institution: string;
  method: PaymentMethod;
  accountName: string;
  accountNumber: string;
};

export async function seedDemoPaymentAccounts(
  transaction: Prisma.TransactionClient,
): Promise<{
  bank: DemoPaymentAccount;
  wallet: DemoPaymentAccount;
  inactive: DemoPaymentAccount;
}> {
  const [bank, wallet, inactive] = await Promise.all(
    [
      {
        institution: 'Demo Bank',
        method: PaymentMethod.BANK_TRANSFER,
        accountName: 'MuniMuni Resort Demo',
        accountNumber: 'DEMO-BANK-0001',
        instructions: 'Development-only bank account.',
        position: 0,
        isActive: true,
      },
      {
        institution: 'Demo GCash',
        method: PaymentMethod.E_WALLET,
        accountName: 'MuniMuni Resort Demo',
        accountNumber: 'DEMO-GCASH-0001',
        instructions: 'Development-only wallet account.',
        position: 1,
        isActive: true,
      },
      {
        institution: 'Inactive Demo Wallet',
        method: PaymentMethod.E_WALLET,
        accountName: 'MuniMuni Resort Historical Demo',
        accountNumber: 'DEMO-INACTIVE-0001',
        instructions: 'Development-only inactive account.',
        position: 2,
        isActive: false,
      },
    ].map((data) => transaction.resortPaymentAccount.create({ data })),
  );

  await transaction.resortPaymentAccountQr.create({
    data: {
      accountId: wallet.id,
      providerAssetId: 'demo-qr-gcash',
      publicId: 'munimuni/demo/qr-gcash',
      secureUrl: 'https://example.invalid/munimuni/demo/qr-gcash.png',
      format: 'png',
      mimeType: 'image/png',
      width: 512,
      height: 512,
      sizeBytes: 1024,
    },
  });

  return { bank, wallet, inactive };
}

export function paymentAccountSnapshot(
  account: DemoPaymentAccount,
): Prisma.InputJsonObject {
  return {
    institution: account.institution,
    method: account.method,
    accountName: account.accountName,
    accountNumber: account.accountNumber,
  };
}
