URL: https://montraxyz.com/docs/launching
Fetched: 2026-12-01 ~23:47 UTC via WebFetch (HTTP 200, text/html, 8,492 chars, complete). NOT verbatim; see README.md.

[PARAPHRASE] One transaction creates the token, seeds a new pool with the full supply, locks it, and can include the
creator's first buy. Steps are atomic: if one fails, all revert. Pair: native HYPE or a Montra-listed ERC-20 that passes a
transfer checklist. Name, symbol, picture, description, links and metadata link are fixed at launch.

Six-step table, functions named (verbatim): `LaunchToken.initialize`, `LaunchHook.register`, `PoolManager.initialize`,
`LaunchHook.seed`, `PoolManager.swap` (optional first buy), event `TokenLaunched`.

Choices: supply 1 billion – 1 quadrillion (whole number); fee tier 1%, 2%, 3%, 5%, 10%; anti-snipe buys pay 99% at launch,
window 5 s, 10 s, 30 s, 1 min, 5 min, 15 min, 30 min. Token decimals 18; quote asset decimals 6–18.

"The token you get": Owner None · Minting None (after launch) · Transfer tax None · Pause, blacklist None ·
Name, symbol Fixed · Decimals 18 · Rebasing None · Supply Only falls.
Contract addresses: none.
