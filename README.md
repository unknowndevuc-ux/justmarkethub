# Justmarkethub

Full-stack trading and fintech platform with client OTP registration, client navigation (Trading Arena, Deposit, Withdraw, Verification, User Details), and full admin control panel.

## Render Environment Variables
- `DATABASE_URL`: Render PostgreSQL Internal Database URL
- `JWT_SECRET`: Secret string for session tokens
- `ADMIN_KEY`: Admin access key (e.g. `admin123`)
- `ADMIN_EMAIL`: Admin login email (default `support@justmarkethub.com`)
- `ADMIN_PASSWORD`: Admin login password
- `RESEND_API_KEY`: Optional API key from resend.com to send 6-digit OTP emails
