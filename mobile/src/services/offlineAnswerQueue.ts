import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

export interface QueuedAnswer {
  attempt_id: string;
  question_id: string;
  selected_option: number | null;
  is_flagged: boolean;
  updated_at: string;
}

const keyForAttempt = (attemptId: string) => `nihonsync:offline_queue:${attemptId}`;

async function readQueue(attemptId: string): Promise<Record<string, QueuedAnswer>> {
  const raw = await AsyncStorage.getItem(keyForAttempt(attemptId));
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, QueuedAnswer>;
  } catch {
    return {};
  }
}

async function writeQueue(attemptId: string, map: Record<string, QueuedAnswer>): Promise<void> {
  const keys = Object.keys(map);
  if (keys.length === 0) {
    await AsyncStorage.removeItem(keyForAttempt(attemptId));
    return;
  }
  await AsyncStorage.setItem(keyForAttempt(attemptId), JSON.stringify(map));
}

export async function getPendingCount(attemptId: string): Promise<number> {
  const queue = await readQueue(attemptId);
  return Object.keys(queue).length;
}

export async function enqueueAndSyncAnswer(
  entry: Omit<QueuedAnswer, 'updated_at'>
): Promise<{ synced: boolean; pendingCount: number }> {
  const item: QueuedAnswer = { ...entry, updated_at: new Date().toISOString() };
  const queue = await readQueue(entry.attempt_id);
  queue[entry.question_id] = item;
  await writeQueue(entry.attempt_id, queue);

  const { error } = await supabase.from('user_answers').upsert(
    {
      attempt_id: item.attempt_id,
      question_id: item.question_id,
      selected_option: item.selected_option,
      is_flagged: item.is_flagged,
      updated_at: item.updated_at,
    },
    { onConflict: 'attempt_id,question_id' }
  );

  if (!error) {
    const latest = await readQueue(entry.attempt_id);
    if (latest[entry.question_id]?.updated_at === item.updated_at) {
      delete latest[entry.question_id];
      await writeQueue(entry.attempt_id, latest);
    }
    return { synced: true, pendingCount: Object.keys(latest).length };
  }

  return { synced: false, pendingCount: Object.keys(queue).length };
}

export async function flushOfflineQueue(
  attemptId: string
): Promise<{ syncedCount: number; remainingCount: number }> {
  const queue = await readQueue(attemptId);
  const items = Object.values(queue);
  if (items.length === 0) return { syncedCount: 0, remainingCount: 0 };

  const { error } = await supabase
    .from('user_answers')
    .upsert(items, { onConflict: 'attempt_id,question_id' });

  if (error) {
    return { syncedCount: 0, remainingCount: items.length };
  }

  await AsyncStorage.removeItem(keyForAttempt(attemptId));
  return { syncedCount: items.length, remainingCount: 0 };
}
