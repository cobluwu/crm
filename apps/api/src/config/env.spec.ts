import { validateEnv, resetEnvCache } from './env';

describe('Environment Configuration Validation (getEnv / validateEnv)', () => {
  beforeEach(() => {
    resetEnvCache();
  });

  it('throws a detailed Error when required variables are missing', () => {
    const emptyEnv = {};

    expect(() => validateEnv(emptyEnv)).toThrowError(
      /\[CONFIG ERROR\] Invalid environment configuration:/,
    );

    try {
      validateEnv(emptyEnv);
    } catch (err) {
      const message = (err as Error).message;
      expect(message).toContain('DATABASE_URL: Required');
      expect(message).toContain('REDIS_URL: Required');
      expect(message).toContain('Please verify your .env file');
    }
  });

  it('throws when WEB_URL is not a valid URL', () => {
    const invalidEnv = {
      DATABASE_URL: 'postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev',
      REDIS_URL: 'redis://localhost:6379',
      WEB_URL: 'not-a-valid-url',
    };

    expect(() => validateEnv(invalidEnv)).toThrowError(
      /WEB_URL: Invalid url/,
    );
  });

  it('throws when NODE_ENV is invalid', () => {
    const invalidEnv = {
      DATABASE_URL: 'postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev',
      REDIS_URL: 'redis://localhost:6379',
      NODE_ENV: 'staging-invalid',
    };

    expect(() => validateEnv(invalidEnv)).toThrowError(
      /NODE_ENV:/,
    );
  });

  it('succeeds and applies defaults when all required variables are valid', () => {
    const validEnv = {
      DATABASE_URL: 'postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev',
      REDIS_URL: 'redis://localhost:6379',
    };

    const parsed = validateEnv(validEnv);
    expect(parsed.DATABASE_URL).toBe('postgresql://crm_app:crm_app_secret@localhost:5433/crm_dev');
    expect(parsed.REDIS_URL).toBe('redis://localhost:6379');
    expect(parsed.PORT).toBe(3001);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.WEB_URL).toBe('http://localhost:5173');
    expect(parsed.CORS_ORIGIN).toBe('http://localhost:5173');
  });
});
