import { createHash } from 'node:crypto';

/** Normalizes ISO strings, X legacy dates, epoch seconds or millis to UTC ISO-8601. */
export function normalizeTimestamp(
  input: string | number | Date | null | undefined,
): string | null {
  if (input === null || input === undefined || input === '') return null;
  let ms: number;
  if (input instanceof Date) ms = input.getTime();
  else if (typeof input === 'number') ms = input < 1e12 ? input * 1000 : input;
  else if (/^\d+$/.test(input)) {
    const n = Number(input);
    ms = n < 1e12 ? n * 1000 : n;
  } else ms = Date.parse(input);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

const NOISE = /https?:\/\/\S+|[@#$][\p{L}\p{N}_]+/gu;

export const stripNoise = (text: string): string => text.replace(NOISE, ' ');

const SCRIPTS: Array<[RegExp, string]> = [
  [/[぀-ヿ]/u, 'ja'],
  [/[가-힯]/u, 'ko'],
  [/[一-鿿]/u, 'zh'],
  [/[Ѐ-ӿ]/u, 'ru'],
  [/[؀-ۿ]/u, 'ar'],
  [/[฀-๿]/u, 'th'],
];

const STOPWORDS: Record<string, string[]> = {
  en: [
    'the',
    'and',
    'is',
    'to',
    'of',
    'for',
    'this',
    'with',
    'you',
    'are',
    'it',
    'on',
    'we',
    'our',
    'now',
    'just',
    'in',
  ],
  id: [
    'dan',
    'yang',
    'ini',
    'itu',
    'untuk',
    'dengan',
    'di',
    'ke',
    'dari',
    'kita',
    'kami',
    'sudah',
    'akan',
    'tidak',
    'ada',
    'bisa',
    'gak',
    'aja',
  ],
  es: ['el', 'la', 'que', 'los', 'para', 'con', 'una', 'por', 'esto', 'muy'],
  pt: ['o', 'que', 'não', 'uma', 'para', 'com', 'os', 'está', 'muito', 'você'],
  fr: ['le', 'les', 'des', 'est', 'une', 'pour', 'avec', 'pas', 'vous', 'nous'],
  de: ['der', 'die', 'und', 'ist', 'nicht', 'das', 'mit', 'für', 'wir', 'ein'],
};
const MIN_WORDS_FOR_DETECTION = 3;
const NON_LANGUAGE_CODES = new Set(['und', 'qme', 'qht', 'qam', 'qct', 'qst', 'zxx', 'art']);

/** Lightweight script + stopword language detector. Returns ISO 639-1 or 'und'. */
export function detectLanguage(text: string): string {
  const clean = stripNoise(text);
  for (const [pattern, lang] of SCRIPTS) if (pattern.test(clean)) return lang;
  const words = clean.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < MIN_WORDS_FOR_DETECTION) return 'und';
  let best = 'und';
  let bestHits = 0;
  for (const [lang, list] of Object.entries(STOPWORDS)) {
    const set = new Set(list);
    const hits = words.filter((w) => set.has(w)).length;
    if (hits > bestHits) {
      best = lang;
      bestHits = hits;
    }
  }
  return bestHits > 0 ? best : 'und';
}

/** Prefers the provider's language tag; falls back to local detection when it is missing or a pseudo-code. */
export function resolveLanguage(providerLang: string | null | undefined, text: string): string {
  const tag = providerLang?.toLowerCase().split('-')[0];
  if (tag && /^[a-z]{2}$/.test(tag) && !NON_LANGUAGE_CODES.has(tag)) return tag;
  return detectLanguage(text);
}

/** Hash of normalized content (case, URLs, mentions, punctuation removed) for duplicate detection. */
export function contentHash(text: string): string {
  const normalized = text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@[\w]+/g, ' ')
    .replace(/[^\p{L}\p{N}$]+/gu, ' ')
    .trim();
  return createHash('sha256').update(normalized).digest('hex');
}

const EVM_ADDRESS = /\b0x[a-fA-F0-9]{40}\b/g;
const CASHTAG = /\$([A-Za-z][A-Za-z0-9]{1,11})\b/g;
const URL = /https?:\/\/[^\s)]+/g;

export function extractEntities(text: string): {
  addresses: string[];
  cashtags: string[];
  urls: string[];
} {
  const unique = (items: string[]) => [...new Set(items)];
  return {
    addresses: unique(text.match(EVM_ADDRESS) ?? []),
    cashtags: unique([...text.matchAll(CASHTAG)].map((m) => m[1]!.toUpperCase())),
    urls: unique(text.match(URL) ?? []),
  };
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Case-insensitive term match on word boundaries, so "ca:" does not match "america:"
 * and "launch" does not match "relaunched". Boundaries only apply at ends that are
 * word characters, so "$nova" and "ca:" still match next to punctuation.
 */
export function containsTerm(text: string, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return false;
  const before = WORD_CHAR.test(t[0]!) ? '(?<![\\p{L}\\p{N}_])' : '';
  const after = WORD_CHAR.test(t[t.length - 1]!) ? '(?![\\p{L}\\p{N}_])' : '';
  return new RegExp(`${before}${escapeRegExp(t)}${after}`, 'iu').test(text);
}
