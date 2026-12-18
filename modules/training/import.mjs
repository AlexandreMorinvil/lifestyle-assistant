// One-time, local import. Refuse a nonempty Training store, including tombstones.
import { isDeepStrictEqual } from 'node:util';
import { KINDS, parseBackup } from './dist/server.js';

export function importTraining(db, text) {
  const { data } = parseBackup(text);
  const counts = {};
  const changed = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('SELECT 1 FROM training_records LIMIT 1').get()) {
      throw new Error('Training already contains data. Use the in-app restore preview.');
    }
    const insert = db.prepare(`INSERT INTO training_records
      (kind, id, version, changedAt, deleted, device, record) VALUES (?, ?, ?, ?, 0, 'backup', ?)`);
    let version = 0;
    for (const kind of KINDS) {
      const records = data[kind] ?? [];
      const expected = new Map(records.map(record => [record.id, record]));
      for (const record of records) {
        insert.run(kind, record.id, ++version, changed, JSON.stringify(record));
      }
      const rows = db.prepare('SELECT id, record FROM training_records WHERE kind = ?').all(kind);
      if (rows.length !== records.length || rows.some(row => !isDeepStrictEqual(expected.get(row.id), JSON.parse(row.record)))) {
        throw new Error('Import verification failed for ' + kind);
      }
      counts[kind] = rows.length;
    }
    db.exec('COMMIT');
    return counts;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
