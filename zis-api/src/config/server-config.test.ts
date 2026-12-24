import assert from 'node:assert/strict';
import test from 'node:test';
import { getPoolPolicy, readServerConfig, validateServerConfig } from './server-config.js';

test('inventory is suspended by default and requires an explicit valid opt-in', () => {
  assert.equal(readServerConfig({}).inventoryEnabled, false);
  assert.equal(readServerConfig({ INVENTORY_ENABLED: 'false' }).inventoryEnabled, false);
  assert.equal(readServerConfig({ INVENTORY_ENABLED: 'true' }).inventoryEnabled, true);
  assert.ok(validateServerConfig(readServerConfig({ INVENTORY_ENABLED: 'yes' }), { INVENTORY_ENABLED: 'yes' }).includes('INVENTORY_ENABLED must be true or false'));
  assert.ok(validateServerConfig(readServerConfig({ INVENTORY_ENABLED: 'true' }), {}).some(error => error.includes('INVENTORY_BASELINE_AT')));
  assert.ok(!validateServerConfig(readServerConfig({ INVENTORY_ENABLED: 'true', INVENTORY_BASELINE_AT: '2026-12-20T12:00:00Z' }), {}).some(error => error.includes('INVENTORY_BASELINE_AT')));
});

test('Development uses only DATABASE_URL_TRN', () => {
  const config = readServerConfig({
    DATABASE_TARGET: 'development', APP_ENV: 'development',
    DATABASE_URL: 'production-url',
    DATABASE_URL_TRN: 'development-url',
  });

  assert.equal(config.databaseUrl, 'development-url');
  assert.equal(config.databaseSource, 'DATABASE_URL_TRN');
  assert.deepEqual(config.allowedOrigins, ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174']);
});

test('Production uses only DATABASE_URL', () => {
  const config = readServerConfig({
    DATABASE_TARGET: 'production', APP_ENV: 'production',
    DATABASE_URL: 'production-url',
    DATABASE_URL_TRN: 'development-url',
  });

  assert.equal(config.databaseUrl, 'production-url');
  assert.equal(config.databaseSource, 'DATABASE_URL');
});

test('Development does not fall back to DATABASE_URL', () => {
  const config = readServerConfig({
    DATABASE_TARGET: 'development',
    DATABASE_URL: 'production-url',
  });

  assert.equal(config.databaseUrl, undefined);
  assert.equal(config.databaseSource, undefined);
});

test('Development keeps storefront origins when custom origins are configured', () => {
  const config = readServerConfig({
    DATABASE_TARGET: 'development', APP_ENV: 'development',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173,http://dev.example.test,http://localhost:5173',
  });

  assert.deepEqual(config.allowedOrigins, [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    'http://dev.example.test',
  ]);
});

test('Production uses only explicitly configured origins', () => {
  const config = readServerConfig({
    DATABASE_TARGET: 'development', APP_ENV: 'production',
    CORS_ALLOWED_ORIGINS: 'https://shop.example.test',
  });

  assert.deepEqual(config.allowedOrigins, ['https://shop.example.test']);
});

test('Development app can explicitly use the production database independently', () => {
  const config = readServerConfig({
    DATABASE_TARGET: 'production', APP_ENV: 'development', DATABASE_URL: 'production-url',
    CORS_ALLOWED_ORIGINS: 'https://shop.example.test',
  });

  assert.equal(config.databaseSource, 'DATABASE_URL');
  assert.deepEqual(config.allowedOrigins, [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    'https://shop.example.test',
  ]);
});

test('production database and app config validation are independent', () => {
  const config = readServerConfig({ DATABASE_TARGET: 'production', APP_ENV: 'production', CORS_ALLOWED_ORIGINS: '*' });
  assert.deepEqual(validateServerConfig(config, { DATABASE_TARGET: 'production', APP_ENV: 'production' }), [
    'DATABASE_URL is required when DATABASE_TARGET=production',
    'SUPABASE_URL is required when DATABASE_TARGET=production',
    'SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY is required when DATABASE_TARGET=production',
    'CORS_ALLOWED_ORIGINS cannot use * when APP_ENV=production',
  ]);
});

test('order confirmation requires both explicit TTL and a separate secret', () => {
  for (const ttl of [undefined, '', '0', '-1', '1.5', '3600x', '2147483648']) {
    const config = readServerConfig({ ORDER_CONFIRMATION_TOKEN_TTL_SECONDS: ttl, ORDER_CONFIRMATION_TOKEN_SECRET: 'x'.repeat(32) });
    assert.equal(config.orderConfirmationTokenTtlSeconds, undefined);
    assert.equal(config.orderConfirmationTokenSecret, undefined);
  }
  assert.equal(readServerConfig({ ORDER_CONFIRMATION_TOKEN_TTL_SECONDS: '3600', ORDER_CONFIRMATION_TOKEN_SECRET: 'short' }).orderConfirmationTokenTtlSeconds, undefined);
  const config = readServerConfig({ ORDER_CONFIRMATION_TOKEN_TTL_SECONDS: '3600', ORDER_CONFIRMATION_TOKEN_SECRET: 'x'.repeat(32) });
  assert.equal(config.orderConfirmationTokenTtlSeconds, 3600);
  assert.equal(config.orderConfirmationTokenSecret, 'x'.repeat(32));
});

test('pool uses approved 60s default for configured app and database targets; diagnostic labels never expose credentials', () => {
  for (const APP_ENV of ['development', 'production'] as const) {
    for (const DATABASE_TARGET of ['development', 'production'] as const) {
      const config = readServerConfig({ APP_ENV, DATABASE_TARGET, DATABASE_URL: 'secret-production-fixture',
        DATABASE_URL_TRN: 'secret-development-fixture' });
      const policy = getPoolPolicy(config);
      assert.deepEqual(policy, { applicationMode: APP_ENV, databaseTarget: DATABASE_TARGET,
        idleTimeoutSource: 'default', idleTimeoutMillis: 60_000 });
      assert.ok(!JSON.stringify(policy).includes('secret'));
    }
  }
  assert.deepEqual(getPoolPolicy(readServerConfig({})), { applicationMode: 'unknown',
    databaseTarget: 'unknown', idleTimeoutSource: 'fallback', idleTimeoutMillis: 10_000 });
});

test('auth sharing is explicit opt-in and invalid settings fail validation', () => {
  assert.equal(readServerConfig({}).authSharePendingReads, false);
  assert.equal(readServerConfig({ AUTH_SHARE_PENDING_READS: 'true' }).authSharePendingReads, true);
  assert.equal(readServerConfig({ AUTH_SHARE_PENDING_READS: 'false' }).authSharePendingReads, false);
  const env = { AUTH_SHARE_PENDING_READS: 'invalid' };
  assert.ok(validateServerConfig(readServerConfig(env), env).includes('AUTH_SHARE_PENDING_READS must be true or false'));
});

test('pool idle timeout can be explicitly extended or reverted independently of app and database mode', () => {
  for (const APP_ENV of ['development', 'production'] as const) {
    for (const DATABASE_TARGET of ['development', 'production'] as const) {
      for (const value of ['10000', '60000']) {
        const env = { APP_ENV, DATABASE_TARGET, DB_POOL_IDLE_TIMEOUT_MS: value,
          DATABASE_URL: 'production-fixture', DATABASE_URL_TRN: 'development-fixture' };
        const config = readServerConfig(env);
        assert.equal(getPoolPolicy(config).idleTimeoutMillis, Number(value));
        assert.equal(getPoolPolicy(config).idleTimeoutSource, 'override');
        assert.ok(!validateServerConfig(config, env).some(error => error.includes('DB_POOL_IDLE_TIMEOUT_MS')));
      }
    }
  }
  for (const value of ['', '0', '60001', '-1', '60s', '60000x']) {
    const env = { DB_POOL_IDLE_TIMEOUT_MS: value };
    const config = readServerConfig(env);
    assert.ok(validateServerConfig(config, env).includes('DB_POOL_IDLE_TIMEOUT_MS must be 10000 or 60000'));
    assert.equal(getPoolPolicy(config).idleTimeoutMillis, 10_000);
  }
});

test('role-only sharing defaults on for configured app modes, supports rollback and rejects invalid values', () => {
  assert.equal(readServerConfig({}).authSharePendingRoles, false);
  assert.equal(readServerConfig({ APP_ENV: 'production' }).authSharePendingRoles, true);
  assert.equal(readServerConfig({ APP_ENV: 'production', AUTH_SHARE_PENDING_ROLES: 'false' }).authSharePendingRoles, false);
  assert.equal(readServerConfig({ APP_ENV: 'development' }).authSharePendingRoles, true);
  assert.equal(readServerConfig({ APP_ENV: 'development', AUTH_SHARE_PENDING_ROLES: 'false' }).authSharePendingRoles, false);
  assert.equal(readServerConfig({ APP_ENV: 'development', AUTH_SHARE_PENDING_READS: 'true' }).authSharePendingRoles, false);
  const env = { AUTH_SHARE_PENDING_ROLES: 'true', AUTH_SHARE_PENDING_READS: 'false' };
  const config = readServerConfig(env);
  assert.equal(config.authSharePendingRoles, true);
  assert.equal(config.authSharePendingReads, false);
  const invalid = { AUTH_SHARE_PENDING_ROLES: '1' };
  assert.ok(validateServerConfig(readServerConfig(invalid), invalid).includes('AUTH_SHARE_PENDING_ROLES must be true or false'));
});
