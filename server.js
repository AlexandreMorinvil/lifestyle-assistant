// @ts-check
// Lifestyle Assistant server – zero npm dependencies (Node 22+ built-in node:sqlite).
// Run: node server.js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/server/index.js';
import { createConfig, validateConfig } from './src/server/config.js';
import { createLogger } from './src/server/log.js';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Validate before opening the database, so a misconfiguration fails loudly and touches nothing.
  const startConfig = createConfig();
  const { errors, warnings } = validateConfig(startConfig);
  // An invalid LOG_LEVEL or LOG_FORMAT is one of the errors, so report them with the defaults.
  const log = errors.length
    ? createLogger()
    : createLogger({ level: startConfig.logLevel, format: startConfig.logFormat });
  for (const w of warnings) log.warn(w);
  if (errors.length) {
    for (const e of errors) log.error(`Configuration error: ${e}`);
    process.exit(1);
  }

  /** @type {ReturnType<typeof createApp>} */
  let app;
  try {
    app = createApp({ logger: log });
  } catch (err) {
    // For example a database written by a newer version, or a failed schema migration.
    log.error(`Could not start: ${err instanceof Error ? err.message : err}`, { err });
    process.exit(1);
  }
  const { server, config, legacyDbMigration, migration, close } = app;

  server.listen(config.port, config.host, () => {
    log.info(
      `Lifestyle Assistant v${config.appVersion} running at http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`,
    );
    log.info(`SQLite database: ${config.dbFile}`);
    log.info(`API Bearer auth: ${config.apiToken ? 'enabled' : 'disabled (set API_TOKEN to enable)'}`);
    if (legacyDbMigration?.migrated) {
      log.info(
        `Migrated ${legacyDbMigration.importedEntries} entries and ${legacyDbMigration.importedSettings} settings section(s) from legacy habits.db (${legacyDbMigration.mode})`,
      );
    }
    if (migration.migrated) {
      log.info(
        `Migrated ${migration.importedEntries} entries from legacy data.json (backup saved in ${config.backupDir})`,
      );
    }
  });

  const shutdown = () => {
    close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export { createApp };
