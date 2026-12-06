CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(160) UNIQUE NOT NULL,
  country VARCHAR(80) NOT NULL,
  currency VARCHAR(10) DEFAULT 'USD',
  password_hash TEXT NOT NULL,
  deposit_balance NUMERIC(14,2) DEFAULT 0.00,
  profit_balance NUMERIC(14,2) DEFAULT 0.00,
  demo_balance NUMERIC(14,2) DEFAULT 100000.00,
  kyc_status VARCHAR(30) DEFAULT 'Not Verified',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trades (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  account_type VARCHAR(10) NOT NULL,
  symbol VARCHAR(20) NOT NULL,
  side VARCHAR(10) NOT NULL,
  amount_usd NUMERIC(14,2) NOT NULL,
  execution_price NUMERIC(14,4) NOT NULL,
  units NUMERIC(18,8) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copy_subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  strategist_id VARCHAR(60) NOT NULL,
  strategist_name VARCHAR(100) NOT NULL,
  allocated_usd NUMERIC(14,2) DEFAULT 1000.00,
  active BOOLEAN DEFAULT TRUE,
  UNIQUE(user_id, strategist_id)
);

CREATE TABLE IF NOT EXISTS deposits (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL,
  method VARCHAR(80) NOT NULL,
  status VARCHAR(30) DEFAULT 'Pending',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kyc_submissions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  document_type VARCHAR(80) NOT NULL,
  document_number VARCHAR(80) NOT NULL,
  file_path TEXT NOT NULL,
  status VARCHAR(30) DEFAULT 'Pending',
  created_at TIMESTAMP DEFAULT NOW()
);
