export interface TimestampedRecord {
  id?: string;
  createdAt?: string;
  updatedAt?: string;
}

function getRecordTimestampMs(item: TimestampedRecord): number {
  const raw = item.createdAt || item.updatedAt || '';
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Returns a new array sorted latest-first (descending by createdAt/updatedAt)
 * without mutating the input array or triggering extra API/Firestore calls.
 */
export function sortLatestFirst<T extends TimestampedRecord>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const diff = getRecordTimestampMs(b) - getRecordTimestampMs(a);
    if (diff !== 0) return diff;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}
