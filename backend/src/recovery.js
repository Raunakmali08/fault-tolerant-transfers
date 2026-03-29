const { pool } = require("./db");

async function addHistory(paymentId, action, status, note) {
  await pool.query(
    `INSERT INTO payment_history (payment_id, action, status, note)
     VALUES ($1, $2, $3, $4)`,
    [paymentId, action, status, note]
  );
}

async function runRecoveryWorker() {
  const { rows: pendingPayments } = await pool.query(
    `SELECT id
     FROM payments
     WHERE status = 'pending'
     ORDER BY id ASC`
  );

  for (const payment of pendingPayments) {
    await pool.query(
      `UPDATE payments
       SET status = 'failed',
           failure_reason = 'Recovered on startup: transaction never committed.'
       WHERE id = $1`,
      [payment.id]
    );

    await addHistory(
      payment.id,
      "recovery",
      "failed",
      "Startup recovery marked this payment as failed because it was left pending."
    );
  }

  return pendingPayments.length;
}

module.exports = {
  runRecoveryWorker,
  addHistory
};
