// Upload the Dialogue questions (audio clips + Vietnamese text) to Supabase.
//
//   node scripts/dialogue.mjs            upload/refresh everything in the manifest
//   node scripts/dialogue.mjs --prune    also remove questions no longer in the manifest
//
// Manifest: local/dialogue/questions.json (git-ignored, like the clips next to it):
//   [{ "key": "hoa-01", "text": "Bạn tên là gì?", "file": "clips/hoa-01.m4a",
//      "source": "question.mov", "added_on": "2026-12-23" }, …]
// The list order is the order of the pool. Each clip goes to the private `recordings`
// bucket at <owner id>/dialogue/<key>.m4a. Safe to re-run. Needs the 0005_dialogue migration.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadEnv, root } from './env.mjs';

const prune = process.argv.includes('--prune');
const env = loadEnv();
for (const k of ['SUPABASE_PROJECT_REF', 'SUPABASE_ACCESS_TOKEN', 'APP_EMAIL']) {
  if (!env[k]) { console.error(`Missing ${k} in .env.local (see .env.example).`); process.exit(1); }
}
const dir = root + 'local/dialogue/';
const manifest = JSON.parse(readFileSync(dir + 'questions.json', 'utf8'));

const ref = env.SUPABASE_PROJECT_REF;
const API = `https://api.supabase.com/v1/projects/${ref}`;
const mgmt = { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };

async function call(base, headers, method, path, body, raw) {
  const res = await fetch(base + path, { method, headers, body: raw || (body && JSON.stringify(body)) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const keys = await call(API, mgmt, 'GET', '/api-keys?reveal=true');
const secret = keys.find((k) => k.type === 'secret') || keys.find((k) => k.name === 'service_role');
if (!secret) throw new Error('Could not find the secret key for this project.');
const base = `https://${ref}.supabase.co`;
const admin = { apikey: secret.api_key };
if (secret.api_key.startsWith('eyJ')) admin.Authorization = `Bearer ${secret.api_key}`; // legacy JWT key

const { users } = await call(base + '/auth/v1', admin, 'GET', '/admin/users?page=1&per_page=1000');
const owner = users.find((u) => (u.email || '').toLowerCase() === env.APP_EMAIL.toLowerCase());
if (!owner) throw new Error('The app owner has no account yet: run node scripts/supabase-setup.mjs');

const durationMs = (file) => Math.round(1000 * Number(execFileSync('ffprobe',
  ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim()));

const rows = [];
for (const [i, q] of manifest.entries()) {
  if (!/^[a-z0-9-]+$/.test(q.key)) throw new Error(`Bad key "${q.key}" (use a-z, 0-9 and -).`);
  const file = dir + q.file;
  if (!existsSync(file)) throw new Error(`Missing clip ${q.file}`);
  const path = `${owner.id}/dialogue/${q.key}.m4a`;
  await call(base + '/storage/v1', { ...admin, 'Content-Type': 'audio/mp4', 'x-upsert': 'true' },
    'POST', `/object/recordings/${path}`, null, readFileSync(file));
  rows.push({
    owner_id: owner.id, key: q.key, sort: i, text: q.text, path,
    duration_ms: durationMs(file), source: q.source || '', added_on: q.added_on || new Date().toISOString().slice(0, 10),
  });
  process.stdout.write('.');
}
await call(base + '/rest/v1', { ...admin, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
  'POST', '/dialogue_questions?on_conflict=owner_id,key', rows);
console.log(`\n✓ ${rows.length} questions uploaded`);

if (prune) {
  const existing = await call(base + '/rest/v1', admin, 'GET', `/dialogue_questions?owner_id=eq.${owner.id}&select=id,key,path`);
  const keep = new Set(rows.map((r) => r.key));
  const gone = existing.filter((r) => !keep.has(r.key));
  for (const r of gone) {
    await call(base + '/rest/v1', admin, 'DELETE', `/dialogue_questions?id=eq.${r.id}`);
    await call(base + '/storage/v1', { ...admin, 'Content-Type': 'application/json' }, 'DELETE', '/object/recordings', { prefixes: [r.path] });
  }
  console.log(`✓ ${gone.length} old questions removed`);
}
