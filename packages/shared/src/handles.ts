/** Look-alike digits used to impersonate letters in X handles (n0va -> nova). */
const LOOKALIKE_DIGITS: Record<string, string> = { '0': 'o', '1': 'l', '3': 'e', '5': 's' };
const SEPARATORS = /[_.-]/g;
export const DEDUPE_PREFIX_LENGTH = 4;

/**
 * Canonical form of an X handle for duplicate/impersonation checks: lowercase, separators
 * removed and look-alike digits mapped to letters, so `_N0va_Pr0tocol` and `novaprotocol`
 * compare equal. Shared by the fuzzy matcher and both repository shortlists so they agree.
 */
export function canonicalHandle(username: string): string {
  return username
    .toLowerCase()
    .replace(SEPARATORS, '')
    .replace(/[0135]/g, (d) => LOOKALIKE_DIGITS[d]!);
}

/** Prefix used to shortlist possible duplicates before fuzzy matching. */
export const dedupePrefix = (username: string): string =>
  canonicalHandle(username).slice(0, DEDUPE_PREFIX_LENGTH);

/**
 * Postgres regex (`~*`) matching raw usernames whose canonical prefix equals `prefix`.
 * Inverse of canonicalHandle: separators may appear anywhere and each letter may be its
 * look-alike digit. Built only from [a-z0-9] (handles are [A-Za-z0-9_]), so it is safe
 * to pass as a bound query parameter.
 */
export function dedupePrefixPattern(prefix: string): string {
  const reverse = Object.fromEntries(Object.entries(LOOKALIKE_DIGITS).map(([d, l]) => [l, d]));
  const chars = [...prefix].map((c) => {
    if (!/[a-z0-9]/.test(c)) throw new Error('prefix must be canonical [a-z0-9]');
    return reverse[c] ? `[${c}${reverse[c]}]` : c;
  });
  return `^[_.-]*${chars.join('[_.-]*')}`;
}
