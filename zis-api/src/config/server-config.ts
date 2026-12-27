export interface ServerEnvironment {
  INVENTORY_ENABLED?: string;
  AUTH_SHARE_PENDING_READS?: string;
  AUTH_SHARE_PENDING_ROLES?: string;
  DB_POOL_IDLE_TIMEOUT_MS?: string;
  INVENTORY_BASELINE_AT?: string;
  DATABASE_URL?: string;
  DATABASE_URL_TRN?: string;
  NODE_ENV?: string;
  DATABASE_TARGET?: 'development' | 'production';
  APP_ENV?: 'development' | 'production';
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  CORS_ALLOWED_ORIGINS?: string;
  ORDER_CONFIRMATION_TOKEN_TTL_SECONDS?: string;
  ORDER_CONFIRMATION_TOKEN_SECRET?: string;
}

export interface ServerConfig {
  inventoryEnabled?: boolean;
  authSharePendingReads?: boolean;
  authSharePendingRoles?: boolean;
  poolIdleTimeoutMillis?: number;
  inventoryBaselineAt?: string;
  applicationMode?: 'development' | 'production';
  databaseUrl?: string;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  databaseSource?: 'DATABASE_URL' | 'DATABASE_URL_TRN';
  allowedOrigins: string[];
  orderConfirmationTokenTtlSeconds?: number;
  orderConfirmationTokenSecret?: string;
}

const BASELINE_POOL_IDLE_MS = 10_000;
const EXTENDED_POOL_IDLE_MS = 60_000;

const DEVELOPMENT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
] as const;

/**
 * Resolves server configuration without exposing secret values.
 * Database selection and browser-origin policy are independent settings.
 */
export function readServerConfig(environment: ServerEnvironment = process.env): ServerConfig {
  const authSharePendingReads = environment.AUTH_SHARE_PENDING_READS === 'true';
  // Measured role-only optimization; each live request still verifies its own access token.
  const authSharePendingRoles = environment.AUTH_SHARE_PENDING_ROLES === undefined
    ? (environment.APP_ENV === 'development' || environment.APP_ENV === 'production') && !authSharePendingReads
    : environment.AUTH_SHARE_PENDING_ROLES === 'true';
  const poolIdleTimeoutMillis = environment.DB_POOL_IDLE_TIMEOUT_MS === String(EXTENDED_POOL_IDLE_MS) ? EXTENDED_POOL_IDLE_MS
    : environment.DB_POOL_IDLE_TIMEOUT_MS === String(BASELINE_POOL_IDLE_MS) ? BASELINE_POOL_IDLE_MS : undefined;
  const inventoryEnabled = environment.INVENTORY_ENABLED === 'true';
  const inventoryBaselineAt = environment.INVENTORY_BASELINE_AT;
  const orderConfirmation = parseOrderConfirmationConfig(environment);
  const allowedOrigins = parseAllowedOrigins(
    environment.CORS_ALLOWED_ORIGINS,
    environment.APP_ENV,
  );
  if (environment.DATABASE_TARGET === 'production' && environment.DATABASE_URL) {
    return {
      inventoryEnabled,
      authSharePendingReads,
      authSharePendingRoles,
      poolIdleTimeoutMillis,
      inventoryBaselineAt,
      applicationMode: environment.APP_ENV,
      databaseUrl: environment.DATABASE_URL,
      databaseSource: 'DATABASE_URL',
      supabaseUrl: environment.SUPABASE_URL,
      supabaseServiceRoleKey: environment.SUPABASE_SERVICE_ROLE_KEY ?? environment.SUPABASE_SECRET_KEY,
      allowedOrigins,
      ...orderConfirmation,
    };
  }

  if (environment.DATABASE_TARGET === 'development' && environment.DATABASE_URL_TRN) {
    return {
      inventoryEnabled,
      authSharePendingReads,
      authSharePendingRoles,
      poolIdleTimeoutMillis,
      inventoryBaselineAt,
      applicationMode: environment.APP_ENV,
      databaseUrl: environment.DATABASE_URL_TRN,
      databaseSource: 'DATABASE_URL_TRN',
      supabaseUrl: environment.SUPABASE_URL,
      supabaseServiceRoleKey: environment.SUPABASE_SERVICE_ROLE_KEY ?? environment.SUPABASE_SECRET_KEY,
      allowedOrigins,
      ...orderConfirmation,
    };
  }

  return {
    inventoryEnabled,
    authSharePendingReads,
    authSharePendingRoles,
    poolIdleTimeoutMillis,
    inventoryBaselineAt,
    applicationMode: environment.APP_ENV,
    supabaseUrl: environment.SUPABASE_URL,
    supabaseServiceRoleKey: environment.SUPABASE_SERVICE_ROLE_KEY ?? environment.SUPABASE_SECRET_KEY,
    allowedOrigins,
    ...orderConfirmation,
  };
}

