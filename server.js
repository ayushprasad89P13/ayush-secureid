const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(express.static('public'));

// Secret keys (in a real app, these should be environment variables)
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-jwt-key';
const SESSION_SECRET = process.env.SESSION_SECRET || 'super-secret-session-key';

// --- In-Memory Data Stores ---
// users: { [email]: { id, name, email, passwordHash, mfaMethod, totpSecret, mfaEnabled } }
const users = new Map();
// challenges: { [challengeId]: { type, identifier, code, attempts, expiresAt, status } }
const challenges = new Map();

// --- Helper Functions ---
function generateNumericOTP(length = 6) {
    return Math.floor(100000 + Math.random() * 900000).toString().substring(0, length);
}

function simulateDelivery(method, to, code) {
    // Security Rule 3: Simulate delivery to server console
    console.log(`[SIMULATED ${method}] To: ${to} | OTP: ${code}`);
}

// Check expiry and max attempts
function validateChallenge(challenge, inputCode) {
    if (!challenge) return { valid: false, error: 'Challenge not found' };
    if (Date.now() > challenge.expiresAt) return { valid: false, error: 'OTP expired' };
    if (challenge.attempts >= 3) return { valid: false, error: 'Max attempts reached' };
    
    challenge.attempts++;
    if (challenge.code !== inputCode) {
        return { valid: false, error: `Invalid OTP. Attempts left: ${3 - challenge.attempts}` };
    }
    
    challenge.status = 'verified';
    return { valid: true };
}

// --- API Endpoints ---

// 1. Registration Phase 1: Details
app.post('/api/register', async (req, res) => {
    const { name, email, password } = req.body;
    
    if (!name || !email || !password) {
        return res.status(400).json({ error: 'Missing required fields' });
    }
    
    if (users.has(email)) {
        return res.status(400).json({ error: 'User already exists' });
    }

    // Hash password (Security Rule 2)
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Create temporary unverified user state (in a real app, this might be a separate pending_users table)
    const id = uuidv4();
    users.set(email, {
        id,
        name,
        email,
        passwordHash,
        mfaEnabled: false,
        mfaMethod: null // 'email', 'sms', 'totp'
    });

    // Auto-initiate Email OTP
    const challengeId = uuidv4();
    const code = generateNumericOTP();
    
    challenges.set(challengeId, {
        type: 'email',
        identifier: email,
        code,
        attempts: 0,
        expiresAt: Date.now() + 5 * 60 * 1000, // 5 minutes
        status: 'pending'
    });

    simulateDelivery('EMAIL', email, code);

    // Never return the code in response (Security Rule 1)
    res.json({ message: 'Registration details accepted. Email OTP sent.', challengeId });
});

// 2. Resend Email OTP
app.post('/api/send-email-otp', (req, res) => {
    const { email } = req.body;
    if (!users.has(email)) return res.status(400).json({ error: 'User not found' });

    const challengeId = uuidv4();
    const code = generateNumericOTP();
    
    challenges.set(challengeId, {
        type: 'email',
        identifier: email,
        code,
        attempts: 0,
        expiresAt: Date.now() + 5 * 60 * 1000,
        status: 'pending'
    });

    simulateDelivery('EMAIL', email, code);
    res.json({ message: 'Email OTP sent', challengeId });
});

// 3. Verify Email OTP
app.post('/api/verify-email-otp', (req, res) => {
    const { challengeId, code } = req.body;
    const challenge = challenges.get(challengeId);
    
    const result = validateChallenge(challenge, code);
    if (!result.valid) {
        return res.status(400).json({ error: result.error });
    }

    res.json({ message: 'Email verified successfully' });
});

// 4. Send SMS OTP (Part of registration flow for this example)
app.post('/api/send-sms-otp', (req, res) => {
    const { phone, email } = req.body; // Assuming email links to the ongoing registration
    
    const challengeId = uuidv4();
    const code = generateNumericOTP();
    
    challenges.set(challengeId, {
        type: 'sms',
        identifier: phone,
        code,
        attempts: 0,
        expiresAt: Date.now() + 5 * 60 * 1000,
        status: 'pending',
        associatedEmail: email
    });

    simulateDelivery('SMS', phone, code);
    res.json({ message: 'SMS OTP sent', challengeId });
});

// 5. Verify SMS OTP
app.post('/api/verify-sms-otp', (req, res) => {
    const { challengeId, code } = req.body;
    const challenge = challenges.get(challengeId);
    
    const result = validateChallenge(challenge, code);
    if (!result.valid) {
        return res.status(400).json({ error: result.error });
    }

    res.json({ message: 'SMS verified successfully' });
});

// 6. Setup MFA (TOTP)
app.post('/api/setup-mfa', async (req, res) => {
    const { email, method } = req.body;
    const user = users.get(email);
    
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (method === 'totp') {
        const secret = speakeasy.generateSecret({ name: `SecureID (${email})` });
        user.totpSecret = secret.base32;
        user.mfaMethod = 'totp';
        user.mfaEnabled = true;

        try {
            const dataURL = await QRCode.toDataURL(secret.otpauth_url);
            res.json({ 
                message: 'TOTP configured',
                secret: secret.base32,
                qrCode: dataURL
            });
        } catch (err) {
            res.status(500).json({ error: 'Error generating QR code' });
        }
    } else {
        // Fallback for SMS/Email
        user.mfaMethod = method;
        user.mfaEnabled = true;
        res.json({ message: `${method.toUpperCase()} MFA configured successfully` });
    }
});

