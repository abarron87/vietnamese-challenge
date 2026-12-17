// Minimal .env reader/writer (no dependencies). process.env wins over the file (even when empty),
// so the same scripts work on GitHub Actions with repo variables.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const ENV_FILE = root + '.env.local';

function parse(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

export function loadEnv() {
  const file = existsSync(ENV_FILE) ? parse(readFileSync(ENV_FILE, 'utf8')) : {};
  const env = { ...file };
  // Set-but-empty also overrides, so `SUPABASE_URL= node scripts/config.mjs` forces local-only mode.
  for (const k of Object.keys(process.env)) if (process.env[k] !== undefined) env[k] = process.env[k];
  return env;
}

// Set KEY=value in .env.local, keeping everything else as it is.
export function setEnv(key, value) {
  let text = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : '';
  const re = new RegExp(`^${key}=.*$`, 'm');
  text = re.test(text) ? text.replace(re, `${key}=${value}`) : text.replace(/\n?$/, `\n${key}=${value}\n`);
  writeFileSync(ENV_FILE, text);
}
