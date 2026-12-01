import type { XProfile } from '@agen-007/shared';

const MIN_HANDLE_LENGTH_FOR_FUZZY = 5;
const MAX_HANDLE_DISTANCE = 2;
/** Short generic names ("Nova", "Ape") collide by chance; only longer names count as copies. */
const MIN_NAME_LENGTH_FOR_MATCH = 6;

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost));
    }
    prev = row;
  }
  return prev[b.length]!;
}

/** Strips separators and look-alike digits so `pr0ject_x` and `projectx` compare equal. */
export function canonicalHandle(username: string): string {
  return username
    .toLowerCase()
    .replace(/[_.-]/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/5/g, 's');
}

export const canonicalName = (name: string): string =>
  name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export type DuplicateReason = 'same_display_name' | 'similar_username';

export interface AccountDuplicate<T extends XProfile> {
  match: T;
  reason: DuplicateReason;
}

/**
 * Finds an existing *different* account that the profile may duplicate or impersonate.
 * Accounts with the same X user id are the same account seen again, not duplicates.
 * The older / larger account is treated as the original.
 */
export function findDuplicateAccount<T extends XProfile>(
  profile: XProfile,
  existing: T[],
): AccountDuplicate<T> | null {
  const handle = canonicalHandle(profile.username);
  const name = canonicalName(profile.displayName);
  for (const other of existing) {
    if (other.xUserId === profile.xUserId) continue;
    if (!looksOriginal(other, profile)) continue;
    if (name.length >= MIN_NAME_LENGTH_FOR_MATCH && canonicalName(other.displayName) === name) {
      return { match: other, reason: 'same_display_name' };
    }
    const otherHandle = canonicalHandle(other.username);
    if (
      handle.length >= MIN_HANDLE_LENGTH_FOR_FUZZY &&
      levenshtein(handle, otherHandle) <= MAX_HANDLE_DISTANCE
    ) {
      return { match: other, reason: 'similar_username' };
    }
  }
  return null;
}

function looksOriginal(candidate: XProfile, profile: XProfile): boolean {
  const candidateAge = candidate.accountCreatedAt ? Date.parse(candidate.accountCreatedAt) : null;
  const profileAge = profile.accountCreatedAt ? Date.parse(profile.accountCreatedAt) : null;
  if (candidateAge !== null && profileAge !== null) return candidateAge <= profileAge;
  return (candidate.followers ?? 0) >= (profile.followers ?? 0);
}
