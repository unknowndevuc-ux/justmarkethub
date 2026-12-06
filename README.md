# Justmarkethub

Full-stack multi-asset trading and fintech platform preserving the landing front end, client OTP email registration, client navigation (**Trading Arena**, **Deposit**, **Withdraw**, **Verification**, **User Details**, **Copy Trading**, **Coin Staking**), and email/password-gated admin control panel.

## Render Environment Variables
- `DATABASE_URL`: Render PostgreSQL Internal Database URL
- `JWT_SECRET`: Secret string for session tokens
- `ADMIN_EMAIL`: Admin login email (default `support@justmarkethub.com`)
- `ADMIN_PASSWORD`: Admin login password (default `admin123`)
- `RESEND_API_KEY`: Optional API key from resend.com to send 6-digit OTP emails
