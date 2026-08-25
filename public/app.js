// --- State Management ---
const state = {
    currentView: 'login', // login, register, otp, setup-mfa, dashboard
    registrationData: null,
    currentChallengeId: null,
    otpContext: null, // 'email-reg', 'sms-reg', 'login-mfa'
    mfaMethodForSetup: null, // 'totp' or 'sms'
    otpTimerInterval: null,
    resendTimerInterval: null,
    apiToken: null // Stored in memory to prevent XSS
};

// --- DOM Elements ---
const views = {
    login: document.getElementById('view-login'),
    register: document.getElementById('view-register'),
    otp: document.getElementById('view-otp'),
    setupMfa: document.getElementById('view-setup-mfa'),
    dashboard: document.getElementById('view-dashboard')
};

// Forms & Inputs
const formLogin = document.getElementById('form-login');
const formRegister = document.getElementById('form-register');
const formOtp = document.getElementById('form-otp');
const otpInputs = document.querySelectorAll('.otp-box');

// Buttons
const btnLoginSubmit = document.getElementById('btn-login-submit');
const btnRegSubmit = document.getElementById('btn-reg-submit');
const btnOtpSubmit = document.getElementById('btn-otp-submit');
const btnOtpResend = document.getElementById('btn-otp-resend');
const btnCompleteMfa = document.getElementById('btn-complete-mfa-setup');
const btnLogout = document.getElementById('btn-logout');
const btnTestJwt = document.getElementById('btn-test-jwt');

// Error & Display Elements
const loginError = document.getElementById('login-error');
const regError = document.getElementById('reg-error');
const otpError = document.getElementById('otp-error');
const mfaSetupError = document.getElementById('mfa-setup-error');
const otpTitle = document.getElementById('otp-title');
const otpSubtitle = document.getElementById('otp-subtitle');
const otpTimerDisplay = document.querySelector('#otp-timer span');

// --- Navigation & View Logic ---
function switchView(viewName) {
    Object.values(views).forEach(v => v.classList.remove('active'));
    views[viewName].classList.add('active');
    state.currentView = viewName;
    clearErrors();
    
    // Clear timers to prevent memory leaks when navigating away from OTP view
    clearInterval(state.otpTimerInterval);
    clearInterval(state.resendTimerInterval);
}

function clearErrors() {
    loginError.textContent = '';
    regError.textContent = '';
    otpError.textContent = '';
    mfaSetupError.textContent = '';
}

function showError(el, msg) {
    el.textContent = msg;
}

// Links
document.getElementById('link-to-register').addEventListener('click', (e) => {
    e.preventDefault();
    switchView('register');
});
document.getElementById('link-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    switchView('login');
});

// --- API Client ---
async function apiCall(endpoint, method = 'POST', body = null, useBearer = false) {
    const headers = { 'Content-Type': 'application/json' };
    
    if (useBearer) {
        if (state.apiToken) headers['Authorization'] = `Bearer ${state.apiToken}`;
    }

    const config = { method, headers };
    if (body) config.body = JSON.stringify(body);

    try {
        const res = await fetch(endpoint, config);
        const data = await res.json();
        
        // Handle 401 Unauthorized globally
        if (res.status === 401 && !endpoint.includes('/api/login')) {
            switchView('login');
            showError(loginError, 'Session expired. Please log in again.');
            throw new Error('Unauthorized');
        }
        
        if (!res.ok) throw new Error(data.error || 'API Error');
        return data;
    } catch (err) {
        throw err;
    }
}

// --- Timers ---
function startOtpTimers(durationSeconds = 165, resendCooldown = 25) { // 02:45 and 00:25
    clearInterval(state.otpTimerInterval);
    clearInterval(state.resendTimerInterval);

    // Expiration Timer
    let expSeconds = durationSeconds;
    const otpTimerEl = document.getElementById('otp-timer');
    otpTimerEl.classList.remove('urgent');
    
    state.otpTimerInterval = setInterval(() => {
        expSeconds--;
        if (expSeconds <= 0) {
            clearInterval(state.otpTimerInterval);
            otpTimerDisplay.textContent = '00:00';
            showError(otpError, 'OTP Expired. Please request a new one.');
            btnOtpSubmit.disabled = true;
            return;
        }
        
        if (expSeconds <= 60) otpTimerEl.classList.add('urgent');
        
        const m = Math.floor(expSeconds / 60).toString().padStart(2, '0');
        const s = (expSeconds % 60).toString().padStart(2, '0');
        otpTimerDisplay.textContent = `${m}:${s}`;
    }, 1000);

    // Resend Cooldown
    let resendSeconds = resendCooldown;
    btnOtpResend.disabled = true;
    
    state.resendTimerInterval = setInterval(() => {
        resendSeconds--;
        if (resendSeconds <= 0) {
            clearInterval(state.resendTimerInterval);
            btnOtpResend.textContent = 'Resend Code';
            btnOtpResend.disabled = false;
        } else {
            const s = resendSeconds.toString().padStart(2, '0');
            btnOtpResend.textContent = `Resend Code (Wait 00:${s})`;
        }
    }, 1000);
}

