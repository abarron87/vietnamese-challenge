// One command to set up (or update) the Supabase project from .env.local.
// Safe to run again any time: every step is idempotent.
//
//   node scripts/supabase-setup.mjs
//
// Needs in .env.local: SUPABASE_PROJECT_REF, SUPABASE_ACCESS_TOKEN, APP_EMAIL, SITE_URL.
// Steps:
//   1. Fetch the project URL + publishable key → save to .env.local
//   2. Run every SQL file in supabase/migrations (in name order)
//   3. Configure auth: email code (you) or password (teacher, see scripts/teacher.mjs),
//      no public sign-ups, allowed redirect URLs
//   4. Make sure APP_EMAIL has an account
//   5. Regenerate js/config.js
// Secrets are never printed.
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadEnv, setEnv, root } from './env.mjs';

const env = loadEnv();
for (const k of ['SUPABASE_PROJECT_REF', 'SUPABASE_ACCESS_TOKEN', 'APP_EMAIL', 'SITE_URL']) {
  if (!env[k]) { console.error(`Missing ${k} in .env.local (see .env.example).`); process.exit(1); }
}
const ref = env.SUPABASE_PROJECT_REF;
const API = `https://api.supabase.com/v1/projects/${ref}`;
const headers = { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };

async function call(method, path, body) {
  const res = await fetch(API + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const step = (msg) => console.log(`\n▸ ${msg}`);

// 1. URL + keys
step('Fetching project URL and API keys');
const keys = await call('GET', '/api-keys?reveal=true');
const publishable = keys.find((k) => k.type === 'publishable') || keys.find((k) => k.name === 'anon');
const secret = keys.find((k) => k.type === 'secret') || keys.find((k) => k.name === 'service_role');
if (!publishable || !secret) throw new Error('Could not find the publishable/secret keys for this project.');
const url = `https://${ref}.supabase.co`;
setEnv('SUPABASE_URL', url);
setEnv('SUPABASE_PUBLISHABLE_KEY', publishable.api_key);
console.log(`  ${url} (publishable key saved to .env.local)`);

// 2. Migrations
step('Applying database migrations');
const dir = root + 'supabase/migrations/';
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  await call('POST', '/database/query', { query: readFileSync(dir + f, 'utf8') });
  console.log(`  ✓ ${f}`);
}

// 3. Auth
step('Configuring sign-in (email code or password, no public sign-ups)');
const site = env.SITE_URL.replace(/\/?$/, '/');
const authBase = {
  site_url: site,
  uri_allow_list: [site, 'http://localhost:5173/', 'http://localhost:3000/'].join(','),
  disable_signup: true,
  external_email_enabled: true,
  mailer_otp_exp: 3600,
  password_min_length: 8,
};
// Email: with RESEND_API_KEY, send through Resend (custom SMTP), which also unlocks a
// custom template showing a 6-digit code. Codes survive iPhone link previews; links don't.
const smtp = env.RESEND_API_KEY ? {
  smtp_host: 'smtp.resend.com',
  smtp_port: '465',
  smtp_user: 'resend',
  smtp_pass: env.RESEND_API_KEY,
  smtp_admin_email: env.EMAIL_FROM || 'onboarding@resend.dev',
  smtp_sender_name: 'Vietnamese Challenge',
  smtp_max_frequency: 30,
  rate_limit_email_sent: 30,
} : {};
const codeTemplate = {
  mailer_otp_length: 6,
  mailer_subjects_magic_link: 'Your Vietnamese Challenge code: {{ .Token }}',
  mailer_templates_magic_link_content: `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:420px">
<h2 style="margin:0 0 8px">Mã của bạn · Your code</h2>
<p style="font-size:36px;font-weight:700;letter-spacing:8px;margin:12px 0;color:#c8102e">{{ .Token }}</p>
<p style="color:#555">Type this code in the Vietnamese Challenge app. It works for one hour.</p>
</div>`,
};
try {
  await call('PATCH', '/config/auth', { ...authBase, ...smtp, ...codeTemplate });
  console.log(`  ✓ sign-in email shows a 6-digit code${env.RESEND_API_KEY ? ' (sent via Resend)' : ''}`);
} catch (e) {
  if (!/entitlement_required|custom SMTP/i.test(e.message)) throw e;
  await call('PATCH', '/config/auth', authBase);
  console.log('  ! free plan with Supabase email: the email contains a sign-in link only (no code).');
  console.log('    Add RESEND_API_KEY to .env.local and re-run this script to get codes.');
}
console.log('  ✓ auth settings updated');

// 4. The one user
step(`Making sure ${env.APP_EMAIL} has an account`);
const adminHeaders = { apikey: secret.api_key, 'Content-Type': 'application/json' };
if (secret.api_key.startsWith('eyJ')) adminHeaders.Authorization = `Bearer ${secret.api_key}`; // legacy JWT key
const res = await fetch(`${url}/auth/v1/admin/users`, {
  method: 'POST', headers: adminHeaders, body: JSON.stringify({ email: env.APP_EMAIL, email_confirm: true }),
});
if (res.ok) console.log('  ✓ account created');
else {
  const body = await res.text();
  if (res.status === 422 && /already|exists|registered/i.test(body)) console.log('  ✓ account already exists');
  else throw new Error(`Creating the user failed → ${res.status}: ${body.slice(0, 300)}`);
}

// 5. Front-end config
step('Writing js/config.js');
execFileSync('node', [root + 'scripts/config.mjs'], { stdio: 'inherit' });

console.log('\nDone.');
