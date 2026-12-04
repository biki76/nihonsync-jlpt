export interface PendingAnswerPayload {
  questionId: string;
  selectedOption?: number | null;
  selectedSequence?: number[] | null;
  isFlagged?: boolean;
  updatedAt: number;
}

const STORAGE_PREFIX = "nihonsync:pending-answers:";

function getStorageKey(attemptId: string): string {
  return `${STORAGE_PREFIX}${attemptId}`;
}

export function readPendingAnswers(attemptId: string): PendingAnswerPayload[] {
  if (typeof window === "undefined" || !attemptId) return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(attemptId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingAnswers(
  attemptId: string,
  items: PendingAnswerPayload[]
): void {
  if (typeof window === "undefined" || !attemptId) return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(getStorageKey(attemptId));
    } else {
      window.localStorage.setItem(getStorageKey(attemptId), JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota or private-mode restrictions safely
  }
}

export function enqueuePendingAnswer(
  attemptId: string,
  payload: Omit<PendingAnswerPayload, "updatedAt">
): PendingAnswerPayload[] {
  const existing = readPendingAnswers(attemptId).filter(
    (entry) => entry.questionId !== payload.questionId
  );
  const next: PendingAnswerPayload[] = [
    ...existing,
    { ...payload, updatedAt: Date.now() },
  ];
  writePendingAnswers(attemptId, next);
  return next;
}

export function removePendingAnswer(
  attemptId: string,
  questionId: string
): PendingAnswerPayload[] {
  const next = readPendingAnswers(attemptId).filter(
    (entry) => entry.questionId !== questionId
  );
  writePendingAnswers(attemptId, next);
  return next;
}

export function clearPendingAnswers(attemptId: string): void {
  writePendingAnswers(attemptId, []);
}

export async function flushPendingAnswers(
  attemptId: string,
  saver: (
    item: PendingAnswerPayload
  ) => Promise<{ error?: string | null; success?: boolean } | void>
): Promise<{ flushed: number; remaining: number; failed: boolean }> {
  const queue = readPendingAnswers(attemptId);
  if (queue.length === 0) {
    return { flushed: 0, remaining: 0, failed: false };
  }

  let flushed = 0;
  let failed = false;

  for (const item of queue) {
    try {
      const res = await saver(item);
      if (res && "error" in res && res.error) {
        failed = true;
        continue;
      }
      removePendingAnswer(attemptId, item.questionId);
      flushed += 1;
    } catch {
      failed = true;
    }
  }

  const remaining = readPendingAnswers(attemptId).length;
  return { flushed, remaining, failed: failed || remaining > 0 };
}