// --- Registration Flow ---

// 1. Password Strength
const inputRegPassword = document.getElementById('reg-password');
const checkLen = document.getElementById('check-length');
const checkNum = document.getElementById('check-number');
const checkSpec = document.getElementById('check-special');

inputRegPassword.addEventListener('input', (e) => {
    const val = e.target.value;
    const isLen = val.length >= 8;
    const isNum = /\d/.test(val);
    const isSpec = /[^a-zA-Z0-9]/.test(val);

    checkLen.classList.toggle('valid', isLen);
    checkNum.classList.toggle('valid', isNum);
    checkSpec.classList.toggle('valid', isSpec);

    btnRegSubmit.disabled = !(isLen && isNum && isSpec);
});

// 2. Submit Registration Details
formRegister.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('reg-name').value;
    const email = document.getElementById('reg-email').value;
    const password = inputRegPassword.value;

    try {
        btnLoginSubmit.disabled = true;
        const res = await apiCall('/api/register', 'POST', { name, email, password });
        
        state.registrationData = { name, email };
        state.currentChallengeId = res.challengeId;
        state.otpContext = 'email-reg';
        
        setupOtpScreen('Verify Email', `We sent a 6-digit code to ${email}`);
    } catch (err) {
        showError(regError, err.message);
    } finally {
        btnLoginSubmit.disabled = false;
    }
});

// --- OTP Input Logic ---
otpInputs.forEach((input, index) => {
    input.addEventListener('input', (e) => {
        if (e.target.value.length > 1) {
            e.target.value = e.target.value.slice(0, 1);
        }
        if (e.target.value && index < 5) {
            otpInputs[index + 1].focus();
        }
    });

    input.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !e.target.value && index > 0) {
            otpInputs[index - 1].focus();
        }
    });

    input.addEventListener('paste', (e) => {
        e.preventDefault();
        const pastedData = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
        for (let i = 0; i < pastedData.length; i++) {
            otpInputs[i].value = pastedData[i];
        }
        if (pastedData.length > 0) {
            const focusIndex = Math.min(pastedData.length, 5);
            otpInputs[focusIndex].focus();
        }
    });
});

function getOtpValue() {
    return Array.from(otpInputs).map(i => i.value).join('');
}

function clearOtpInputs() {
    otpInputs.forEach(i => i.value = '');
    otpInputs[0].focus();
}

function setupOtpScreen(title, subtitle) {
    otpTitle.textContent = title;
    otpSubtitle.textContent = subtitle;
    clearOtpInputs();
    btnOtpSubmit.disabled = false;
    switchView('otp');
    startOtpTimers();
}

// Handle OTP Submit
formOtp.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = getOtpValue();
    if (code.length < 6) return showError(otpError, 'Please enter a 6-digit code.');

    try {
        btnOtpSubmit.disabled = true;
        let endpoint = '';
        
        if (state.otpContext === 'email-reg') endpoint = '/api/verify-email-otp';
        else if (state.otpContext === 'sms-reg') endpoint = '/api/verify-sms-otp';
        else if (state.otpContext === 'login-mfa') endpoint = '/api/verify-login-otp';

        await apiCall(endpoint, 'POST', { challengeId: state.currentChallengeId, code });
        
        // Success routing
        if (state.otpContext === 'email-reg') {
            // Next step: SMS Verification (simulate prompting for phone number, 
            // for brevity we'll just auto-trigger sms sending here using a dummy number)
            const smsRes = await apiCall('/api/send-sms-otp', 'POST', { phone: '1234567890', email: state.registrationData.email });
            state.currentChallengeId = smsRes.challengeId;
            state.otpContext = 'sms-reg';
            setupOtpScreen('Verify SMS', 'We sent a 6-digit code to your phone.');
        } else if (state.otpContext === 'sms-reg') {
            // Next step: MFA Setup Selection
            switchView('setupMfa');
        } else if (state.otpContext === 'login-mfa') {
            // Success Login -> Dashboard
            loadDashboard();
        }
    } catch (err) {
        showError(otpError, err.message);
        clearOtpInputs();
    } finally {
        btnOtpSubmit.disabled = false;
    }
});

