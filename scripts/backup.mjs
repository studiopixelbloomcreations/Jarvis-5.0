#!/usr/bin/env node
// CLI backup / list / restore. Uses the same database primitives as the API and tools,
// so there is exactly one implementation of each operation.
import path from 'node:path';
import fs from 'node:fs';
import { loadEnv } from '../dist/server/src/server/core/env.js';
import { createServices } from '../dist/server/src/server/core/services.js';

const [command = 'backup', target] = process.argv.slice(2);
const env = loadEnv();
const services = createServices(env);
const dir = path.join(env.dataDir, 'backups');

try {
  if (command === 'backup') {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(dir, `jarvis-${stamp}.sqlite`);
    services.db.backupTo(dest);
    const check = services.db.db.prepare('PRAGMA integrity_check').get();
    console.log(JSON.stringify({ backup: dest, integrity: check }, null, 2));
  } else if (command === 'list') {
    if (!fs.existsSync(dir)) {
      console.log('[]');
      process.exit(0);
    }
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.sqlite'))
      .map((f) => ({ file: path.join(dir, f), bytes: fs.statSync(path.join(dir, f)).size, modified: fs.statSync(path.join(dir, f)).mtime.toISOString() }))
      .sort((a, b) => b.modified.localeCompare(a.modified));
    console.log(JSON.stringify(files, null, 2));
  } else if (command === 'restore') {
    if (!target) {
      console.error('usage: npm run restore -- <backup file>');
      process.exit(2);
    }
    console.log(JSON.stringify(services.updates.rollback(path.resolve(target)), null, 2));
  } else {
    console.error(`unknown command "${command}" (use backup | list | restore <file>)`);
    process.exit(2);
  }
} finally {
  services.db.close();
}
