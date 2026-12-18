// Explicit paths keep this offline operation separate from both running servers.
import fs from 'node:fs';
import path from 'node:path';
import { createCompressedDbSnapshot } from '../src/server/storage/backup.js';
import { DatabaseSync } from 'node:sqlite';
import { importTraining } from '../modules/training/import.mjs';
import { openDatabase } from '../src/server/storage/db.js';

const [file, target] = process.argv.slice(2);
if (!file || !target || !fs.existsSync(target)) {
  throw new Error('Usage: node scripts/import-training.mjs <backup.json> <existing lifestyle.db>');
}
const text = fs.readFileSync(file, 'utf8');
const db = openDatabase(target);
try {
  const dir = path.join(path.dirname(target), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = Date.now();
  const snapshot = path.join(dir, 'before-training-' + stamp + '.db');
  db.prepare('VACUUM INTO ?').run(snapshot);
  console.log('Pre-import snapshot', snapshot);
  console.log('Verified records', importTraining(db, text));
  const after = path.join(dir, 'after-training-' + stamp + '.db.gz');
  createCompressedDbSnapshot(db, after);
  console.log('Post-import snapshot', after);
} finally {
  db.close();
}
const check = new DatabaseSync(target, { readOnly: true });
try {
  if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
    throw new Error('Check the database integrity');
} finally {
  check.close();
}
