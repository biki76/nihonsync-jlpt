import fs from 'node:fs';
import path from 'node:path';

const envPath = path.resolve(process.cwd(), '.env');
if (!fs.existsSync(envPath)) {
  console.error('Missing mobile/.env — copy .env.example to .env and add your Supabase anon key.');
  process.exit(1);
}

const text = fs.readFileSync(envPath, 'utf8');
const hasUrl = /EXPO_PUBLIC_SUPABASE_URL=https:\/\/.+/.test(text);
const hasKey = /EXPO_PUBLIC_SUPABASE_ANON_KEY=.{20,}/.test(text);

if (!hasUrl || !hasKey) {
  console.error('mobile/.env is missing a valid EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY.');
  process.exit(1);
}

console.log('Environment check passed: Supabase public credentials detected.');
