// Set up the teacher's account and print a one-time "choose your password" link.
// No email is sent: you pass the link on yourself (WhatsApp, text…).
//
//   node scripts/teacher.mjs teacher@example.com   (first time; remembered in .env.local)
//   node scripts/teacher.mjs                       (later: just a fresh link, e.g. she forgot her password)
//   node scripts/teacher.mjs --local               (link to http://localhost:5173/ instead, for testing)
//
// Steps (all safe to repeat):
//   1. Make sure the teacher has an account (confirmed, with a random password nobody knows)
//   2. Let her see APP_EMAIL's practice (row in public.shares)
//   3. Make a password link, valid for 1 hour (mailer_otp_exp in supabase-setup.mjs)
// Needs the 0003_teacher migration: run `node scripts/supabase-setup.mjs` first.
import { randomBytes } from 'node:crypto';
import { loadEnv, setEnv } from './env.mjs';

const args = process.argv.slice(2);
const local = args.includes('--local');
const emailArg = args.find((a) => a.includes('@'));
if (emailArg) setEnv('TEACHER_EMAIL', emailArg);

const env = loadEnv();
const teacherEmail = (emailArg || env.TEACHER_EMAIL || '').toLowerCase();
for (const k of ['SUPABASE_PROJECT_REF', 'SUPABASE_ACCESS_TOKEN', 'APP_EMAIL', 'SITE_URL']) {
  if (!env[k]) { console.error(`Missing ${k} in .env.local (see .env.example).`); process.exit(1); }
}
if (!teacherEmail) { console.error('Give the teacher\'s email: node scripts/teacher.mjs her@email.com'); process.exit(1); }
if (teacherEmail === env.APP_EMAIL.toLowerCase()) { console.error('That is the app owner\'s email, not the teacher\'s.'); process.exit(1); }

const ref = env.SUPABASE_PROJECT_REF;
const API = `https://api.supabase.com/v1/projects/${ref}`;
const mgmt = { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };

async function call(base, headers, method, path, body) {
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const keys = await call(API, mgmt, 'GET', '/api-keys?reveal=true');
const secret = keys.find((k) => k.type === 'secret') || keys.find((k) => k.name === 'service_role');
if (!secret) throw new Error('Could not find the secret key for this project.');
const authBase = `https://${ref}.supabase.co/auth/v1`;
const admin = { apikey: secret.api_key, 'Content-Type': 'application/json' };
if (secret.api_key.startsWith('eyJ')) admin.Authorization = `Bearer ${secret.api_key}`; // legacy JWT key

async function findUser(email) {
  const { users } = await call(authBase, admin, 'GET', '/admin/users?page=1&per_page=1000');
  return users.find((u) => (u.email || '').toLowerCase() === email.toLowerCase()) || null;
}

// 1. Account
let teacher = await findUser(teacherEmail);
if (teacher) console.log('✓ teacher account already exists');
else {
  teacher = await call(authBase, admin, 'POST', '/admin/users', {
    email: teacherEmail, email_confirm: true, password: randomBytes(24).toString('base64url'),
  });
  console.log('✓ teacher account created');
}

// 2. Share
const owner = await findUser(env.APP_EMAIL);
if (!owner) throw new Error('The app owner has no account yet: run node scripts/supabase-setup.mjs');
const uuid = /^[0-9a-f-]{36}$/;
if (!uuid.test(owner.id) || !uuid.test(teacher.id)) throw new Error('Unexpected user id format.');
await call(API, mgmt, 'POST', '/database/query', {
  query: `insert into public.shares (owner_id, viewer_id) values ('${owner.id}', '${teacher.id}') on conflict do nothing;`,
});
console.log('✓ she can see your practice and write corrections');

// 3. Link
const link = await call(authBase, admin, 'POST', '/admin/generate_link', { type: 'recovery', email: teacherEmail });
const hashed = link.hashed_token || (link.properties && link.properties.hashed_token);
if (!hashed) throw new Error('Supabase did not return a link token.');
const site = local ? 'http://localhost:5173/' : env.SITE_URL.replace(/\/?$/, '/');
console.log(`\nSend her this link. It works once, within 1 hour:\n\n  ${site}?pw=${hashed}\n`);
console.log('She opens it, chooses a password, and from then on signs in with her email + password.');
console.log('On iPhone: if she added the app to her home screen, she signs in there with the password.');
