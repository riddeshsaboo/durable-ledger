const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
    },
  });
}

async function hmacSha256Hex(keyText, messageText) {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(keyText),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    encoder.encode(messageText)
  );
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "POST" && path === "/apply") {
      const body = await request.json();
      const runId = String(body.run_id);
      const key = String(body.key);
      const account = String(body.op.account);
      const delta = Number(body.op.delta);

      // Atomically claim (run_id, key) once. Duplicate or tampered retries do nothing.
      const claim = await env.DB.prepare(
        "INSERT OR IGNORE INTO ops (run_id, op_key, account) VALUES (?, ?, ?)"
      )
        .bind(runId, key, account)
        .run();

      const applied = (claim.meta?.changes ?? 0) === 1;

      if (applied) {
        const updated = await env.DB.prepare(
          `INSERT INTO balances (run_id, account, balance)
           VALUES (?, ?, ?)
           ON CONFLICT(run_id, account) DO UPDATE SET balance = balance + excluded.balance
           RETURNING balance`
        )
          .bind(runId, account, delta)
          .first();

        return jsonResponse({ balance: updated.balance, applied: true });
      }

      // Key was already seen: ignore incoming body and look up the original account.
      const original = await env.DB.prepare(
        "SELECT account FROM ops WHERE run_id = ? AND op_key = ?"
      )
        .bind(runId, key)
        .first();

      const bal = await env.DB.prepare(
        "SELECT balance FROM balances WHERE run_id = ? AND account = ?"
      )
        .bind(runId, original.account)
        .first();

      return jsonResponse({ balance: bal ? bal.balance : 0, applied: false });
    }

    if (request.method === "GET" && path === "/state") {
      const runId = url.searchParams.get("run_id") ?? "";
      const { results } = await env.DB.prepare(
        "SELECT account, balance FROM balances WHERE run_id = ?"
      )
        .bind(runId)
        .all();

      const balances = {};
      for (const row of results) {
        balances[row.account] = row.balance;
      }
      return jsonResponse({ balances });
    }

    if (request.method === "GET" && path === "/attest") {
      const nonce = url.searchParams.get("nonce") ?? "";
      if (!env.ATTEST_KEY) {
        return jsonResponse({ error: "ATTEST_KEY is not set" }, 500);
      }
      const proof = await hmacSha256Hex(env.ATTEST_KEY, nonce);
      return jsonResponse({ proof });
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
};

