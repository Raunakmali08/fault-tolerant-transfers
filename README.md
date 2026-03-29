# Simple Payment Demo

This project is a clean presentation demo that shows how a payment system can avoid losing money when a transaction fails or the backend is interrupted.

## Project Structure

- `frontend/`
  A simple client payment interface where the user can enter sender account number, receiver account number, and amount to make a payment.
- `backend/`
  A Node.js + Express backend that stores payment records in PostgreSQL and uses rollback to recover safely from failed or interrupted transactions.
- `database`
  PostgreSQL stores account data, payment records, and payment history used to explain recovery.

## What This Demo Shows

- a user can make a payment from one account to another
- the backend stores the payment request in the database
- if the transaction fails during processing, PostgreSQL rolls it back
- balances stay correct and no partial money movement is committed
- payment history is stored for explanation and recovery tracking

## Demo Accounts

The backend creates two default demo accounts automatically:

- Alice: `48273195`
- Bob: `73190428`

## Run The Backend

```bash
cd ~/fault-tolerant-transfers/backend
docker-compose up -d --build
```

Backend URLs:

- Health: `http://localhost:7000/api/health`
- Database page: `http://localhost:7000/database`
- Raw database JSON: `http://localhost:7000/api/database`

## Run The Frontend

```bash
cd ~/fault-tolerant-transfers/frontend
npm start
```

Frontend URL:

- `http://localhost:4173`

## Run Everything At Once

From the project root:

```bash
cd ~/fault-tolerant-transfers
docker-compose up -d --build
```

Project URLs:

- Frontend: `http://localhost:4173`
- Backend Health: `http://localhost:7000/api/health`
- Backend Database Page: `http://localhost:7000/database`
- Adminer: `http://localhost:8081`
- PostgreSQL Host Port: `localhost:5433`

## Demo Flow For Presentation

1. Open the frontend at `http://localhost:4173`
2. Show the default sender account in the Account Center
3. Make a normal payment from Alice to Bob
4. Show the payment list update
5. Click `Simulate Failure`
6. Make another payment
7. Show that the payment fails safely and balances remain correct
8. Download the transaction PDF if you want to show a report
9. Open `http://localhost:7000/database` to show the PostgreSQL-backed records directly from the backend

## Notes

- frontend is intentionally simple and does not require `npm install`
- backend uses Docker Compose to start both Express and PostgreSQL
- account numbers are user-facing, while internal numeric IDs stay inside the database
