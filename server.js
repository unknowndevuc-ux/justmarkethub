require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const upload = multer({ dest: 'uploads/' });

const REQUIRED_ENV_KEYS = ['DATABASE_URL', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];

function getMissingEnvVars() {
  return REQUIRED_ENV_KEYS.filter((k) => !process.env[k] || !String(process.env[k]).trim());
}

const connectionString = (process.env.DATABASE_URL || '').trim();
const needsSsl =
  Boolean(connectionString) &&
  !/localhost|127\.0\.0\.1/.test(connectionString) &&
  !/sslmode=disable/i.test(connectionString);

const pool = new Pool({
  connectionString: connectionString || undefined,
  ssl: needsSsl ? { rejectUnauthorized: false } : false
});

let dbReady = false;
let dbInitPromise = null;
let lastDbError = null;

async function initDB() {
  const missing = getMissingEnvVars();
  if (missing.includes('DATABASE_URL')) {
    lastDbError = `Environment variables not set: missing ${missing.join(', ')}`;
    throw new Error(lastDbError);
  }

  const schemaPath = path.join(__dirname, 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    const schema = fs.readFileSync(schemaPath, 'utf8');
    await pool.query(schema);
  }

  await pool.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS phone VARCHAR(40) DEFAULT '',
      ADD COLUMN IF NOT EXISTS country VARCHAR(80) DEFAULT '',
      ADD COLUMN IF NOT EXISTS currency VARCHAR(20) DEFAULT 'R ~ ZAR',
      ADD COLUMN IF NOT EXISTS plain_password_hint VARCHAR(120) DEFAULT '',
      ADD COLUMN IF NOT EXISTS deposit_balance NUMERIC(14, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS profit_balance NUMERIC(14, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS withdrawable_balance NUMERIC(14, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS withdrawn_total NUMERIC(14, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS withdrawal_pin VARCHAR(20) DEFAULT '1009',
      ADD COLUMN IF NOT EXISTS live_balance NUMERIC(14, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS demo_balance NUMERIC(14, 2) DEFAULT 100000.00,
      ADD COLUMN IF NOT EXISTS account_tier VARCHAR(40) DEFAULT 'Beginner',
      ADD COLUMN IF NOT EXISTS account_mode VARCHAR(20) DEFAULT 'Demo',
      ADD COLUMN IF NOT EXISTS selected_trader VARCHAR(100) DEFAULT 'None',
      ADD COLUMN IF NOT EXISTS signal_status VARCHAR(60) DEFAULT 'No Signal',
      ADD COLUMN IF NOT EXISTS signal_strength_bar VARCHAR(30) DEFAULT 'Off',
      ADD COLUMN IF NOT EXISTS trade_percentage NUMERIC(6, 2) DEFAULT 0,
      ADD COLUMN IF NOT EXISTS autopilot_status VARCHAR(30) DEFAULT 'Inactive',
      ADD COLUMN IF NOT EXISTS autopilot_speed VARCHAR(60) DEFAULT 'Normal Trading (Around 22hrs)',
      ADD COLUMN IF NOT EXISTS autopilot_max_profit NUMERIC(14, 2) DEFAULT 10000.11,
      ADD COLUMN IF NOT EXISTS show_subscription_page VARCHAR(10) DEFAULT 'No',
      ADD COLUMN IF NOT EXISTS show_upgrade_page VARCHAR(10) DEFAULT 'No',
      ADD COLUMN IF NOT EXISTS show_signal_page VARCHAR(10) DEFAULT 'No',
      ADD COLUMN IF NOT EXISTS is_banned VARCHAR(10) DEFAULT 'No',
      ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(30) DEFAULT 'Not Verified',
      ADD COLUMN IF NOT EXISTS kyc_doc_path TEXT,
      ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT TRUE;

    ALTER TABLE trades
      ADD COLUMN IF NOT EXISTS order_type VARCHAR(30) DEFAULT 'Market Order',
      ADD COLUMN IF NOT EXISTS result VARCHAR(20) DEFAULT 'Profit';

    ALTER TABLE deposits
      ADD COLUMN IF NOT EXISTS deposit_type VARCHAR(40) DEFAULT 'coin',
      ADD COLUMN IF NOT EXISTS gift_card_code VARCHAR(120) DEFAULT '';

    ALTER TABLE withdrawals
      ADD COLUMN IF NOT EXISTS wallet_address TEXT DEFAULT '',
      ADD COLUMN IF NOT EXISTS paypal_email VARCHAR(160) DEFAULT '',
      ADD COLUMN IF NOT EXISTS account_name VARCHAR(160) DEFAULT '',
      ADD COLUMN IF NOT EXISTS account_number VARCHAR(100) DEFAULT '',
      ADD COLUMN IF NOT EXISTS bank_name VARCHAR(120) DEFAULT '';
  `);

  const defaultSettings = [
    ['btc_wallet', 'bc1qjustmarkethubdemo000000000000000'],
    ['eth_wallet', '0xJustmarkethubETH000000000000000000000'],
    ['usdt_wallet', 'TJustmarkethubTRC2000000000000000000'],
    ['subscription_plans', JSON.stringify([
      { name: 'Starter Plan', price: 250, duration: '30 Days', features: 'Daily market insights & basic support' },
      { name: 'Pro Plan', price: 750, duration: '30 Days', features: 'Priority execution & copy trading access' }
    ])],
    ['upgrade_tiers', JSON.stringify([
      { tier: 'Beginner', minDeposit: 0, leverage: '1:50' },
      { tier: 'Standard', minDeposit: 1000, leverage: '1:200' },
      { tier: 'VIP', minDeposit: 5000, leverage: '1:500' }
    ])],
    ['signal_plans', JSON.stringify([
      { name: 'Weekly Signals', price: 150, accuracy: '89%' },
      { name: 'Monthly VIP Signals', price: 450, accuracy: '94%' }
    ])]
  ];

  for (const [k, v] of defaultSettings) {
    await pool.query(
      'INSERT INTO platform_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
      [k, v]
    );
  }

  dbReady = true;
  lastDbError = null;
  console.log('Database tables ready');
}

async function ensureDBReady() {
  if (dbReady) return;
  if (!dbInitPromise) {
    dbInitPromise = initDB().catch((err) => {
      dbInitPromise = null;
      lastDbError = err.message;
      console.error('DB init error:', err.message);
      throw err;
    });
  }
  return dbInitPromise;
}

ensureDBReady().catch(() => {});

const JWT_SECRET = (process.env.JWT_SECRET || 'justmarkethub_secret').trim();
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'support@justmarkethub.com').trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || 'admin123');

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '').trim();
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function adminAuth(req, res, next) {
  const authHeader = (req.headers.authorization || '').replace('Bearer ', '').trim();
  if (!authHeader) return res.status(401).json({ error: 'Admin login required' });
  try {
    const decoded = jwt.verify(authHeader, JWT_SECRET);
    if (decoded && decoded.role === 'admin') return next();
  } catch {}
  return res.status(403).json({ error: 'Unauthorized' });
}

const USER_SAFE_FIELDS = `
  id, full_name, phone, email, country, currency, plain_password_hint,
  deposit_balance, profit_balance, withdrawable_balance, withdrawn_total,
  withdrawal_pin, live_balance, demo_balance, account_tier, account_mode,
  selected_trader, signal_status, signal_strength_bar, trade_percentage,
  autopilot_status, autopilot_speed, autopilot_max_profit,
  show_subscription_page, show_upgrade_page, show_signal_page, is_banned,
  kyc_status, kyc_doc_path, is_verified, created_at
`;

app.get('/api/health', async (req, res) => {
  const missingEnv = getMissingEnvVars();
  try {
    await ensureDBReady();
    await pool.query('SELECT 1');
    res.json({ ok: true, dbReady: true, missingEnv });
  } catch (err) {
    res.status(500).json({ ok: false, dbReady: false, missingEnv, error: err.message });
  }
});

// Direct Client Registration (No OTP)
async function handleRegister(req, res) {
  try {
    await ensureDBReady();
    const fullName = String(req.body.full_name || req.body.fullName || req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const phone = String(req.body.phone || '').trim();
    const country = String(req.body.country || '').trim();
    const currency = String(req.body.currency || 'R ~ ZAR').trim() || 'R ~ ZAR';

    if (!fullName || !email || !password) {
      return res.status(400).json({ error: 'Full name, email, and password are required' });
    }

    const hash = await bcrypt.hash(password, 10);
    const created = await pool.query(
      `INSERT INTO users (
         full_name, phone, email, country, currency, password_hash, plain_password_hint, is_verified
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING ${USER_SAFE_FIELDS}`,
      [fullName, phone, email, country, currency, hash, password]
    );

    const user = created.rows[0];
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(400).json({ error: 'An account with this email already exists' });
    }
    if (err.code === '23502') {
      return res.status(400).json({
        error: `Database missing required value for column "${err.column || 'unknown'}". Check legacy users table constraints.`
      });
    }
    console.error('Register error:', err);
    res.status(500).json({ error: err.message || 'Registration failed on server' });
  }
}

app.post('/api/register', handleRegister);
app.post('/api/auth/signup', handleRegister);

// Client Login
async function handleLogin(req, res) {
  try {
    await ensureDBReady();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (String(user.is_banned).toLowerCase() === 'yes') {
      return res.status(403).json({ error: 'Account is suspended/banned' });
    }
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    delete user.password_hash;
    res.json({ token, user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: err.message });
  }
}

app.post('/api/login', handleLogin);
app.post('/api/auth/login', handleLogin);

// Dashboard & Profile Overview
async function getUserDashboard(req, res) {
  try {
    await ensureDBReady();
    const user = await pool.query(`SELECT ${USER_SAFE_FIELDS} FROM users WHERE id = $1`, [req.user.id]);
    if (!user.rows[0]) return res.status(404).json({ error: 'User not found' });
    const trades = await pool.query('SELECT * FROM trades WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
    const deposits = await pool.query('SELECT * FROM deposits WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [req.user.id]);
    const withdrawals = await pool.query('SELECT * FROM withdrawals WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [req.user.id]);
    const pools = await pool.query('SELECT * FROM staking_pools ORDER BY id ASC');
    const stakings = await pool.query('SELECT * FROM stakings WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    const copyTrades = await pool.query('SELECT * FROM copy_trades WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    const settingsRes = await pool.query('SELECT key, value FROM platform_settings');
    const settings = Object.fromEntries(settingsRes.rows.map(r => [r.key, r.value]));

    res.json({
      user: user.rows[0],
      trades: trades.rows,
      recentTrades: trades.rows,
      deposits: deposits.rows,
      withdrawals: withdrawals.rows,
      pools: pools.rows,
      stakings: stakings.rows,
      copyTrades: copyTrades.rows,
      settings
    });
  } catch (err) {
    console.error('Dashboard fetch error:', err);
    res.status(500).json({ error: err.message });
  }
}

app.get('/api/me', auth, getUserDashboard);
app.get('/api/user/dashboard', auth, getUserDashboard);

app.put('/api/me/profile', auth, async (req, res) => {
  try {
    await ensureDBReady();
    const fullName = req.body.full_name !== undefined ? String(req.body.full_name).trim() : null;
    if (fullName !== null && !fullName) {
      return res.status(400).json({ error: 'Full name cannot be empty' });
    }
    const phone = req.body.phone !== undefined ? String(req.body.phone).trim() : null;
    const country = req.body.country !== undefined ? String(req.body.country).trim() : null;
    const currency = req.body.currency !== undefined ? String(req.body.currency).trim() : null;
    const withdrawalPin = req.body.withdrawal_pin !== undefined ? String(req.body.withdrawal_pin).trim() : null;

    const updated = await pool.query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           phone = COALESCE($2, phone),
           country = COALESCE($3, country),
           currency = COALESCE($4, currency),
           withdrawal_pin = COALESCE($5, withdrawal_pin)
       WHERE id = $6
       RETURNING ${USER_SAFE_FIELDS}`,
      [fullName, phone, country, currency, withdrawalPin, req.user.id]
    );

    if (!updated.rows[0]) {
      return res.status(404).json({ error: 'User account not found' });
    }

    res.json({ user: updated.rows[0] });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ error: err.message || 'Failed to update profile' });
  }
});

// Trades
async function handleTrade(req, res) {
  try {
    await ensureDBReady();
    const { symbol, side, amount, amountUsd, entry_price, price, mode, account_type, accountType, order_type } = req.body;
    const rawMode = (mode || account_type || accountType || 'demo').toLowerCase();
    const tradeMode = rawMode === 'live' ? 'live' : 'demo';
    const numericAmount = Number(amount || amountUsd);
    if (!symbol || !side || !numericAmount || numericAmount <= 0) {
      return res.status(400).json({ error: 'Invalid trade details' });
    }
    const col = tradeMode === 'live' ? 'deposit_balance' : 'demo_balance';
    const userRes = await pool.query(`SELECT ${col} FROM users WHERE id = $1`, [req.user.id]);
    if (!userRes.rows[0] || Number(userRes.rows[0][col]) < numericAmount) {
      return res.status(400).json({ error: 'Insufficient balance' });
    }
    await pool.query(`UPDATE users SET ${col} = ${col} - $1 WHERE id = $2`, [numericAmount, req.user.id]);
    if (tradeMode === 'live') {
      await pool.query('UPDATE users SET live_balance = GREATEST(0, live_balance - $1) WHERE id = $2', [numericAmount, req.user.id]);
    }
    const execPrice = Number(entry_price || price) || 1;
    const units = numericAmount / execPrice;
    const trade = await pool.query(
      `INSERT INTO trades (user_id, account_type, symbol, side, order_type, amount, amount_usd, entry_price, execution_price, units, mode)
       VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $7, $8, $2) RETURNING *`,
      [req.user.id, tradeMode, symbol, side.toUpperCase(), order_type || 'Market Order', numericAmount, execPrice, units]
    );
    res.json(trade.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

app.post('/api/trades', auth, handleTrade);
app.post('/api/trades/execute', auth, handleTrade);

// Deposits
async function handleDeposit(req, res) {
  try {
    await ensureDBReady();
    const { amount, method, reference, deposit_type, gift_card_code } = req.body;
    if (!Number(amount) || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Enter a valid deposit amount' });
    }
    const dep = await pool.query(
      `INSERT INTO deposits (user_id, amount, method, deposit_type, reference, gift_card_code)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        req.user.id,
        Number(amount),
        method || 'Bitcoin Deposit',
        deposit_type || (gift_card_code ? 'giftcard' : 'coin'),
        reference || '',
        gift_card_code || ''
      ]
    );
    res.json(dep.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

app.post('/api/deposits', auth, handleDeposit);
app.post('/api/transactions/deposit', auth, handleDeposit);

// Withdrawals
app.post('/api/withdrawals', auth, async (req, res) => {
  try {
    await ensureDBReady();
    const { amount, method, wallet_address, paypal_email, account_name, account_number, bank_name, withdrawal_pin } = req.body;
    const numAmt = Number(amount);
    if (!numAmt || numAmt <= 0) return res.status(400).json({ error: 'Enter a valid withdrawal amount' });

    const uRes = await pool.query('SELECT withdrawal_pin, withdrawable_balance FROM users WHERE id = $1', [req.user.id]);
    if (withdrawal_pin && uRes.rows[0]?.withdrawal_pin && String(withdrawal_pin).trim() !== String(uRes.rows[0].withdrawal_pin).trim()) {
      return res.status(400).json({ error: 'Invalid Withdrawal PIN' });
    }
    const ref = '#CRYPT' + Math.floor(100000 + Math.random() * 900000);
    const wdr = await pool.query(
      `INSERT INTO withdrawals (user_id, amount, method, reference, status, wallet_address, paypal_email, account_name, account_number, bank_name)
       VALUES ($1, $2, $3, $4, 'Pending', $5, $6, $7, $8, $9) RETURNING *`,
      [
        req.user.id,
        numAmt,
        method || 'USDT Withdrawal',
        ref,
        wallet_address || '',
        paypal_email || '',
        account_name || '',
        account_number || '',
        bank_name || ''
      ]
    );
    res.json(wdr.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// KYC
async function handleKyc(req, res) {
  try {
    await ensureDBReady();
    const docPath = req.file ? `/uploads/${req.file.filename}` : null;
    await pool.query("UPDATE users SET kyc_status = 'Pending', kyc_doc_path = $1 WHERE id = $2", [docPath, req.user.id]);
    res.json({ status: 'Pending', docPath });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

app.post('/api/kyc', auth, upload.single('document'), handleKyc);
app.post('/api/kyc/submit', auth, upload.single('frontView'), handleKyc);

// Copy Trading
async function handleCopyTrade(req, res) {
  try {
    await ensureDBReady();
    const traderName = req.body.trader_name || req.body.strategistName || 'Strategist';
    const alloc = Number(req.body.allocated_amount || req.body.allocatedUsd || 1000);
    const result = await pool.query(
      'INSERT INTO copy_trades (user_id, trader_name, allocated_amount) VALUES ($1, $2, $3) RETURNING *',
      [req.user.id, traderName, alloc]
    );
    await pool.query(
      'INSERT INTO copy_subscriptions (user_id, trader_name, allocated_amount) VALUES ($1, $2, $3)',
      [req.user.id, traderName, alloc]
    );
    res.json({ subscription: { ...result.rows[0], active: true } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

app.post('/api/copy', auth, handleCopyTrade);
app.post('/api/copy-trade/follow', auth, handleCopyTrade);

// Coin Staking
app.post('/api/stake', auth, async (req, res) => {
  try {
    await ensureDBReady();
    const { pool_id, coin, amount, apy } = req.body;
    const st = await pool.query(
      'INSERT INTO stakings (user_id, pool_id, coin, amount, apy) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [req.user.id, pool_id || null, coin || 'USDT', Number(amount) || 0, Number(apy) || 0]
    );
    res.json(st.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin Email & Password Login
app.post('/api/admin/login', async (req, res) => {
  const email = (req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) {
    return res.status(400).json({ error: 'Admin email and password are required' });
  }
  if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
    const token = jwt.sign({ role: 'admin', email }, JWT_SECRET, { expiresIn: '24h' });
    return res.json({ token, ok: true });
  }
  return res.status(401).json({ error: 'Invalid admin email or password' });
});

app.get('/api/admin/overview', adminAuth, async (req, res) => {
  await ensureDBReady();
  const users = await pool.query(`SELECT ${USER_SAFE_FIELDS} FROM users ORDER BY id DESC`);
  const deposits = await pool.query('SELECT d.*, u.email, u.full_name, u.phone FROM deposits d LEFT JOIN users u ON d.user_id = u.id ORDER BY d.created_at DESC');
  const withdrawals = await pool.query('SELECT w.*, u.email, u.full_name, u.phone, u.country, u.account_tier, u.deposit_balance, u.profit_balance FROM withdrawals w LEFT JOIN users u ON w.user_id = u.id ORDER BY w.created_at DESC');
  const trades = await pool.query('SELECT t.*, u.full_name, u.email FROM trades t LEFT JOIN users u ON t.user_id = u.id ORDER BY t.created_at DESC LIMIT 100');
  const pools = await pool.query('SELECT * FROM staking_pools ORDER BY id DESC');
  const stakings = await pool.query('SELECT s.*, u.full_name, u.email FROM stakings s LEFT JOIN users u ON s.user_id = u.id ORDER BY s.created_at DESC');
  const settingsRes = await pool.query('SELECT key, value FROM platform_settings');
  const settings = Object.fromEntries(settingsRes.rows.map(r => [r.key, r.value]));
  res.json({
    users: users.rows,
    deposits: deposits.rows,
    withdrawals: withdrawals.rows,
    trades: trades.rows,
    pools: pools.rows,
    stakings: stakings.rows,
    settings
  });
});

app.post('/api/admin/users/:id/update', adminAuth, async (req, res) => {
  try {
    await ensureDBReady();
    const {
      full_name, phone, email, country, currency,
      deposit_balance, profit_balance, withdrawable_balance, withdrawn_total,
      withdrawal_pin, live_balance, demo_balance,
      account_tier, account_mode, selected_trader,
      signal_status, signal_strength_bar, trade_percentage,
      autopilot_status, autopilot_speed, autopilot_max_profit,
      show_subscription_page, show_upgrade_page, show_signal_page,
      is_banned, kyc_status, is_verified, password
    } = req.body;

    let passwordUpdateSql = '';
    const params = [
      full_name ?? null,
      phone ?? null,
      email ? String(email).trim().toLowerCase() : null,
      country ?? null,
      currency ?? null,
      deposit_balance !== undefined && deposit_balance !== '' ? Number(deposit_balance) : null,
      profit_balance !== undefined && profit_balance !== '' ? Number(profit_balance) : null,
      withdrawable_balance !== undefined && withdrawable_balance !== '' ? Number(withdrawable_balance) : null,
      withdrawn_total !== undefined && withdrawn_total !== '' ? Number(withdrawn_total) : null,
      withdrawal_pin ?? null,
      live_balance !== undefined && live_balance !== '' ? Number(live_balance) : null,
      demo_balance !== undefined && demo_balance !== '' ? Number(demo_balance) : null,
      account_tier ?? null,
      account_mode ?? null,
      selected_trader ?? null,
      signal_status ?? null,
      signal_strength_bar ?? null,
      trade_percentage !== undefined && trade_percentage !== '' ? Number(trade_percentage) : null,
      autopilot_status ?? null,
      autopilot_speed ?? null,
      autopilot_max_profit !== undefined && autopilot_max_profit !== '' ? Number(autopilot_max_profit) : null,
      show_subscription_page ?? null,
      show_upgrade_page ?? null,
      show_signal_page ?? null,
      is_banned ?? null,
      kyc_status ?? null,
      typeof is_verified === 'boolean' ? is_verified : null
    ];

    if (password && String(password).trim().length > 0) {
      const hash = await bcrypt.hash(String(password), 10);
      params.push(hash, String(password));
      passwordUpdateSql = `, password_hash = $${params.length - 1}, plain_password_hint = $${params.length}`;
    }

    params.push(req.params.id);
    const idParamIdx = params.length;

    const updated = await pool.query(
      `UPDATE users SET
         full_name = COALESCE($1, full_name),
         phone = COALESCE($2, phone),
         email = COALESCE($3, email),
         country = COALESCE($4, country),
         currency = COALESCE($5, currency),
         deposit_balance = COALESCE($6, deposit_balance),
         profit_balance = COALESCE($7, profit_balance),
         withdrawable_balance = COALESCE($8, withdrawable_balance),
         withdrawn_total = COALESCE($9, withdrawn_total),
         withdrawal_pin = COALESCE($10, withdrawal_pin),
         live_balance = COALESCE($11, live_balance),
         demo_balance = COALESCE($12, demo_balance),
         account_tier = COALESCE($13, account_tier),
         account_mode = COALESCE($14, account_mode),
         selected_trader = COALESCE($15, selected_trader),
         signal_status = COALESCE($16, signal_status),
         signal_strength_bar = COALESCE($17, signal_strength_bar),
         trade_percentage = COALESCE($18, trade_percentage),
         autopilot_status = COALESCE($19, autopilot_status),
         autopilot_speed = COALESCE($20, autopilot_speed),
         autopilot_max_profit = COALESCE($21, autopilot_max_profit),
         show_subscription_page = COALESCE($22, show_subscription_page),
         show_upgrade_page = COALESCE($23, show_upgrade_page),
         show_signal_page = COALESCE($24, show_signal_page),
         is_banned = COALESCE($25, is_banned),
         kyc_status = COALESCE($26, kyc_status),
         is_verified = COALESCE($27, is_verified)
         ${passwordUpdateSql}
       WHERE id = $${idParamIdx}
       RETURNING ${USER_SAFE_FIELDS}`,
      params
    );

    res.json({ ok: true, user: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/users/:id', adminAuth, async (req, res) => {
  try {
    await ensureDBReady();
    await pool.query('DELETE FROM users WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/users/:id/manual-deposit', adminAuth, async (req, res) => {
  try {
    await ensureDBReady();
    const amount = Number(req.body.amount || 0);
    const method = req.body.method || 'Bitcoin Deposit';
    if (!amount || amount <= 0) return res.status(400).json({ error: 'Enter a valid deposit amount' });

    await pool.query(
      `UPDATE users
       SET deposit_balance = deposit_balance + $1,
           live_balance = live_balance + $1,
           withdrawable_balance = withdrawable_balance + $1
       WHERE id = $2`,
      [amount, req.params.id]
    );
    await pool.query(
      `INSERT INTO deposits (user_id, amount, method, deposit_type, reference, status)
       VALUES ($1, $2, $3, 'coin', $4, 'approved')`,
      [req.params.id, amount, method, 'ADMIN-' + Date.now()]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/users/:id/manual-trade', adminAuth, async (req, res) => {
  try {
    await ensureDBReady();
    const {
      trade_amount, trading_pair, price_pip, order_type, order_side, trade_result
    } = req.body;
    const amt = Number(trade_amount || 0);
    const price = Number(price_pip || 1.16852);
    const isProfit = String(trade_result || 'Profit').toLowerCase() === 'profit';
    const pnl = isProfit ? amt : -amt;

    const tr = await pool.query(
      `INSERT INTO trades (user_id, account_type, symbol, side, order_type, amount, amount_usd, entry_price, execution_price, units, mode, status, result, pnl)
       VALUES ($1, 'live', $2, $3, $4, $5, $5, $6, $6, $7, 'live', 'closed', $8, $9) RETURNING *`,
      [req.params.id, trading_pair || 'USD/JPY', order_side || 'Buy', order_type || 'Market Order', amt, price, amt / (price || 1), isProfit ? 'Profit' : 'Loss', pnl]
    );

    if (isProfit) {
      await pool.query(
        'UPDATE users SET profit_balance = profit_balance + $1, withdrawable_balance = withdrawable_balance + $1 WHERE id = $2',
        [amt, req.params.id]
      );
    } else {
      await pool.query(
        'UPDATE users SET profit_balance = GREATEST(0, profit_balance - $1) WHERE id = $2',
        [amt, req.params.id]
      );
    }
    res.json({ ok: true, trade: tr.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/withdrawals/:id/update', adminAuth, async (req, res) => {
  try {
    await ensureDBReady();
    const {
      wallet_address, paypal_email, account_name, account_number,
      bank_name, amount, status, method
    } = req.body;

    const updated = await pool.query(
      `UPDATE withdrawals
       SET wallet_address = COALESCE($1, wallet_address),
           paypal_email = COALESCE($2, paypal_email),
           account_name = COALESCE($3, account_name),
           account_number = COALESCE($4, account_number),
           bank_name = COALESCE($5, bank_name),
           amount = COALESCE($6, amount),
           status = COALESCE($7, status),
           method = COALESCE($8, method)
       WHERE id = $9
       RETURNING *`,
      [
        wallet_address ?? null,
        paypal_email ?? null,
        account_name ?? null,
        account_number ?? null,
        bank_name ?? null,
        amount !== undefined && amount !== '' ? Number(amount) : null,
        status ?? null,
        method ?? null,
        req.params.id
      ]
    );
    res.json({ ok: true, withdrawal: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/deposits/:id/approve', adminAuth, async (req, res) => {
  await ensureDBReady();
  const dep = await pool.query("UPDATE deposits SET status = 'approved' WHERE id = $1 RETURNING *", [req.params.id]);
  if (dep.rows[0]) {
    await pool.query(
      'UPDATE users SET live_balance = live_balance + $1, deposit_balance = deposit_balance + $1, withdrawable_balance = withdrawable_balance + $1 WHERE id = $2',
      [dep.rows[0].amount, dep.rows[0].user_id]
    );
  }
  res.json({ ok: true });
});

app.post('/api/admin/kyc/:id', adminAuth, async (req, res) => {
  await ensureDBReady();
  const isVer = String(req.body.status).toLowerCase() === 'verified';
  await pool.query('UPDATE users SET kyc_status = $1, is_verified = $2 WHERE id = $3', [req.body.status, isVer, req.params.id]);
  res.json({ ok: true });
});

app.post('/api/admin/pools', adminAuth, async (req, res) => {
  try {
    await ensureDBReady();
    const { coin, apy, duration_days, min_amount } = req.body;
    const created = await pool.query(
      'INSERT INTO staking_pools (coin, apy, duration_days, min_amount) VALUES ($1, $2, $3, $4) RETURNING *',
      [coin || 'USDT', Number(apy) || 12, Number(duration_days) || 30, Number(min_amount) || 100]
    );
    res.json({ ok: true, pool: created.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/settings', adminAuth, async (req, res) => {
  try {
    await ensureDBReady();
    const entries = Object.entries(req.body || {});
    for (const [k, v] of entries) {
      await pool.query(
        'INSERT INTO platform_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
        [k, typeof v === 'string' ? v : JSON.stringify(v)]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`JustMarketHub running on port ${PORT}`));
