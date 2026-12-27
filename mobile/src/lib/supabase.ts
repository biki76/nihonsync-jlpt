import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env'
  );
}

const CHUNK_SIZE = 1800;

function sanitizeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

const SecureTokenStorage = {
  async getItem(key: string): Promise<string | null> {
    const safeKey = sanitizeKey(key);
    const countRaw = await SecureStore.getItemAsync(`${safeKey}.chunks`);
    if (countRaw) {
      const count = Number.parseInt(countRaw, 10);
      if (Number.isFinite(count) && count > 0) {
        const parts: string[] = [];
        for (let i = 0; i < count; i += 1) {
          const part = await SecureStore.getItemAsync(`${safeKey}.${i}`);
          if (part === null) return null;
          parts.push(part);
        }
        return parts.join('');
      }
    }

    const single = await SecureStore.getItemAsync(safeKey);
    if (single !== null) return single;

    const legacy = await AsyncStorage.getItem(key);
    if (legacy !== null) {
      await SecureTokenStorage.setItem(key, legacy);
      await AsyncStorage.removeItem(key);
      return legacy;
    }
    return null;
  },

  async setItem(key: string, value: string): Promise<void> {
    const safeKey = sanitizeKey(key);
    await SecureTokenStorage.removeItem(key);

    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(safeKey, value);
      return;
    }

    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK_SIZE) {
      chunks.push(value.slice(i, i + CHUNK_SIZE));
    }
    await SecureStore.setItemAsync(`${safeKey}.chunks`, String(chunks.length));
    for (let i = 0; i < chunks.length; i += 1) {
      await SecureStore.setItemAsync(`${safeKey}.${i}`, chunks[i] ?? '');
    }
  },

  async removeItem(key: string): Promise<void> {
    const safeKey = sanitizeKey(key);
    const countRaw = await SecureStore.getItemAsync(`${safeKey}.chunks`);
    if (countRaw) {
      const count = Number.parseInt(countRaw, 10);
      if (Number.isFinite(count) && count > 0) {
        for (let i = 0; i < count; i += 1) {
          await SecureStore.deleteItemAsync(`${safeKey}.${i}`).catch(() => {});
        }
      }
      await SecureStore.deleteItemAsync(`${safeKey}.chunks`).catch(() => {});
    }
    await SecureStore.deleteItemAsync(safeKey).catch(() => {});
    await AsyncStorage.removeItem(key).catch(() => {});
  },
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: SecureTokenStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});