export function validateServerConfig(config: ServerConfig, environment: ServerEnvironment = process.env): string[] {
  const errors: string[] = [];
  if (environment.DB_POOL_IDLE_TIMEOUT_MS !== undefined && ![String(BASELINE_POOL_IDLE_MS), String(EXTENDED_POOL_IDLE_MS)].includes(environment.DB_POOL_IDLE_TIMEOUT_MS)) errors.push('DB_POOL_IDLE_TIMEOUT_MS must be 10000 or 60000');
  if (environment.AUTH_SHARE_PENDING_ROLES !== undefined && !['true', 'false'].includes(environment.AUTH_SHARE_PENDING_ROLES)) errors.push('AUTH_SHARE_PENDING_ROLES must be true or false');
  if (environment.AUTH_SHARE_PENDING_READS !== undefined && !['true', 'false'].includes(environment.AUTH_SHARE_PENDING_READS)) errors.push('AUTH_SHARE_PENDING_READS must be true or false');
  if (environment.INVENTORY_ENABLED !== undefined && !['true', 'false'].includes(environment.INVENTORY_ENABLED)) errors.push('INVENTORY_ENABLED must be true or false');
  if (config.inventoryEnabled && (!config.inventoryBaselineAt || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(config.inventoryBaselineAt) || !Number.isFinite(Date.parse(config.inventoryBaselineAt)))) {
    errors.push('INVENTORY_BASELINE_AT must identify the reconciled inventory start time when inventory is enabled');
  }
  if (!['development', 'production'].includes(environment.DATABASE_TARGET ?? '')) errors.push('DATABASE_TARGET must be development or production');
  if (!['development', 'production'].includes(environment.APP_ENV ?? '')) errors.push('APP_ENV must be development or production');
  if (environment.DATABASE_TARGET === 'production' && !config.databaseUrl) {
    errors.push('DATABASE_URL is required when DATABASE_TARGET=production');
  }
  if (environment.DATABASE_TARGET === 'production' && !config.supabaseUrl) {
    errors.push('SUPABASE_URL is required when DATABASE_TARGET=production');
  }
  if (environment.DATABASE_TARGET === 'production' && !config.supabaseServiceRoleKey) {
    errors.push('SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY is required when DATABASE_TARGET=production');
  }
  if (environment.APP_ENV === 'production' && config.allowedOrigins.includes('*')) {
    errors.push('CORS_ALLOWED_ORIGINS cannot use * when APP_ENV=production');
  }
  return errors;
}

function parseAllowedOrigins(value: string | undefined, appEnvironment: string | undefined): string[] {
  const configuredOrigins = (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (appEnvironment === 'production') return configuredOrigins;
  return [...new Set([...DEVELOPMENT_ORIGINS, ...configuredOrigins])];
}

function parseOrderConfirmationConfig(environment: ServerEnvironment) {
  const rawTtl = environment.ORDER_CONFIRMATION_TOKEN_TTL_SECONDS;
  const secret = environment.ORDER_CONFIRMATION_TOKEN_SECRET;
  const ttl = rawTtl && /^\d+$/.test(rawTtl) ? Number(rawTtl) : NaN;
  if (!Number.isSafeInteger(ttl) || ttl < 1 || ttl > 2_147_483_647 || !secret || secret.length < 32) return {};
  return { orderConfirmationTokenTtlSeconds: ttl, orderConfirmationTokenSecret: secret };
}

/** Only allowlisted, non-secret labels are returned for startup diagnostics. */
export function getPoolPolicy(config: ServerConfig) {
  const applicationMode = config.applicationMode === 'development' ? 'development'
    : config.applicationMode === 'production' ? 'production' : 'unknown';
  const databaseTarget = config.databaseSource === 'DATABASE_URL_TRN' ? 'development'
    : config.databaseSource === 'DATABASE_URL' ? 'production' : 'unknown';
  const knownTarget = applicationMode !== 'unknown' && databaseTarget !== 'unknown';
  const idleTimeoutSource = config.poolIdleTimeoutMillis !== undefined ? 'override' : knownTarget ? 'default' : 'fallback';
  return { applicationMode, databaseTarget, idleTimeoutSource,
    idleTimeoutMillis: config.poolIdleTimeoutMillis ?? (knownTarget ? EXTENDED_POOL_IDLE_MS : BASELINE_POOL_IDLE_MS) };
}
