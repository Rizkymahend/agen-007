# abis/ — no JSON ABI saved

Every official ABI URL (/docs/abis.json, /docs/abis/events.json, /docs/abis/<Contract>.json × 14) returned HTTP 403
(Vercel firewall, `x-vercel-mitigated: deny`) to the scripted download on 2026-12-01 23:47 UTC. See ../fetch-log.json.
The WebFetch tool could read LaunchpadRegistry.json (HTTP 200, 3,529 chars), but it cannot reproduce JSON verbatim.
So no `*.json` ABI is saved here (rule: no ABI from memory, no reconstruction).

`*.signatures.txt` = signatures as written in the docs pages, or as listed by the fetch tool from the ABI file (source on each line).
abis.json `from` field (reported): "elysium-launchpad-contract 971ade7, out/ by scripts/pull-abis.mjs; do not edit".
To get the real JSON: download in a browser from https://montraxyz.com/docs/abis/<Contract>.json and diff against these lists.
