require("dotenv").config();
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || "change_this_secret_in_render";
const ADMIN_KEY = process.env.ADMIN_KEY || "admin12345";

if (!fs.existsSync("uploads")) fs.mkdirSync("uploads");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("localhost")
    ? { rejectUnauthorized: false }
    : false
});

app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use(express.static(__dirname));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, "uploads/"),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/\s+/g, "_")}`)
});
const upload = multer({ storage });

const MARKET_PRICES = {
  BTC: 67402.71,
  ETH: 3521.0,
  SOL: 182.11,
  TSLA: 246.73,
  AAPL: 228.6,
  NVDA: 138.44
};

async function initDb() {
  if (!process.env.DATABASE_URL) {
    console.warn("DATABASE_URL not set yet — running without PostgreSQL connection.");
    return;
  }
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(sql);
  console.log("Database schema initialized.");
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing token" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}

function adminMiddleware(req, res, next) {
  if (req.headers["x-admin-key"] !== ADMIN_KEY) {
    return res.status(403).json({ error: "Invalid admin key" });
  }
  next();
}

// AUTH
app.post("/api/auth/signup", async (req, res) => {
  try {
    const { fullName, phone, email, country, currency, password } = req.body;
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (full_name, phone, email, country, currency, password_hash)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, full_name, email, country, currency, deposit_balance, profit_balance, demo_balance, kyc_status`,
      [fullName, phone, email.toLowerCase(), country, currency || "USD", hash]
    );
    const user = result.rows[0];
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user });
  } catch (err) {
    res.status(400).json({ error: err.code === "23505" ? "Email already registered" : err.message });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const result = await pool.query("SELECT * FROM users WHERE email = $1", [email.toLowerCase()]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    delete user.password_hash;
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DASHBOARD
app.get("/api/user/dashboard", authMiddleware, async (req, res) => {
  try {
    const userRes = await pool.query(
      "SELECT id, full_name, email, country, currency, deposit_balance, profit_balance, demo_balance, kyc_status FROM users WHERE id = $1",
      [req.user.id]
    );
    const tradesRes = await pool.query(
      "SELECT * FROM trades WHERE user_id = $1 ORDER BY created_at DESC LIMIT 15",
      [req.user.id]
    );
    res.json({ user: userRes.rows[0], recentTrades: tradesRes.rows, marketPrices: MARKET_PRICES });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// TRADES
app.post("/api/trades/execute", authMiddleware, async (req, res) => {
  try {
    const { symbol, side, amountUsd, accountType } = req.body;
    const price = MARKET_PRICES[symbol];
    if (!price) return res.status(400).json({ error: "Unsupported symbol" });

    const col = accountType === "LIVE" ? "deposit_balance" : "demo_balance";
    const userRes = await pool.query(`SELECT ${col} FROM users WHERE id = $1`, [req.user.id]);
    const balance = Number(userRes.rows[0][col]);

    if (side === "BUY" && balance < amountUsd) {
      return res.status(400).json({ error: `Insufficient ${accountType} balance` });
    }

    const newBal = side === "BUY" ? balance - Number(amountUsd) : balance + Number(amountUsd);
    await pool.query(`UPDATE users SET ${col} = $1 WHERE id = $2`, [newBal, req.user.id]);

    const units = Number(amountUsd) / price;
    const tradeRes = await pool.query(
      `INSERT INTO trades (user_id, account_type, symbol, side, amount_usd, execution_price, units)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.user.id, accountType, symbol, side, amountUsd, price, units]
    );
    res.json({ trade: tradeRes.rows[0], newBalance: newBal });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// COPY TRADE
app.post("/api/copy-trade/follow", authMiddleware, async (req, res) => {
  try {
    const { strategistId, strategistName, allocatedUsd } = req.body;
    const existing = await pool.query(
      "SELECT * FROM copy_subscriptions WHERE user_id = $1 AND strategist_id = $2",
      [req.user.id, strategistId]
    );
    if (existing.rows[0]) {
      const toggled = !existing.rows[0].active;
      const upd = await pool.query(
        "UPDATE copy_subscriptions SET active = $1 WHERE id = $2 RETURNING *",
        [toggled, existing.rows[0].id]
      );
      return res.json({ subscription: upd.rows[0] });
    }
    const ins = await pool.query(
      `INSERT INTO copy_subscriptions (user_id, strategist_id, strategist_name, allocated_usd, active)
       VALUES ($1,$2,$3,$4,TRUE) RETURNING *`,
      [req.user.id, strategistId, strategistName, allocatedUsd || 1000]
    );
    res.json({ subscription: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DEPOSITS & KYC
app.post("/api/transactions/deposit", authMiddleware, async (req, res) => {
  try {
    const { amount, method } = req.body;
    const ins = await pool.query(
      "INSERT INTO deposits (user_id, amount, method) VALUES ($1,$2,$3) RETURNING *",
      [req.user.id, amount, method]
    );
    res.json({ deposit: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/kyc/submit", authMiddleware, upload.single("frontView"), async (req, res) => {
  try {
    const { documentType, documentNumber } = req.body;
    const filePath = `/uploads/${req.file.filename}`;
    await pool.query(
      "INSERT INTO kyc_submissions (user_id, document_type, document_number, file_path) VALUES ($1,$2,$3,$4)",
      [req.user.id, documentType, documentNumber, filePath]
    );
    await pool.query("UPDATE users SET kyc_status = 'Pending Review' WHERE id = $1", [req.user.id]);
    res.json({ status: "Pending Review", filePath });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ADMIN ENDPOINTS
app.get("/api/admin/overview", adminMiddleware, async (_req, res) => {
  try {
    const users = await pool.query("SELECT id, full_name, email, country, deposit_balance, profit_balance, kyc_status FROM users ORDER BY id DESC");
    const deposits = await pool.query(
      `SELECT d.*, u.full_name, u.email FROM deposits d JOIN users u ON d.user_id = u.id ORDER BY d.created_at DESC`
    );
    const kycs = await pool.query(
      `SELECT k.*, u.full_name, u.email FROM kyc_submissions k JOIN users u ON k.user_id = u.id ORDER BY k.created_at DESC`
    );
    res.json({ users: users.rows, deposits: deposits.rows, kycs: kycs.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/deposits/:id/approve", adminMiddleware, async (req, res) => {
  try {
    const dep = await pool.query("UPDATE deposits SET status = 'Approved' WHERE id = $1 RETURNING *", [req.params.id]);
    if (dep.rows[0]) {
      await pool.query("UPDATE users SET deposit_balance = deposit_balance + $1 WHERE id = $2", [
        dep.rows[0].amount,
        dep.rows[0].user_id
      ]);
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/kyc/:id/verify", adminMiddleware, async (req, res) => {
  try {
    const kyc = await pool.query("UPDATE kyc_submissions SET status = 'Verified' WHERE id = $1 RETURNING *", [req.params.id]);
    if (kyc.rows[0]) {
      await pool.query("UPDATE users SET kyc_status = 'Verified' WHERE id = $1", [kyc.rows[0].user_id]);
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/users/:id/balance", adminMiddleware, async (req, res) => {
  try {
    const { depositBalance, profitBalance } = req.body;
    await pool.query("UPDATE users SET deposit_balance = $1, profit_balance = $2 WHERE id = $3", [
      depositBalance,
      profitBalance,
      req.params.id
    ]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

initDb()
  .then(() => app.listen(PORT, () => console.log(`Justmarkethub running on port ${PORT}`)))
  .catch((err) => {
    console.error("Startup error:", err);
    process.exit(1);
  });
