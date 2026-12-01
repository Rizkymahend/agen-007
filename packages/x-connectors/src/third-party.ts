import { z } from 'zod';
import type { XProfile } from '@agen-007/shared';
import { normalizeTimestamp, resolveLanguage } from './normalize.js';
import {
  ProviderError,
  requestJson,
  type FetchFn,
  type ProviderBatch,
  type SearchParams,
  type XProvider,
} from './provider.js';

const nullableCount = z.number().int().nonnegative().nullable().optional();

const profileSchema = z.object({
  xUserId: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string(),
  description: z.string().optional(),
  followers: nullableCount,
  following: nullableCount,
  postCount: nullableCount,
  accountCreatedAt: z.union([z.string(), z.number()]).nullable().optional(),
  verified: z.boolean().nullable().optional(),
});

const postSchema = z.object({
  xPostId: z.string().min(1),
  authorXUserId: z.string().min(1),
  text: z.string(),
  lang: z.string().nullable().optional(),
  postedAt: z.union([z.string(), z.number()]),
  metrics: z
    .object({
      likes: nullableCount,
      reposts: nullableCount,
      replies: nullableCount,
      quotes: nullableCount,
      views: nullableCount,
    })
    .nullable()
    .optional(),
});

const batchSchema = z.object({
  posts: z.array(postSchema),
  profiles: z.array(profileSchema).default([]),
});

function toProfile(p: z.infer<typeof profileSchema>): XProfile {
  return {
    xUserId: p.xUserId,
    username: p.username,
    displayName: p.displayName,
    description: p.description ?? '',
    followers: p.followers ?? null,
    following: p.following ?? null,
    postCount: p.postCount ?? null,
    accountCreatedAt: normalizeTimestamp(p.accountCreatedAt ?? null),
    verified: p.verified ?? null,
    profileUrl: `https://x.com/${p.username}`,
  };
}

/**
 * Adapter for an authorized third-party X data provider that exposes this documented
 * JSON contract (configure the provider's own base URL and API key):
 *   GET {base}/search?q=&limit=&since_id=     -> { posts: Post[], profiles: Profile[] }
 *   GET {base}/users/{username}               -> Profile | 404
 *   GET {base}/users/{xUserId}/posts?limit=   -> { posts: Post[], profiles: Profile[] }
 * Responses are schema-validated; anything else is rejected rather than guessed.
 */
export class ThirdPartyXProvider implements XProvider {
  readonly kind = 'third_party' as const;

  constructor(
    readonly name: string,
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  async searchRecent({ query, maxResults, sinceId }: SearchParams): Promise<ProviderBatch> {
    const params = new URLSearchParams({ q: query, limit: String(maxResults) });
    if (sinceId) params.set('since_id', sinceId);
    return this.fetchBatch(`/search?${params}`);
  }

  async getProfile(username: string): Promise<XProfile | null> {
    const { body, status } = await this.get(`/users/${encodeURIComponent(username)}`);
    if (status === 404) return null;
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError(this.name, 'Format profil tidak sesuai kontrak');
    return toProfile(parsed.data);
  }

  async getUserPosts(
    xUserId: string,
    maxResults: number,
    sinceId?: string,
  ): Promise<ProviderBatch> {
    const params = new URLSearchParams({ limit: String(maxResults) });
    if (sinceId) params.set('since_id', sinceId);
    return this.fetchBatch(`/users/${encodeURIComponent(xUserId)}/posts?${params}`);
  }

  private get(path: string) {
    return requestJson(this.name, this.fetchFn, `${this.baseUrl.replace(/\/$/, '')}${path}`, {
      authorization: `Bearer ${this.apiKey}`,
      accept: 'application/json',
    });
  }

  private async fetchBatch(path: string): Promise<ProviderBatch> {
    const { body, rateLimit, status } = await this.get(path);
    if (status === 404) return { posts: [], profiles: [], rateLimit };
    const parsed = batchSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError(this.name, 'Format respons tidak sesuai kontrak');
    const profiles = parsed.data.profiles.map(toProfile);
    const usernames = new Map(profiles.map((p) => [p.xUserId, p.username]));
    return {
      profiles,
      rateLimit,
      posts: parsed.data.posts.flatMap((p) => {
        // Posts without a parseable timestamp are dropped rather than given an invented time.
        const postedAt = normalizeTimestamp(p.postedAt);
        if (!postedAt) return [];
        return [
          {
            xPostId: p.xPostId,
            authorXUserId: p.authorXUserId,
            text: p.text,
            lang: resolveLanguage(p.lang, p.text),
            postedAt,
            metrics: p.metrics
              ? {
                  likes: p.metrics.likes ?? null,
                  reposts: p.metrics.reposts ?? null,
                  replies: p.metrics.replies ?? null,
                  quotes: p.metrics.quotes ?? null,
                  views: p.metrics.views ?? null,
                }
              : null,
            url: `https://x.com/${usernames.get(p.authorXUserId) ?? 'i'}/status/${p.xPostId}`,
          },
        ];
      }),
    };
  }
}
