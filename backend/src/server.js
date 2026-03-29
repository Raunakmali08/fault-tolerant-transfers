require("dotenv").config();
require("express-async-errors");

const cors = require("cors");
const express = require("express");
const { pool, initializeDatabase } = require("./db");
const { addHistory, runRecoveryWorker } = require("./recovery");

const app = express();
const port = Number(process.env.PORT || 3000);

let failNextPayment = false;

app.use(cors());
app.use(express.json());

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderHtmlTable(title, rows) {
  if (!rows.length) {
    return `<section><h2>${escapeHtml(title)}</h2><p>No rows found.</p></section>`;
  }

  const headers = Object.keys(rows[0])
    .map((column) => `<th>${escapeHtml(column)}</th>`)
    .join("");

  const body = rows
    .map((row) => {
      const cells = Object.values(row)
        .map((value) => `<td>${escapeHtml(value ?? "")}</td>`)
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  return `
    <section>
      <h2>${escapeHtml(title)}</h2>
      <div class="table-wrap">
        <table>
          <thead><tr>${headers}</tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </section>
  `;
}

async function ensureDemoAccounts() {
  const { rows } = await pool.query(`SELECT id, account_number FROM accounts ORDER BY id ASC`);

  if (rows.length === 0) {
    await pool.query(
      `INSERT INTO accounts (account_number, owner_name, balance)
       VALUES ('48273195', 'Alice', 1000.00), ('73190428', 'Bob', 250.00)`
    );
    return;
  }

  if (rows[0] && !rows[0].account_number) {
    await pool.query(`UPDATE accounts SET account_number = '48273195' WHERE id = $1`, [rows[0].id]);
  }

  if (rows[1] && !rows[1].account_number) {
    await pool.query(`UPDATE accounts SET account_number = '73190428' WHERE id = $1`, [rows[1].id]);
  }
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/accounts", async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id, account_number, owner_name, balance, created_at
     FROM accounts
     ORDER BY id ASC`
  );

  res.json(rows);
});

app.get("/api/payments", async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT
       p.id,
       p.payment_ref,
       p.sender_id,
       sender.account_number AS sender_account_number,
       p.receiver_id,
       receiver.account_number AS receiver_account_number,
       p.amount,
       p.status,
       p.created_at,
       p.completed_at,
       p.failure_reason
     FROM payments p
     JOIN accounts sender ON sender.id = p.sender_id
     JOIN accounts receiver ON receiver.id = p.receiver_id
     ORDER BY id DESC`
  );

  res.json(rows);
});

