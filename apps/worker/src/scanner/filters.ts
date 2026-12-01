import type { ScannerFilters, XPostData, XProfile } from '@agen-007/shared';
import { containsTerm } from '@agen-007/x-connectors';

const DAY_MS = 86_400_000;
export const MAX_QUERY_LENGTH = 512;

const quote = (term: string) => (/\s/.test(term) ? `"${term.replace(/"/g, '')}"` : term);

/**
 * Builds an X recent-search query from the filters, staying within the query length
 * limit by dropping trailing terms (exclusions first) rather than sending an invalid query.
 */
export function buildSearchQuery(filters: ScannerFilters): string | null {
  if (filters.keywords.length === 0) return null;
  const suffix = ['-is:retweet'];
  if (filters.languages.length === 1) suffix.push(`lang:${filters.languages[0]}`);

  const keywords = filters.keywords.map(quote);
  const exclusions = filters.excludedKeywords.map((k) => `-${quote(k)}`);
  const compose = (kw: string[], ex: string[]) =>
    [`(${kw.join(' OR ')})`, ...ex, ...suffix].join(' ');

  while (exclusions.length > 0 && compose(keywords, exclusions).length > MAX_QUERY_LENGTH) {
    exclusions.pop();
  }
  while (keywords.length > 1 && compose(keywords, exclusions).length > MAX_QUERY_LENGTH) {
    keywords.pop();
  }
  return compose(keywords, exclusions);
}

export type FilterRejection =
  | 'excluded_account'
  | 'excluded_keyword'
  | 'no_keyword_match'
  | 'followers_below_min'
  | 'followers_above_max'
  | 'account_too_new'
  | 'too_few_posts'
  | 'language'
  | 'unknown_metric';

export interface FilterContext {
  /** Posts from explicitly monitored accounts do not need a keyword match. */
  fromMonitoredAccount: boolean;
  now: number;
}

/**
 * Applies user filters. When a numeric filter is set but the provider did not return
 * that metric, the post is rejected (`unknown_metric`) rather than assumed to pass.
 */
export function evaluateFilters(
  post: XPostData,
  account: XProfile,
  filters: ScannerFilters,
  ctx: FilterContext,
): { pass: true } | { pass: false; reason: FilterRejection } {
  const reject = (reason: FilterRejection) => ({ pass: false as const, reason });
  const text = post.text.toLowerCase();

  if (filters.excludedAccounts.includes(account.username.toLowerCase())) {
    return reject('excluded_account');
  }
  if (filters.excludedKeywords.some((k) => containsTerm(text, k)))
    return reject('excluded_keyword');
  if (
    !ctx.fromMonitoredAccount &&
    filters.keywords.length > 0 &&
    !filters.keywords.some((k) => containsTerm(text, k))
  ) {
    return reject('no_keyword_match');
  }

  if (filters.minFollowers !== null || filters.maxFollowers !== null) {
    if (account.followers === null) return reject('unknown_metric');
    if (filters.minFollowers !== null && account.followers < filters.minFollowers) {
      return reject('followers_below_min');
    }
    if (filters.maxFollowers !== null && account.followers > filters.maxFollowers) {
      return reject('followers_above_max');
    }
  }
  if (filters.minAccountAgeDays !== null) {
    if (!account.accountCreatedAt) return reject('unknown_metric');
    const ageDays = (ctx.now - Date.parse(account.accountCreatedAt)) / DAY_MS;
    if (ageDays < filters.minAccountAgeDays) return reject('account_too_new');
  }
  if (filters.minPosts !== null) {
    if (account.postCount === null) return reject('unknown_metric');
    if (account.postCount < filters.minPosts) return reject('too_few_posts');
  }
  if (filters.languages.length > 0 && !filters.languages.includes(post.lang)) {
    return reject('language');
  }
  return { pass: true };
}