// Handle Resend
btnOtpResend.addEventListener('click', async () => {
    try {
        let endpoint = '';
        let body = {};
        
        if (state.otpContext === 'email-reg') {
            endpoint = '/api/send-email-otp';
            body = { email: state.registrationData.email };
        } else if (state.otpContext === 'sms-reg') {
            endpoint = '/api/send-sms-otp';
            body = { phone: '1234567890', email: state.registrationData.email };
        } else if (state.otpContext === 'login-mfa') {
            // Cannot easily resend login MFA here without restarting login flow
            return alert('Please restart login to resend MFA.');
        }

        const res = await apiCall(endpoint, 'POST', body);
        state.currentChallengeId = res.challengeId;
        startOtpTimers();
        clearOtpInputs();
        showError(otpError, ''); // clear errors
    } catch (err) {
        showError(otpError, err.message);
    }
});

// --- MFA Setup Flow ---
document.querySelectorAll('.mfa-option').forEach(opt => {
    opt.addEventListener('click', () => {
        document.querySelectorAll('.mfa-option').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        state.mfaMethodForSetup = opt.dataset.method;
        btnCompleteMfa.style.display = 'block';
    });
});

btnCompleteMfa.addEventListener('click', async () => {
    try {
        const res = await apiCall('/api/setup-mfa', 'POST', { 
            email: state.registrationData.email, 
            method: state.mfaMethodForSetup 
        });

        if (state.mfaMethodForSetup === 'totp') {
            // Show QR Code
            const area = document.getElementById('mfa-setup-area');
            area.style.display = 'block';
            area.innerHTML = `
                <p>Scan this QR code with your authenticator app:</p>
                <img src="${res.qrCode}" alt="TOTP QR Code" style="margin: 10px 0; max-width: 150px;">
                <p style="font-size: 0.8rem; color: #666;">Manual Key: ${res.secret}</p>
                <button class="btn-primary" id="btn-finish-setup" style="margin-top:10px">I have scanned it</button>
            `;
            btnCompleteMfa.style.display = 'none';
            document.getElementById('btn-finish-setup').addEventListener('click', () => {
                alert('Registration Complete! Please log in.');
                switchView('login');
            });
        } else {
            alert('Registration Complete! Please log in.');
            switchView('login');
        }
    } catch (err) {
        showError(mfaSetupError, err.message);
    }
});


// --- Login Flow ---
formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    try {
        btnLoginSubmit.disabled = true;
        const res = await apiCall('/api/login', 'POST', { email, password });
        
        if (res.mfaRequired) {
            state.currentChallengeId = res.challengeId;
            state.otpContext = 'login-mfa';
            
            let subtitle = res.method === 'totp' 
                ? 'Enter the 6-digit code from your authenticator app.'
                : `We sent a 6-digit code to your ${res.method}.`;
            
            setupOtpScreen('Two-Factor Authentication', subtitle);
        } else {
            loadDashboard();
        }
    } catch (err) {
        showError(loginError, err.message);
    } finally {
        btnLoginSubmit.disabled = false;
    }
});

// --- Dashboard Flow ---
async function loadDashboard() {
    try {
        const user = await apiCall('/api/me', 'GET');
        document.getElementById('dash-name').textContent = user.name;
        document.getElementById('dash-email').textContent = user.email;
        document.getElementById('dash-mfa').textContent = (user.mfaMethod || 'None').toUpperCase();
        switchView('dashboard');
    } catch (err) {
        // Handled by global 401 interceptor
    }
}

btnLogout.addEventListener('click', async () => {
    try {
        await apiCall('/api/logout', 'POST');
        state.apiToken = null; // Clear in-memory token
        switchView('login');
    } catch (err) {
        // Silently handle logout error
    }
});

btnTestJwt.addEventListener('click', async () => {
    const resultEl = document.getElementById('jwt-result');
    resultEl.style.display = 'block';
    resultEl.textContent = 'Fetching token...';

    try {
        // 1. Get Token
        const tokenRes = await apiCall('/api/token', 'POST');
        state.apiToken = tokenRes.accessToken;
        
        // 2. Use Token
        const protectedRes = await apiCall('/api/protected', 'GET', null, true);
        resultEl.textContent = JSON.stringify(protectedRes, null, 2);
    } catch (err) {
        resultEl.textContent = `Error: ${err.message}`;
    }
});

// Initial load check
window.addEventListener('DOMContentLoaded', async () => {
    // Try to load dashboard if session cookie exists
    try {
        await apiCall('/api/me', 'GET');
        loadDashboard(); // If successful, show dashboard
    } catch (e) {
        // Normal, stay on login
    }
});
