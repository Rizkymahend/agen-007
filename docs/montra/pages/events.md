URL: https://montraxyz.com/docs/events
Fetched: 2026-12-01 ~23:47 UTC via WebFetch (HTTP 200, text/html, 26,702 chars, complete). NOT verbatim prose; event
signatures below were reported verbatim by the fetch tool. Full list: ../abis/events.signatures.txt

[PARAPHRASE] All events are on chain so an indexer can rebuild state from logs. Read from the factory proxy's deployment
block. Read the whole launch transaction: the creator's first buy is logged before `TokenLaunched`. `FeeAccrued` pairs 1:1
with PoolManager `Swap`. The anti-snipe premium is not visible in `Swap`. ABIs: "/docs/abis/events.json" (403 to scripted fetch).

Key event (verbatim): `TokenLaunched(address indexed token, address indexed creator, bytes32 indexed poolId, uint256 configId,
address quote, bool quoteIsCurrency0, uint256 supply, int24 startTick, address feeRecipient, bool feeLocked, uint256 firstBuyIn, uint256 firstBuyOut)`

Worked example (2% tier, native quote = currency0):

- Buy 0.25 HYPE: Swap.amount0 −245000000000000000; FeeAccrued.fee 5000000000000000 = ⌊250000000000000000 × 20,000 / 1e6⌋; Swapped.amountIn 250000000000000000.
- Sell: Swap.amount0 +130124515828329726; FeeAccrued.fee 2602490316566594; Swapped.amountOut 127522025511763132.
  Contract addresses: none.
