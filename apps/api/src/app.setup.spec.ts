import { describe, expect, it } from 'vitest';
import { resolveAllowedCorsOrigins } from './app.setup';

describe('resolveAllowedCorsOrigins (F-I1)', () => {
  it('production without WEB_ORIGIN defaults to no CORS (no localhost fallback)', () => {
    expect(
      resolveAllowedCorsOrigins({ NODE_ENV: 'production', APP_URL: 'http://localhost:3000' }),
    ).toEqual([]);
    expect(resolveAllowedCorsOrigins({ NODE_ENV: 'production' })).toEqual([]);
    expect(resolveAllowedCorsOrigins({ NODE_ENV: 'production', WEB_ORIGIN: '' })).toEqual([]);
  });

  it('production with explicit WEB_ORIGIN allows exactly that origin', () => {
    expect(
      resolveAllowedCorsOrigins({ NODE_ENV: 'production', WEB_ORIGIN: 'https://app.example.com' }),
    ).toEqual(['https://app.example.com']);
    expect(
      resolveAllowedCorsOrigins({
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://a.example.com, https://b.example.com',
        APP_URL: 'http://localhost:3000',
      }),
    ).toEqual(['https://a.example.com', 'https://b.example.com']);
  });

  it('non-production keeps the APP_URL local-checkout fallback', () => {
    expect(
      resolveAllowedCorsOrigins({ NODE_ENV: 'development', APP_URL: 'http://localhost:3000' }),
    ).toEqual(['http://localhost:3000']);
    expect(resolveAllowedCorsOrigins({ NODE_ENV: 'test' })).toEqual([]);
    // Explicit WEB_ORIGIN still wins outside production.
    expect(
      resolveAllowedCorsOrigins({
        NODE_ENV: 'development',
        WEB_ORIGIN: 'http://localhost:5173',
        APP_URL: 'http://localhost:3000',
      }),
    ).toEqual(['http://localhost:5173']);
  });
});
