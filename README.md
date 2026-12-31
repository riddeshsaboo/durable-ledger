# Durable Ledger

An idempotent ledger API built on **Cloudflare Workers** and **Cloudflare D1** (SQLite). It applies credit and debit operations **exactly once** per `(run_id, key)` even when clients retry after crashes or resend a duplicate key with a tampered request body.

## How it works

- `ops` stores every seen `(run_id, op_key)` alongside its original `account`.
- `POST /apply` runs `INSERT OR IGNORE INTO ops` first. Because `(run_id, op_key)` is the primary key, SQLite atomically accepts only the first request (`meta.changes === 1`).
- Any repeated key (`meta.changes === 0`) ignores the incoming body—even if `account` or `delta` changed—and returns `applied: false` with the current balance of the **original** account.
- `ATTEST_KEY` is stored as a Cloudflare Worker secret (never committed to git) and used to sign nonces with HMAC-SHA256.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/apply` | Applies `{ "run_id", "key", "op": { "account", "delta" } }` once and returns `{ "balance", "applied" }`. |
| `GET` | `/state?run_id=...` | Returns `{ "balances": { "<account>": <balance> } }` for a run. |
| `GET` | `/attest?nonce=...` | Returns `{ "proof": "<hmac-sha256-hex>" }` signed with `ATTEST_KEY`. |

## Setup & deploy

```bash
npm install
npx wrangler login
npx wrangler d1 create ledger-db
# Put the printed database_id into wrangler.jsonc
npx wrangler d1 execute ledger-db --remote --file=./schema.sql
npx wrangler secret put ATTEST_KEY
npx wrangler deploy
```

## Quick verification

```bash
curl "<YOUR_URL>/attest?nonce=hello"

curl -X POST "<YOUR_URL>/apply" \
  -H "Content-Type: application/json" \
  -d '{"run_id":"test1","key":"k1","op":{"account":"ACC_B","delta":-15}}'

curl -X POST "<YOUR_URL>/apply" \
  -H "Content-Type: application/json" \
  -d '{"run_id":"test1","key":"k1","op":{"account":"ACC_A","delta":9999}}'

curl "<YOUR_URL>/state?run_id=test1"
```

