# Justmarkethub

Full-stack multi-asset trading and fintech platform preserving the landing front end, direct client registration (no OTP), client navigation (**Trading Arena**, **Deposit**, **Withdraw**, **Verification**, **User Details**, **Copy Trading**, **Coin Staking**), and email/password-gated admin control panel.

## Environment Variables
- `DATABASE_URL`: PostgreSQL connection string
- `JWT_SECRET`: Secret string for session tokens
- `ADMIN_EMAIL`: Admin login email (default `support@justmarkethub.com`)
- `ADMIN_PASSWORD`: Admin login password (default `admin123`)

## Health Check
Visit `/api/health` after starting the server to confirm PostgreSQL readiness (`{"ok":true,"dbReady":true}`).
