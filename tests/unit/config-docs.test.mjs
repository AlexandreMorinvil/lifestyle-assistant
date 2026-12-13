// Every environment variable the server reads is documented in the README table and in .env.example.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const fromConfig = [
  ...new Set([...read('src/server/config.js').matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)].map((m) => m[1])),
].sort();

test('config.js is the only server file that reads process.env', () => {
  const files = [
    'server.js',
    ...fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).map((f) => path.join('src', f)),
  ];
  const readers = files.filter((f) => f.endsWith('.js') && read(f).includes('process.env'));
  assert.deepEqual(
    readers.map((f) => f.replace(/\\/g, '/')),
    ['src/server/config.js'],
  );
  assert.ok(fromConfig.length >= 10, `found ${fromConfig.join(', ')}`);
});

test('The README configuration table lists exactly the variables config.js reads', () => {
  const readme = read('README.md');
  const section = readme.slice(
    readme.indexOf('### Configuration'),
    readme.indexOf('\n## ', readme.indexOf('### Configuration')),
  );
  const documented = [...section.matchAll(/^\| `([A-Z][A-Z0-9_]*)` \|/gm)].map((m) => m[1]).sort();
  assert.deepEqual(documented, fromConfig);
});

test('.env.example lists exactly the variables config.js reads, with no value set', () => {
  const lines = read('.env.example').split(/\r?\n/);
  const listed = lines
    .map((l) => /^# ([A-Z][A-Z0-9_]*)=/.exec(l)?.[1])
    .filter(Boolean)
    .sort();
  assert.deepEqual(listed, fromConfig);
  assert.deepEqual(
    lines.filter((l) => l.trim() && !l.startsWith('#')),
    [],
    'every line is commented out',
  );
});
