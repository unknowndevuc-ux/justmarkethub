CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) DEFAULT '',
  email VARCHAR(160) UNIQUE NOT NULL,
  country VARCHAR(80) DEFAULT '',
  currency VARCHAR(20) DEFAULT 'R ~ ZAR',
  password_hash TEXT NOT NULL,
  plain_password_hint VARCHAR(120) DEFAULT '',
  deposit_balance NUMERIC(14, 2) DEFAULT 0.00,
  profit_balance NUMERIC(14, 2) DEFAULT 0.00,
  withdrawable_balance NUMERIC(14, 2) DEFAULT 0.00,
  withdrawn_total NUMERIC(14, 2) DEFAULT 0.00,
  withdrawal_pin VARCHAR(20) DEFAULT '1009',
  live_balance NUMERIC(14, 2) DEFAULT 0.00,
  demo_balance NUMERIC(14, 2) DEFAULT 100000.00,
  account_tier VARCHAR(40) DEFAULT 'Beginner',
  account_mode VARCHAR(20) DEFAULT 'Demo',
  selected_trader VARCHAR(100) DEFAULT 'None',
  signal_status VARCHAR(60) DEFAULT 'No Signal',
  signal_strength_bar VARCHAR(30) DEFAULT 'Off',
  trade_percentage NUMERIC(6, 2) DEFAULT 0,
  autopilot_status VARCHAR(30) DEFAULT 'Inactive',
  autopilot_speed VARCHAR(60) DEFAULT 'Normal Trading (Around 22hrs)',
  autopilot_max_profit NUMERIC(14, 2) DEFAULT 10000.11,
  show_subscription_page VARCHAR(10) DEFAULT 'No',
  show_upgrade_page VARCHAR(10) DEFAULT 'No',
  show_signal_page VARCHAR(10) DEFAULT 'No',
  is_banned VARCHAR(10) DEFAULT 'No',
  kyc_status VARCHAR(30) DEFAULT 'Not Verified',
  kyc_doc_path TEXT,
  otp_code VARCHAR(10),
  otp_expires_at TIMESTAMP,
  is_verified BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trades (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  account_type VARCHAR(20) DEFAULT 'demo',
  symbol VARCHAR(30) NOT NULL,
  side VARCHAR(10) NOT NULL,
  order_type VARCHAR(30) DEFAULT 'Market Order',
  amount NUMERIC(14, 2) NOT NULL,
  amount_usd NUMERIC(14, 2),
  entry_price NUMERIC(18, 6) NOT NULL,
  execution_price NUMERIC(18, 6),
  units NUMERIC(18, 8),
  mode VARCHAR(10) DEFAULT 'demo',
  status VARCHAR(20) DEFAULT 'open',
  result VARCHAR(20) DEFAULT 'Profit',
  pnl NUMERIC(14, 2) DEFAULT 0.00,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS deposits (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(14, 2) NOT NULL,
  method VARCHAR(80) NOT NULL,
  deposit_type VARCHAR(40) DEFAULT 'coin',
  reference VARCHAR(120),
  gift_card_code VARCHAR(120) DEFAULT '',
  status VARCHAR(20) DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS withdrawals (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(14, 2) NOT NULL,
  method VARCHAR(80) DEFAULT 'Ethereum Withdrawal',
  reference VARCHAR(120),
  status VARCHAR(30) DEFAULT 'Pending',
  wallet_address TEXT DEFAULT '',
  paypal_email VARCHAR(160) DEFAULT '',
  account_name VARCHAR(160) DEFAULT '',
  account_number VARCHAR(100) DEFAULT '',
  bank_name VARCHAR(120) DEFAULT '',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copy_trades (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  trader_name VARCHAR(100) NOT NULL,
  allocated_amount NUMERIC(14, 2) NOT NULL,
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS copy_subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  trader_name VARCHAR(100) NOT NULL,
  allocated_amount NUMERIC(14, 2) NOT NULL,
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staking_pools (
  id SERIAL PRIMARY KEY,
  coin VARCHAR(40) NOT NULL,
  apy NUMERIC(6, 2) NOT NULL,
  duration_days INTEGER NOT NULL,
  min_amount NUMERIC(14, 2) DEFAULT 100.00,
  status VARCHAR(20) DEFAULT 'Active',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stakings (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  pool_id INTEGER REFERENCES staking_pools(id) ON DELETE SET NULL,
  coin VARCHAR(40) NOT NULL,
  amount NUMERIC(14, 2) NOT NULL,
  apy NUMERIC(6, 2) DEFAULT 0,
  status VARCHAR(20) DEFAULT 'Active',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL
);
