CREATE TABLE IF NOT EXISTS ops (
  run_id TEXT NOT NULL,
  op_key TEXT NOT NULL,
  account TEXT NOT NULL,
  PRIMARY KEY (run_id, op_key)
);

CREATE TABLE IF NOT EXISTS balances (
  run_id TEXT NOT NULL,
  account TEXT NOT NULL,
  balance REAL NOT NULL,
  PRIMARY KEY (run_id, account)
);

