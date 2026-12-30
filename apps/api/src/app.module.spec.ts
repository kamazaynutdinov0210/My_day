import { describe, expect, it } from 'vitest';
import { envValidationSchema } from './env.validation';

const baseEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/myday',
  CSRF_SECRET: 'csrf-secret-material-at-least-32-chars',
};

function validate(extra: Record<string, unknown>) {
  return envValidationSchema.validate({ ...baseEnv, ...extra }, { abortEarly: false });
}

describe('env validation schema', () => {
  it('F-T2: rejects a TWO_FACTOR_ENCRYPTION_KEY shorter than 32 characters', () => {
    const { error } = validate({ TWO_FACTOR_ENCRYPTION_KEY: 'short' });
    expect(error).toBeDefined();
    expect(error?.details.some((d) => d.path.includes('TWO_FACTOR_ENCRYPTION_KEY'))).toBe(true);
  });

  it('F-T2: accepts a long key, an empty value, and an unset key', () => {
    expect(validate({ TWO_FACTOR_ENCRYPTION_KEY: 'x'.repeat(32) }).error).toBeUndefined();
    expect(validate({ TWO_FACTOR_ENCRYPTION_KEY: 'k'.repeat(64) }).error).toBeUndefined();
    expect(validate({ TWO_FACTOR_ENCRYPTION_KEY: '' }).error).toBeUndefined();
    expect(validate({}).error).toBeUndefined();
  });
});
