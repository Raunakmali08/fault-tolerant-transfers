const { Pool } = require("pg");

const connectionString =
  process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/payment_demo";

const pool = new Pool({ connectionString });

const schemaSql = `
CREATE TABLE IF NOT EXISTS accounts (
  id BIGSERIAL PRIMARY KEY,
  account_number VARCHAR(8) NOT NULL UNIQUE,
  owner_name VARCHAR(255) NOT NULL,
  balance DECIMAL(15,2) NOT NULL CHECK (balance >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  payment_ref VARCHAR(255) NOT NULL UNIQUE,
  sender_id BIGINT NOT NULL,
  receiver_id BIGINT NOT NULL,
  amount DECIMAL(15,2) NOT NULL CHECK (amount > 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  failure_reason TEXT
);

CREATE TABLE IF NOT EXISTS payment_history (
  id BIGSERIAL PRIMARY KEY,
  payment_id BIGINT NOT NULL,
  action VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE accounts
ADD COLUMN IF NOT EXISTS account_number VARCHAR(8);
`;

async function initializeDatabase() {
  await pool.query(schemaSql);
}

module.exports = {
  pool,
  initializeDatabase
};
