import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  MIGRATION_DATABASE_URL: z.string().min(1).default('postgresql://crm_owner:crm_owner_secret@localhost:5433/crm_dev'),
  POSTGRES_ADMIN_URL: z.string().min(1).default('postgresql://postgres:postgres@localhost:5433/crm_dev'),
  CRM_OWNER_PASSWORD: z.string().min(1).default('crm_owner_secret'),
  CRM_APP_PASSWORD: z.string().min(1).default('crm_app_secret'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  WEB_URL: z.string().url().default('http://localhost:5173'),
});

export type Env = z.infer<typeof envSchema>;

let _env: Env | undefined;

export function getEnv(): Env {
  if (_env) return _env;

  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const errorLines = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');

    console.error(
      `\n======================================================\n` +
        ` [CONFIG ERROR] Invalid environment configuration:\n` +
        `${errorLines}\n\n` +
        ` Please verify your .env file or refer to .env.example\n` +
        `======================================================\n`,
    );
    process.exit(1);
  }

  _env = result.data;
  return _env;
}