// 7. Login Initial (Validates credentials, checks MFA)
app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    const user = users.get(email);

    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) return res.status(401).json({ error: 'Invalid credentials' });

    if (user.mfaEnabled) {
        const challengeId = uuidv4();
        
        if (user.mfaMethod === 'totp') {
            // TOTP doesn't send a code, just expects one
            challenges.set(challengeId, {
                type: 'totp',
                identifier: email,
                attempts: 0,
                expiresAt: Date.now() + 5 * 60 * 1000,
                status: 'pending'
            });
            return res.json({ mfaRequired: true, method: 'totp', challengeId });
        } else {
            // Email or SMS OTP
            const code = generateNumericOTP();
            challenges.set(challengeId, {
                type: user.mfaMethod,
                identifier: email, // Assuming we use email as identifier for both in this demo
                code,
                attempts: 0,
                expiresAt: Date.now() + 5 * 60 * 1000,
                status: 'pending'
            });
            simulateDelivery(user.mfaMethod.toUpperCase(), email, code);
            return res.json({ mfaRequired: true, method: user.mfaMethod, challengeId });
        }
    }

    // No MFA (though requirements imply it's always set up)
    setSessionCookie(res, user);
    res.json({ message: 'Login successful', mfaRequired: false });
});

// Helper to set session
function setSessionCookie(res, user) {
    const sessionToken = jwt.sign({ id: user.id, email: user.email }, SESSION_SECRET, { expiresIn: '1h' });
    res.cookie('secureid_session', sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production', // true if HTTPS
        sameSite: 'strict',
        maxAge: 3600000 // 1 hour
    });
}

// 8. Verify Login OTP / TOTP
app.post('/api/verify-login-otp', (req, res) => {
    const { challengeId, code } = req.body;
    const challenge = challenges.get(challengeId);
    
    if (!challenge) return res.status(400).json({ error: 'Challenge not found' });
    if (Date.now() > challenge.expiresAt) return res.status(400).json({ error: 'Challenge expired' });
    if (challenge.attempts >= 3) return res.status(400).json({ error: 'Max attempts reached' });

    challenge.attempts++;
    const user = users.get(challenge.identifier);

    if (challenge.type === 'totp') {
        const verified = speakeasy.totp.verify({
            secret: user.totpSecret,
            encoding: 'base32',
            token: code,
            window: 1 // Allow 1 step before/after
        });
        if (!verified) {
            return res.status(401).json({ error: `Invalid TOTP code. Attempts left: ${3 - challenge.attempts}` });
        }
    } else {
        if (challenge.code !== code) {
            return res.status(401).json({ error: `Invalid code. Attempts left: ${3 - challenge.attempts}` });
        }
    }

    challenge.status = 'verified';
    setSessionCookie(res, user);
    res.json({ message: 'Login fully verified' });
});

// Middleware for Session Auth
function requireSession(req, res, next) {
    const token = req.cookies.secureid_session;
    if (!token) return res.status(401).json({ error: 'Unauthorized: No session cookie' });

    try {
        const decoded = jwt.verify(token, SESSION_SECRET);
        req.user = decoded; // { id, email }
        next();
    } catch (err) {
        res.status(401).json({ error: 'Unauthorized: Invalid session' });
    }
}

// 9. Get User Info (/api/me)
app.get('/api/me', requireSession, (req, res) => {
    const user = users.get(req.user.email);
    if (!user) return res.status(404).json({ error: 'User not found' });
    
    // Don't send sensitive info
    res.json({
        id: user.id,
        name: user.name,
        email: user.email,
        mfaMethod: user.mfaMethod
    });
});

// 10. Logout
app.post('/api/logout', (req, res) => {
    res.clearCookie('secureid_session');
    res.json({ message: 'Logged out successfully' });
});

// 11. Issue short-lived JWT for API access
app.post('/api/token', requireSession, (req, res) => {
    // Generate a token valid for 15 minutes
    const accessToken = jwt.sign({ id: req.user.id, email: req.user.email, role: 'api_user' }, JWT_SECRET, { expiresIn: '15m' });
    res.json({ accessToken });
});

// Middleware for Bearer Token Auth
function requireBearerToken(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized: Missing or invalid Bearer token' });
    }

    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.apiUser = decoded;
        next();
    } catch (err) {
        res.status(401).json({ error: 'Unauthorized: Invalid API token' });
    }
}

// 12. Protected Resource (Requires Bearer token)
app.get('/api/protected', requireBearerToken, (req, res) => {
    res.json({
        message: 'Access granted to protected resource',
        data: {
            confidentialString: 'Alpha Bravo Charlie',
            user: req.apiUser.email,
            timestamp: new Date().toISOString()
        }
    });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
});
