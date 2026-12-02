URL: https://montraxyz.com/docs/rpc
Fetched: 2026-12-01 ~23:46 UTC via WebFetch (HTTP 200, text/html, 26,489 chars, complete). NOT verbatim; see README.md.

Title: "The Montra RPC". RPC URL: https://rpc.montraxyz.com . Chain ID 99901; HYPE, 18 decimals.
[PARAPHRASE] The RPC is for Montra's own transactions only. Wallets sign; the RPC forwards signed transactions into
Elysium's inbox on HyperEVM; Montra pays the HyperEVM gas. Sends can be read by others before they run; a dropped send costs nothing.

Inbox (verbatim code): `INBOX=0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff`

## What it carries (verbatim quotes)

- Montra's contracts: "Calls to the factory, a hook the registry names, Montra's tokens and splitters, and the quote assets they trade in."
- LaunchRouter: "`swapExactIn` alone, of a pool whose key names a Montra hook."
- Universal Router: "An `execute` that really trades a Montra pool: every swap goes through one and through no one else's hook"
  [PARAPHRASE] no hook data; only HYPE, listed quotes and Montra tokens; Permit2 permits for that router only; ≤6 commands, 8 actions, 4 hops.
- Permit2: "Its `approve` alone, of a Montra token or a listed quote, for the Universal Router."
- ArbSys: "`withdrawEth(destination)` alone, a withdrawal to HyperEVM."
- Plain HYPE: "A transfer with no calldata goes to any address on at most 100,000 gas, enough for a Safe's receive."
  "On more, only to an address with no code or to one of Montra's contracts."
- Refusal: "Anything else is refused with `scope` before it is run, and nothing is sent" — code `-32003`;
  table: "A transaction it doesn't carry … It won't be taken however often it is sent."

## Code samples (verbatim)

- `cast balance <address> --ether --rpc-url https://rpc.montraxyz.com`
- `cast send $INBOX "depositEth()" --value 0.05ether --rpc-url https://rpc.hyperliquid.xyz/evm --account mywallet`
- `cast send $INBOX "sendL2Message(bytes)" 0x04${RAW#0x} --rpc-url https://rpc.hyperliquid.xyz/evm --account mywallet`
- `cast mktx --chain 99901 --nonce <nonce> --gas-limit 500000 --gas-price 1gwei --priority-gas-price 0`
- `cast keccak $RAW   # its hash on Elysium`
  Other names: `montra_sendStatus`, `GET /health`, ArbSys `0x…64`, NodeInterface `0x…c8` `constructOutboxProof(size, leaf)`, outbox `executeTransaction` (abbreviated addresses as on page).

## Refusal reasons (data.montra)

limit, budget, paused, busy, nodes, not-posted, barred, in-flight, nonce-low, nonce-high, nonce-blocked, nonce-pending,
fee-low, funds, gas-limit, gas-low, contract-sender, guard, invalid, scope. Codes: -32005, -32000, -32602, -32003, -32600.

## Limits [PARAPHRASE of table cells; numbers as reported]

- Reads: 6,000/min per connection; 12,000/min per IPv6 /48; network-wide trigger 240,000/min.
- Batch: ≤50 calls, ≤5 of them eth_getLogs/eth_getBlockReceipts. Logs: 10,000 blocks/query (5,000,000 with contract + indexed topic); ≤10,000 logs.
- Tx size 8 KiB; gas limit 32,000,000/tx.
- Per account: 10/min, 1,500/day, 4 in flight. Per connection: 20/min, 6,000/day, 60 attempts/min.
- Per network: IPv6 /48 200/min & 30,000/day; IPv4 /24 or IPv6 /32 60,000/day.
- Lanes/min (all users): Trades 200; Money leaving 60; Approvals & cancels 120; Montra's other calls 60; Low-value 40.
- Gas budget: per day, ≤1/8 per hour (no figure). Inbox-wait pause: 3 minutes.
- Inclusion "Usually within 30 seconds". Min withdrawal 0.001 HYPE. Finality 483,840 HyperEVM blocks ("about 5.5 days"); withdrawal ≈6 days.
