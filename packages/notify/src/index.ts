/**
 * Telegram notifications (Bot API sendMessage). Messages are scrubbed of anything that
 * looks like a secret before sending, and sending failures never break the caller.
 */
export type FetchFn = typeof fetch;

export type NotificationKind =
  | 'candidate_new'
  | 'candidate_ai'
  | 'candidate_reviewed'
  | 'scan_failed'
  | 'risk_threshold'
  | 'emergency_stop';

export interface Notification {
  kind: NotificationKind;
  title: string;
  lines: string[];
}

const TITLES: Record<NotificationKind, string> = {
  candidate_new: 'Kandidat baru',
  candidate_ai: 'Analisis AI selesai',
  candidate_reviewed: 'Kandidat ditinjau',
  scan_failed: 'Scan gagal',
  risk_threshold: 'Ambang risiko tercapai',
  emergency_stop: 'EMERGENCY STOP',
};

const SECRET_PATTERNS: RegExp[] = [
  /\b0x[0-9a-fA-F]{64}\b/g, // private keys / raw 32-byte secrets
  /\bsk-ant-[A-Za-z0-9_-]{8,}/g, // Anthropic keys
  /\bAAAAAAAAAAAAAAAAAAAA[A-Za-z0-9%_-]+/g, // X bearer tokens
  /\b\d{6,12}:[A-Za-z0-9_-]{30,}\b/g, // Telegram bot tokens
];

/**
 * Replaces secret-looking substrings. Applied to every outgoing message. Seed phrases are not
 * pattern-matched (indistinguishable from normal sentences); the app never stores or sends them.
 */
export function scrubSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((t, re) => t.replace(re, '[disensor]'), text);
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renderNotification(n: Notification): string {
  const body = [
    `<b>${escapeHtml(TITLES[n.kind])}: ${escapeHtml(n.title)}</b>`,
    ...n.lines.map(escapeHtml),
  ];
  return scrubSecrets(body.join('\n'));
}

const MIN_INTERVAL_MS = 1100; // Telegram allows ~1 message/second per chat

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export class TelegramNotifier {
  private chain: Promise<unknown> = Promise.resolve();
  private lastSent = 0;

  constructor(
    private readonly config: TelegramConfig,
    private readonly fetchFn: FetchFn = fetch,
    private readonly sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Queues a message (serialized, rate-limited). Resolves to false on failure, never throws. */
  send(n: Notification): Promise<boolean> {
    const next = this.chain.then(() => this.deliver(renderNotification(n)));
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async deliver(text: string, attempt = 0): Promise<boolean> {
    const wait = this.lastSent + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await this.sleep(wait);
    this.lastSent = Date.now();
    let response: Response;
    try {
      response = await this.fetchFn(
        `https://api.telegram.org/bot${this.config.botToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            chat_id: this.config.chatId,
            text,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch {
      return false;
    }
    if (response.status === 429 && attempt === 0) {
      const body = (await response.json().catch(() => null)) as {
        parameters?: { retry_after?: number };
      } | null;
      await this.sleep(Math.min(30, body?.parameters?.retry_after ?? 5) * 1000);
      return this.deliver(text, 1);
    }
    return response.ok;
  }
}
