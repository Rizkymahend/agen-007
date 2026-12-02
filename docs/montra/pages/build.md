URL: https://montraxyz.com/docs/build (also https://montraxyz.com/docs/build.md)
Fetched: 2026-12-01 ~23:46 UTC via WebFetch. HTML: HTTP 200, 60,216 chars (tool saw first 39,959 verbatim).
build.md: HTTP 200, text/markdown, 42,122 chars, complete (to WebFetch; 403 to Node). NOT verbatim; see README.md.

Title "Build on Montra". Quotes: "Montra pools are standard Uniswap v4 pools with the Montra hook attached";
"A Montra token has no bonding curve, and nothing migrates."

## Registry

- Address (verbatim): `const registry = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7"`
- "`get(bytes32 key) returns (address)` takes the key's ASCII right-padded to 32 bytes" (viem `stringToHex(key, { size: 32 })`,
  cast `--format-bytes32-string`). Sample: `const name = (s: string) => stringToHex(s, { size: 32 });` `args: [name("lens")]`.
  "answers zero for a key not set." MONTRA token: `get("montra")`.
- Keys: factory, router, lens, quoteRegistry, protocolVault, feeMarket, routeFiller, buybackFiller, poolManager, custodian,
  universalRouter, permit2, quoter, gatewayRouter.
- Trusting a pool: registry `hooks()`, `isKnownHook(hook)`. Hook address: "this one's low 14 bits are 0x38EC". PoolKey `fee` `0x800000` (dynamic), `tickSpacing` `200`.
- Events: `AddressSet(key, previous, current)`, `HookAdded`, `ModuleSetPublished`.

## Reading / quoting (signatures verbatim)

- Lens `tokenView(address token) view returns (PoolView)`; `graduationProgress(address hook, bytes32 poolId)`; `feeBreakdown(hook, poolId)`; `poolView(hook, poolId)`; `seedPreview(factory, configId, supply)`
- Hook `poolKey(bytes32 poolId)`, `poolConfig(poolId)`; `currentBuyFeeRate(poolId)`
- Router `quoteExactIn(PoolKey key, bool zeroForOne, uint128 amountIn) returns (uint256)`
- Router `swapExactIn((PoolKey key, bool zeroForOne, uint128 amountIn, uint128 minAmountOut, address recipient, uint256 deadline) s) payable returns (uint256 amountOut)`
- Universal Router `execute(bytes commands, bytes[] inputs, uint256 deadline) payable`; Permit2 `approve(address token, address spender, uint160 amount, uint48 expiration)`,
  `allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)`; V4Quoter `quoteExactInputSingle/OutputSingle/Input/Output`.
- UR command bytes: V4_SWAP 0x10, SWEEP 0x04; v4 actions SWAP_EXACT_IN_SINGLE 0x06, SWAP_EXACT_IN 0x07, SWAP_EXACT_OUT_SINGLE 0x08, SWAP_EXACT_OUT 0x09, SETTLE_ALL 0x0c, TAKE_ALL 0x0f.
- Samples: slippage 1% (`* 99n / 100n`), 2% (`* 102n / 100n`); deadline 300 s; Permit2 approval 3600 s.
- Graduation: "16.8× the opening price"; progress 0–10,000 bps; <5,000 new, ≥5,000 about to graduate.

## Errors (verbatim, with selectors)

UnexpectedRevert(bytes reason) 0xc47bc67c · UnexpectedRevertBytes(bytes revertData) 0x6190b2b0 ·
WrappedError(address target, bytes4 selector, bytes reason, bytes details) 0x90bfb865 · HookCallFailed() 0xa9e35b2f · SafeCastOverflow() 0x93dafdf1.
Also: PartialFillRejected, Expired, ZeroAddress, InvalidRecipient, IncorrectValue, TooLittleReceived, AllowanceExpired, InsufficientAllowance,
V4TooLittleReceived, V4TooMuchRequested, TransactionDeadlinePassed, InvalidHopPriceLength, V4TooLittleReceivedPerHop(Single), V4TooMuchRequestedPerHop(Single).

## Launching

- `LaunchFactory.launch(LaunchParams p) payable returns (address token, PoolId poolId)` — selector 0x579ba2d5 (reference page); ABI types poolId as bytes32.
  "`LaunchParams` has twelve fields": name string, symbol string, metadataURI string, profile Profile, configId uint256, supply uint256, salt bytes32,
  feeRecipients address[], feeShares uint16[], firstBuyAmount uint256, firstBuyMinOut uint256, permit Permit.
- Also `getConfig(id)`, `configCount()`, `getModuleSet(moduleSetId)`, `launchFee()`. Metadata POST https://api.montraxyz.com/api/metadata/image (2 MB; 20/h) and /api/metadata (30/h).

## Which fee to show (verbatim)

- exact-in buy `fee = amountIn × h / 1e6`; exact-out buy `fee = quoteIn × h / (1e6 − h)`; exact-in sell `fee = quoteOut × h / 1e6`; exact-out sell `fee = amountOut × h / (1e6 − h)`.
- Show `LaunchLens.feeBreakdown(hook, poolId).total`. "Never show `Swap.fee` or slot0's LP fee" (rest NOT SEEN).

## Rules a pool keeps (quotes)

- Partial fills "Refused: a swap must fill the whole amount it names" (PartialFillRejected). Sale past opening → PastOpening. Donations "Refused (`DonationsLocked`)".
- "Anyone may add; removals have no hook callback and always work." Fee now `poolConfig(poolId).totalFeePips` "which only ever falls".
- hookData: "No tier of the menu reads it. Send empty bytes." Anti-snipe: buys pay `earlyBuyFeeStartPips` → total; "a sale never pays it".
- Gas "about 140-250k for a buy and 140-210k for a sell through LaunchRouter". "**The LP fee is experimental.**"

ABI links: /docs/abis.json, /docs/abis/<Contract>.json (14 files), /docs/abis/events.json.
