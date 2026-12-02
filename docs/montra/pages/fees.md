URL: https://montraxyz.com/docs/fees
Fetched: 2026-12-01 ~23:47 UTC via WebFetch (HTTP 200, text/html, 13,202 chars, complete). NOT verbatim; see README.md.

[PARAPHRASE] One fee per trade, the same on buys and sells, paid in the quote asset, never in the token. Part goes to the
creator side, 0.4% to Montra, and past the LP line part to LPs. Creator share → a wallet, another address, a split of
2–4 recipients, or the holders. A single-address pool can lower its fee to its floor and lock it. The anti-snipe premium goes to the creator side.

The five tiers:

| Tier         | Floor | Protocol | LP from line (Exp.) | Creator below line | Creator past line | Creator at floor past line |
| ------------ | ----- | -------- | ------------------- | ------------------ | ----------------- | -------------------------- |
| 1% (default) | 1%    | 0.4%     | 0.1%                | 0.6%               | 0.5%              | 0.5%                       |
| 2%           | 1.1%  | 0.4%     | 0.3%                | 1.6%               | 1.3%              | 0.4%                       |
| 3%           | 1.3%  | 0.4%     | 0.5%                | 2.6%               | 2.1%              | 0.4%                       |
| 5%           | 1.8%  | 0.4%     | 1%                  | 4.6%               | 3.6%              | 0.4%                       |
| 10%          | 1.8%  | 0.4%     | 1%                  | 9.6%               | 8.6%              | 0.4%                       |

Anti-snipe example "A 99% start over 5 minutes on a 1% pool": 0 s 99% (100×); 1 min 79.4% (4.9×); 2 min 59.8% (2.5×);
3 min 40.2% (1.7×); 4 min 20.6% (1.26×); 5 min 1% (1.01×). Start ≤99%, decays to pool fee within ≤30 min.
Example $100 at 2% past LP line: fee $2.00 → protocol $0.40, creator $1.30, LP ≈$0.30 (below line creator $1.60).
Holder stream released "over the next hour". Contract addresses: none.
