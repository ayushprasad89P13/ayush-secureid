# SecureID — IAM Authentication & Registration Portal

A full-stack, enterprise-grade Identity & Access Management (IAM) portal featuring secure multi-step registration, dual-authentication (Session Cookies + JWT), and simulated Multi-Factor Authentication via Email OTP, SMS OTP, and TOTP Authenticator App (QR Code).

---

## 🛡️ Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Node.js, Express.js |
| **Frontend** | Pure HTML5, Vanilla CSS, Vanilla JavaScript (SPA) |
| **Password Security** | `bcryptjs` (10-round salt hashing) |
| **Session Auth** | `jsonwebtoken` + `cookie-parser` (HttpOnly, Secure, SameSite cookies) |
| **TOTP / Authenticator** | `speakeasy`, `qrcode` |
| **ID Generation** | `uuid` |
| **Deployment** | Vercel (Serverless Functions + Static) |

---

## ✨ Key Features

- **Secure Registration Flow** — Multi-step wizard: Form Details → Email OTP → SMS OTP → MFA Method Setup → Success
- **Dual Authentication** — HttpOnly session cookies for dashboard access and short-lived JWTs for API access (`/api/protected`)
- **Multi-Factor Authentication (MFA)** — Supports Email OTP, SMS OTP, and TOTP (Authenticator App with QR Code)
- **Simulated OTP Delivery** — OTPs are generated server-side, never exposed in API responses, and printed to the server console for testing
- **Dynamic OTP Inputs** — 6 individual input boxes with auto-focus, backspace navigation, and full-string paste support
- **Expiry Timers & Lockout** — 2m 45s OTP countdown, 25s resend cooldown, and max 3-attempt lockout enforced on the backend
- **Responsive UI** — Split-screen layout on desktop (blue branding panel + white form card), centered card on mobile
- **JWT API Flow** — `/api/token` issues a 15-minute Bearer token; `/api/protected` validates it

---

## 📁 Project Structure

```
secureid/
├── server.js          # Express backend — all API endpoints & security logic
├── package.json       # Dependencies and npm scripts
├── vercel.json        # Vercel deployment configuration
└── public/
    ├── index.html     # SPA structure — all views defined in HTML
    ├── style.css      # Responsive styling — light, enterprise design
    └── app.js         # Frontend state machine — view routing & API calls
```

---

## 🚀 Local Setup

**Prerequisites:** Node.js v18+ installed.

```bash
# 1. Clone the repository
git clone https://github.com/ayushprasad89P13/ayush-secureid.git
cd ayush-secureid

# 2. Install dependencies
npm install

# 3. Start the server
npm start
```

The application will be available at **http://localhost:3000**.

> **Note:** When testing OTP flows, watch the **terminal / server console** — all simulated Email and SMS OTPs are printed there in the format:
> `[SIMULATED EMAIL] To: user@example.com | OTP: 482913`

---

## 🔗 API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/register` | Register user, initiate Email OTP |
| `POST` | `/api/send-email-otp` | Resend Email OTP |
| `POST` | `/api/verify-email-otp` | Verify Email OTP |
| `POST` | `/api/send-sms-otp` | Send SMS OTP |
| `POST` | `/api/verify-sms-otp` | Verify SMS OTP |
| `POST` | `/api/setup-mfa` | Configure MFA (TOTP/SMS) |
| `POST` | `/api/login` | Validate credentials, trigger MFA |
| `POST` | `/api/verify-login-otp` | Verify MFA code, issue session cookie |
| `GET` | `/api/me` | Fetch authenticated user (session cookie) |
| `POST` | `/api/logout` | Clear session cookie |
| `POST` | `/api/token` | Issue short-lived JWT (15 min) |
| `GET` | `/api/protected` | Access protected resource via Bearer token |

---

## ☁️ Vercel Deployment

The project is pre-configured for Vercel deployment via `vercel.json`. All `/api/*` requests are routed to the Express serverless function (`server.js`) and all other requests serve static files from the `public/` directory.

```bash
# Install the Vercel CLI and deploy
npm i -g vercel
vercel
```

---

## 🔐 Security Notes

- Passwords are hashed with `bcryptjs` (10 salt rounds) before storage.
- OTPs are stored server-side only and **never** returned in API responses.
- Session cookies are set with `HttpOnly`, `Secure`, and `SameSite: strict` flags.
- JWTs are stored in-memory on the frontend (never in `localStorage`) to prevent XSS attacks.
- All OTP challenges enforce a **3-attempt limit** and a **5-minute expiry window**.

---

*SecureID — Built for enterprise-grade identity security.*
