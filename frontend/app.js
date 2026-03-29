const apiBase = "http://localhost:7000";

const accountCenterEl = document.getElementById("accountCenter");
const paymentsEl = document.getElementById("payments");
const messageEl = document.getElementById("message");

const senderIdEl = document.getElementById("senderId");
const receiverIdEl = document.getElementById("receiverId");
const amountEl = document.getElementById("amount");

function nextRef() {
  return `payment-${Date.now()}`;
}

function setMessage(type, text) {
  messageEl.className = `message ${type}`;
  messageEl.textContent = text;
}

async function request(path, options = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options
  });

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }

  return payload;
}

function renderAccounts(accounts) {
  accountCenterEl.innerHTML = "";

  const sender = accounts[0];

  if (!sender) {
    accountCenterEl.innerHTML = '<p class="muted">No account data available.</p>';
    return;
  }

  const div = document.createElement("div");
  div.className = "item";
  div.innerHTML = `
    <strong>${sender.owner_name}</strong><br />
    Account Number: ${sender.account_number}<br />
    Balance: $${sender.balance}<br />
    Created: ${new Date(sender.created_at).toLocaleString()}
  `;
  accountCenterEl.appendChild(div);

  if (accounts.length >= 2) {
    senderIdEl.value = accounts[0].account_number;
    receiverIdEl.value = accounts[1].account_number;
  }
}

function renderPayments(payments) {
  paymentsEl.innerHTML = "";

  payments.forEach((payment) => {
    const item = document.createElement("div");
    item.className = "item";
    item.innerHTML = `
      <strong>Payment #${payment.id}</strong><br />
      ${payment.sender_account_number} -> ${payment.receiver_account_number} | $${payment.amount}<br />
      Status: ${payment.status}
    `;
    paymentsEl.appendChild(item);
  });

  if (payments.length === 0) {
    paymentsEl.innerHTML = '<p class="muted">No payments yet.</p>';
  }
}

async function refreshAll() {
  const [accounts, payments] = await Promise.all([
    request("/api/accounts"),
    request("/api/payments")
  ]);

  renderAccounts(accounts);
  renderPayments(payments);
}

async function downloadTransactionsPdf() {
  const payments = await request("/api/payments");
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  doc.setFontSize(16);
  doc.text("Transaction Report", 14, 18);
  doc.setFontSize(11);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 28);

  let y = 40;
  if (payments.length === 0) {
    doc.text("No transactions available.", 14, y);
  } else {
    payments.forEach((payment, index) => {
      const lines = [
        `${index + 1}. Payment #${payment.id}`,
        `   Sender Account Number: ${payment.sender_account_number || payment.sender_id}`,
        `   Receiver Account Number: ${payment.receiver_account_number || payment.receiver_id}`,
        `   Amount: $${payment.amount}`,
        `   Status: ${payment.status}`,
        `   Created: ${new Date(payment.created_at).toLocaleString()}`
      ];

      lines.forEach((line) => {
        if (y > 270) {
          doc.addPage();
          y = 20;
        }
        doc.text(line, 14, y);
        y += 8;
      });

      y += 4;
    });
  }

  doc.save("transactions.pdf");
}

document.getElementById("refreshButton").addEventListener("click", async () => {
  try {
    await refreshAll();
    setMessage("info", "Data refreshed.");
  } catch (error) {
    setMessage("error", "Backend is unavailable. The payment server may be down or restarting.");
  }
});

document.getElementById("failButton").addEventListener("click", async () => {
  try {
    await request("/api/demo/fail-next-payment", { method: "POST" });
    setMessage("info", "The next payment will fail after debit so rollback can be demonstrated.");
  } catch (error) {
    setMessage("error", error.message);
  }
});

document.getElementById("downloadPdfButton").addEventListener("click", async () => {
  try {
    await downloadTransactionsPdf();
    setMessage("success", "Transaction PDF downloaded.");
  } catch (error) {
    setMessage("error", "Could not download transaction PDF.");
  }
});

document.getElementById("paymentForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  try {
    const payload = await request("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        sender_account_number: senderIdEl.value,
        receiver_account_number: receiverIdEl.value,
        amount: Number(amountEl.value)
      })
    });

    await refreshAll();
    setMessage("success", `Payment stored successfully with status: ${payload.payment.status}`);
  } catch (error) {
    await refreshAll().catch(() => {});
    setMessage(
      "error",
      `Payment failed safely. ${error.message}. This shows the system can reject or roll back without losing money.`
    );
  }
});

async function boot() {
  try {
    await request("/api/demo/reset", { method: "POST" });
    await refreshAll();
    setMessage("info", "Demo loaded. Alice and Bob are ready for payment testing.");
  } catch (error) {
    setMessage("error", "Could not connect to backend. Start the backend first on port 7000.");
  }
}

boot();