app.get("/api/payments/:id/history", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, action, status, note, created_at
     FROM payment_history
     WHERE payment_id = $1
     ORDER BY id ASC`,
    [req.params.id]
  );

  res.json(rows);
});

app.get("/api/database", async (_req, res) => {
  const [accounts, payments, history] = await Promise.all([
    pool.query(
      `SELECT id, account_number, owner_name, balance, created_at
       FROM accounts
       ORDER BY id ASC`
    ),
    pool.query(
      `SELECT id, payment_ref, sender_id, receiver_id, amount, status, created_at, completed_at, failure_reason
       FROM payments
       ORDER BY id DESC`
    ),
    pool.query(
      `SELECT id, payment_id, action, status, note, created_at
       FROM payment_history
       ORDER BY id DESC`
    )
  ]);

  res.json({
    tables: {
      accounts: accounts.rows,
      payments: payments.rows,
      payment_history: history.rows
    }
  });
});

app.get("/database", async (_req, res) => {
  const [accounts, payments, history] = await Promise.all([
    pool.query(
      `SELECT id, account_number, owner_name, balance, created_at
       FROM accounts
       ORDER BY id ASC`
    ),
    pool.query(
      `SELECT id, payment_ref, sender_id, receiver_id, amount, status, created_at, completed_at, failure_reason
       FROM payments
       ORDER BY id DESC`
    ),
    pool.query(
      `SELECT id, payment_id, action, status, note, created_at
       FROM payment_history
       ORDER BY id DESC`
    )
  ]);

  res.type("html").send(`
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Payment Demo Database</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 24px; background: #f7f9fc; color: #1d2733; }
          h1 { margin-bottom: 8px; }
          section { background: white; border: 1px solid #d8e1eb; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
          .table-wrap { overflow-x: auto; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #d8e1eb; padding: 8px; text-align: left; vertical-align: top; }
          th { background: #eef4fb; }
          a { color: #0d6efd; text-decoration: none; }
        </style>
      </head>
      <body>
        <h1>Payment Demo Database</h1>
        <p>Direct backend view of PostgreSQL table data.</p>
        <p><a href="/api/health">Health</a> | <a href="/api/database">Raw JSON</a></p>
        ${renderHtmlTable("accounts", accounts.rows)}
        ${renderHtmlTable("payments", payments.rows)}
        ${renderHtmlTable("payment_history", history.rows)}
      </body>
    </html>
  `);
});

app.post("/api/demo/reset", async (_req, res) => {
  await pool.query("TRUNCATE TABLE payment_history, payments, accounts RESTART IDENTITY");
  await ensureDemoAccounts();

  res.json({ message: "Demo reset complete. Alice and Bob are ready." });
});

app.post("/api/demo/fail-next-payment", async (_req, res) => {
  failNextPayment = true;
  res.json({ message: "The next payment will fail after the debit step to demonstrate rollback." });
});

app.post("/api/payments", async (req, res) => {
  const {
    sender_id: senderId,
    receiver_id: receiverId,
    sender_account_number: senderAccountNumber,
    receiver_account_number: receiverAccountNumber,
    amount,
    payment_ref: paymentRef
  } = req.body;

  if ((!senderId && !senderAccountNumber) || (!receiverId && !receiverAccountNumber) || amount === undefined) {
    return res
      .status(400)
      .json({ error: "sender and receiver account details plus amount are required" });
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({ error: "amount must be greater than 0" });
  }

  const ref = paymentRef || `payment-${Date.now()}`;

  let resolvedSenderId = senderId;
  let resolvedReceiverId = receiverId;

  if (!resolvedSenderId || !resolvedReceiverId) {
    const { rows: accountMatches } = await pool.query(
      `SELECT id, account_number
       FROM accounts
       WHERE account_number = ANY($1::varchar[])`,
      [[senderAccountNumber, receiverAccountNumber]]
    );

    const senderMatch = accountMatches.find((account) => account.account_number === senderAccountNumber);
    const receiverMatch = accountMatches.find((account) => account.account_number === receiverAccountNumber);

    if (!senderMatch || !receiverMatch) {
      return res.status(404).json({ error: "Sender or receiver account number not found" });
    }

    resolvedSenderId = senderMatch.id;
    resolvedReceiverId = receiverMatch.id;
  }

  const { rows: existingPayments } = await pool.query(
    `SELECT id, payment_ref, sender_id, receiver_id, amount, status, created_at, completed_at, failure_reason
     FROM payments
     WHERE payment_ref = $1`,
    [ref]
  );

  if (existingPayments.length > 0) {
    return res.json({
      payment: existingPayments[0],
      duplicate: true
    });
  }

  const {
    rows: [payment]
  } = await pool.query(
    `INSERT INTO payments (payment_ref, sender_id, receiver_id, amount, status)
     VALUES ($1, $2, $3, $4, 'pending')
     RETURNING id, payment_ref, sender_id, receiver_id, amount, status, created_at, completed_at, failure_reason`,
    [ref, resolvedSenderId, resolvedReceiverId, parsedAmount]
  );

  await addHistory(payment.id, "payment_created", "pending", "Payment request stored before transaction processing.");

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: accounts } = await client.query(
      `SELECT id, balance
       FROM accounts
       WHERE id = ANY($1::bigint[])
       FOR UPDATE`,
      [[resolvedSenderId, resolvedReceiverId]]
    );

    if (accounts.length !== 2) {
      throw Object.assign(new Error("Sender or receiver account not found"), { statusCode: 404 });
    }

    const sender = accounts.find((account) => Number(account.id) === Number(resolvedSenderId));
    if (!sender || Number(sender.balance) < parsedAmount) {
      throw Object.assign(new Error("Insufficient balance"), { statusCode: 400 });
    }

    await client.query(
       `UPDATE accounts
       SET balance = balance - $1
        WHERE id = $2`,
      [parsedAmount, resolvedSenderId]
    );

    if (failNextPayment) {
      failNextPayment = false;
      throw Object.assign(new Error("Simulated interruption after debit"), { statusCode: 500 });
    }

    await client.query(
       `UPDATE accounts
        SET balance = balance + $1
        WHERE id = $2`,
      [parsedAmount, resolvedReceiverId]
    );

    await client.query(
      `UPDATE payments
       SET status = 'completed',
           completed_at = NOW()
       WHERE id = $1`,
      [payment.id]
    );

    await client.query("COMMIT");

    await addHistory(payment.id, "payment_completed", "completed", "Payment committed successfully.");

    const { rows: latestPayment } = await pool.query(
      `SELECT id, payment_ref, sender_id, receiver_id, amount, status, created_at, completed_at, failure_reason
       FROM payments
       WHERE id = $1`,
      [payment.id]
    );

    return res.status(201).json({ payment: latestPayment[0] });
  } catch (error) {
    await client.query("ROLLBACK");

    await pool.query(
      `UPDATE payments
       SET status = 'failed',
           failure_reason = $2
       WHERE id = $1`,
      [payment.id, error.message]
    );

    await addHistory(payment.id, "payment_failed", "failed", error.message);

    return res.status(error.statusCode || 500).json({
      error: error.message,
      payment_id: payment.id
    });
  } finally {
    client.release();
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "Internal server error" });
});

async function start() {
  await initializeDatabase();
  await ensureDemoAccounts();
  const recovered = await runRecoveryWorker();

  app.listen(port, () => {
    console.log(`Backend running on port ${port}`);
    console.log(`Recovery worker processed ${recovered} pending payments`);
  });
}

start().catch((error) => {
  console.error("Failed to start backend", error);
  process.exit(1);
});
