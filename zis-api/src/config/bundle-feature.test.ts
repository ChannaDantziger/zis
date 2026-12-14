import assert from 'node:assert/strict';
import test from 'node:test';
import { bundleOrderingEnabled } from './bundle-feature.js';
import { readServerConfig } from './server-config.js';

test('bundle ordering follows configured commerce availability in development and production', () => {
  const config = readServerConfig({ APP_ENV:'development', DATABASE_TARGET:'development', DATABASE_URL_TRN:'fixture' });
  assert.equal(bundleOrderingEnabled(config),true);
  assert.equal(bundleOrderingEnabled({ ...config, applicationMode:'production' }),true);
  assert.equal(bundleOrderingEnabled({ ...config, databaseSource:'DATABASE_URL' }),true);
  assert.equal(bundleOrderingEnabled({ ...config, databaseSource:undefined }),false);
});
