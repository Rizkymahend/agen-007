# pages/ — what these files are (read first)

These are NOT byte-verbatim copies. A verbatim save was not possible on 2026-12-02 (Asia/Jakarta, UTC+7):

- Direct scripted GET from this machine (Node fetch, `fetch-docs.mjs`) → HTTP 403 from Vercel's firewall
  (`x-vercel-mitigated: deny`, `server: Vercel`) for every docs `.md`, `/llms.txt`, `/llms-full.txt` and every
  `/docs/abis/*.json`. Raw log: `../fetch-log.json`. An earlier shell `curl` download was denied by the local
  permission policy. Not bypassed (no UA spoofing).
- The pages were then read through the Claude Code WebFetch agent (HTTP 200, server-rendered HTML). That tool
  allows only short verbatim quotes (≤125 chars) and summarises the rest.

Legend inside each file: text in `backticks`/"quotes" = verbatim as reported by the fetch tool;
[PARAPHRASE] = the tool's paraphrase; NOT SEEN = not visible to the tool. Fetch time: 2026-12-01 ~23:45–23:55 UTC.
To get real verbatim copies: open the pages in a normal browser and save them, or ask Montra to allow-list the client.
