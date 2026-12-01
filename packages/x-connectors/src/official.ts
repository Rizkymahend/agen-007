import { z } from 'zod';
import type { XPostData, XProfile } from '@agen-007/shared';
import { normalizeTimestamp, resolveLanguage } from './normalize.js';
import type { BearerSource } from './app-auth.js';
import {
  AuthError,
  ProviderError,
  requestJson,
  type FetchFn,
  type ProviderBatch,
  type SearchParams,
  type XProvider,
} from './provider.js';

const TWEET_FIELDS = 'created_at,lang,public_metrics,author_id';
const USER_FIELDS = 'created_at,description,public_metrics,verified,username,name';
const SEARCH_MIN = 10;
const SEARCH_MAX = 100;
const TIMELINE_MIN = 5;
const MAX_QUERY_LENGTH = 512;

const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  username: z.string(),
  created_at: z.string().optional(),
  description: z.string().optional(),
  verified: z.boolean().optional(),
  public_metrics: z
    .object({
      followers_count: z.number().optional(),
      following_count: z.number().optional(),
      tweet_count: z.number().optional(),
    })
    .optional(),
});

const tweetSchema = z.object({
  id: z.string(),
  text: z.string(),
  author_id: z.string(),
  created_at: z.string().optional(),
  lang: z.string().optional(),
  public_metrics: z
    .object({
      like_count: z.number().optional(),
      retweet_count: z.number().optional(),
      reply_count: z.number().optional(),
      quote_count: z.number().optional(),
      impression_count: z.number().optional(),
    })
    .optional(),
});

const listSchema = z.object({
  data: z.array(tweetSchema).optional(),
  includes: z.object({ users: z.array(userSchema).optional() }).optional(),
});

const singleUserSchema = z.object({ data: userSchema.optional() });

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function mapUser(u: z.infer<typeof userSchema>): XProfile {
  return {
    xUserId: u.id,
    username: u.username,
    displayName: u.name,
    description: u.description ?? '',
    followers: u.public_metrics?.followers_count ?? null,
    following: u.public_metrics?.following_count ?? null,
    postCount: u.public_metrics?.tweet_count ?? null,
    accountCreatedAt: normalizeTimestamp(u.created_at),
    verified: u.verified ?? null,
    profileUrl: `https://x.com/${u.username}`,
  };
}

/** Returns null when the post has no valid timestamp - a time is never invented. */
function mapTweet(
  t: z.infer<typeof tweetSchema>,
  usernames: Map<string, string>,
): XPostData | null {
  const postedAt = normalizeTimestamp(t.created_at);
  if (!postedAt) return null;
  const m = t.public_metrics;
  const username = usernames.get(t.author_id) ?? 'i';
  return {
    xPostId: t.id,
    authorXUserId: t.author_id,
    text: t.text,
    lang: resolveLanguage(t.lang, t.text),
    postedAt,
    metrics: m
      ? {
          likes: m.like_count ?? null,
          reposts: m.retweet_count ?? null,
          replies: m.reply_count ?? null,
          quotes: m.quote_count ?? null,
          views: m.impression_count ?? null,
        }
      : null,
    url: `https://x.com/${username}/status/${t.id}`,
  };
}

/** Official X API v2 adapter (recent search, user lookup, user timeline). */
export class OfficialXProvider implements XProvider {
  readonly name = 'x-api-v2';
  readonly kind = 'official' as const;

  /** `auth` is a fixed bearer token or a source that obtains one (app-only key + secret). */
  constructor(
    private readonly auth: string | BearerSource,
    private readonly baseUrl = 'https://api.x.com/2',
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  async searchRecent({ query, maxResults, sinceId }: SearchParams): Promise<ProviderBatch> {
    if (query.length > MAX_QUERY_LENGTH) {
      throw new ProviderError(this.name, `Query melebihi ${MAX_QUERY_LENGTH} karakter`);
    }
    const params = new URLSearchParams({
      query,
      max_results: String(clamp(maxResults, SEARCH_MIN, SEARCH_MAX)),
      'tweet.fields': TWEET_FIELDS,
      expansions: 'author_id',
      'user.fields': USER_FIELDS,
    });
    if (sinceId) params.set('since_id', sinceId);
    return this.fetchList(`/tweets/search/recent?${params}`);
  }

  async getProfile(username: string): Promise<XProfile | null> {
    const params = new URLSearchParams({ 'user.fields': USER_FIELDS });
    const { body, status } = await this.get(
      `/users/by/username/${encodeURIComponent(username)}?${params}`,
    );
    if (status === 404) return null;
    const parsed = singleUserSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError(this.name, 'Format profil tidak dikenali');
    return parsed.data.data ? mapUser(parsed.data.data) : null;
  }

  async getUserPosts(
    xUserId: string,
    maxResults: number,
    sinceId?: string,
  ): Promise<ProviderBatch> {
    const params = new URLSearchParams({
      max_results: String(clamp(maxResults, TIMELINE_MIN, SEARCH_MAX)),
      'tweet.fields': TWEET_FIELDS,
      expansions: 'author_id',
      'user.fields': USER_FIELDS,
      exclude: 'retweets',
    });
    if (sinceId) params.set('since_id', sinceId);
    return this.fetchList(`/users/${encodeURIComponent(xUserId)}/tweets?${params}`);
  }

  private async get(path: string) {
    const token = typeof this.auth === 'string' ? this.auth : await this.auth();
    try {
      return await requestJson(this.name, this.fetchFn, `${this.baseUrl}${path}`, {
        authorization: `Bearer ${token}`,
      });
    } catch (error) {
      // A rejected derived token is dropped so the next call exchanges the key again.
      if (
        error instanceof AuthError &&
        typeof this.auth !== 'string' &&
        'invalidate' in this.auth
      ) {
        (this.auth as { invalidate(): void }).invalidate();
      }
      throw error;
    }
  }

  private async fetchList(path: string): Promise<ProviderBatch> {
    const { body, rateLimit, status } = await this.get(path);
    if (status === 404) return { posts: [], profiles: [], rateLimit };
    const parsed = listSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError(this.name, 'Format respons tidak dikenali');
    const users = parsed.data.includes?.users ?? [];
    const usernames = new Map(users.map((u) => [u.id, u.username]));
    return {
      posts: (parsed.data.data ?? [])
        .map((t) => mapTweet(t, usernames))
        .filter((p): p is XPostData => p !== null),
      profiles: users.map(mapUser),
      rateLimit,
    };
  }
}
