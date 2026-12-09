import type { ServerConfig } from './server-config.js';

export function bundleOrderingEnabled(config: ServerConfig): boolean {
  return Boolean(config.databaseSource);
}
