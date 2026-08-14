import { z } from 'zod';

const postgresUrl = z.url().refine(
  (value) => {
    const protocol = new URL(value).protocol;
    return protocol === 'postgres:' || protocol === 'postgresql:';
  },
  { message: 'Must be a PostgreSQL connection URL' },
);

export const bootstrapEnvironmentSchema = z.object({
  DIRECT_URL: postgresUrl,
  BOOTSTRAP_ADMIN_EMAIL: z.email().transform((email) => email.toLowerCase()),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12).max(128),
  BOOTSTRAP_ADMIN_FIRST_NAME: z.string().trim().min(1).max(100),
  BOOTSTRAP_ADMIN_LAST_NAME: z.string().trim().min(1).max(100),
});

export type BootstrapEnvironment = z.infer<typeof bootstrapEnvironmentSchema>;

export function validateBootstrapEnvironment(
  environment: Record<string, unknown>,
): BootstrapEnvironment {
  const result = bootstrapEnvironmentSchema.safeParse(environment);

  if (!result.success) {
    throw new Error(
      `Invalid bootstrap configuration: ${z.prettifyError(result.error)}`,
    );
  }

  return result.data;
}
