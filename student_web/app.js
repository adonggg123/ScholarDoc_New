// ScholarDoc Unified Web Login Controller
import {
    isFirstLoginRecordCompleted,
    collectStudentIdVariants,
    doesPasswordMatchStudentId,
    buildStudentPasswordCandidates,
    buildStudentCandidateEmails,
    canAutoProvisionStudentAccount,
    hasLinkedAuthUid,
} from './js/student_auth_helpers.js';

const supabaseUrl = 'https://ywavesulvkqwpsejprxp.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3YXZlc3Vsdmtxd3BzZWpwcnhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyNTQ5NjcsImV4cCI6MjA5NjgzMDk2N30.2PdPn3Z88Hn0q_1AUlSFjv94wxKSvZaPa_fi2umKHbk';

// Isolated storage keys per role
const SUPERADMIN_STORAGE_KEY = 'scholardoc_superadmin_auth_token';
const ADMIN_STORAGE_KEY = 'scholardoc_admin_auth_token';
const STUDENT_STORAGE_KEY = 'scholardoc_student_auth_token';

// During login check, avoid auto-writing to shared storage until role is verified
const supabaseClient = window.supabase ? window.supabase.createClient(supabaseUrl, supabaseKey, {
    auth: {
        persistSession: false,
        autoRefreshToken: false
    }
}) : null;

// Initialize Lucide Icons
if (window.lucide) {
    lucide.createIcons();
}

// DOM Elements
const loginForm = document.getElementById('loginForm');
const identifierInput = document.getElementById('username') || document.getElementById('studentId');
const passwordInput = document.getElementById('password');
const togglePwdBtn = document.getElementById('togglePwd');
const loginBtn = document.getElementById('loginBtn');
const loginBtnText = document.getElementById('loginBtnText');
const loginBtnIcon = document.getElementById('loginBtnIcon');
const loginSpinner = document.getElementById('loginSpinner');

// Password toggle
let obscurePassword = true;
if (togglePwdBtn && passwordInput) {
    togglePwdBtn.addEventListener('click', () => {
        obscurePassword = !obscurePassword;
        passwordInput.type = obscurePassword ? 'password' : 'text';
        togglePwdBtn.innerHTML = '';
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', obscurePassword ? 'eye-off' : 'eye');
        togglePwdBtn.appendChild(icon);
        if (window.lucide) lucide.createIcons();
    });
}

// Toast notification helper for general authentication errors
function showError(message) {
    const existing = document.querySelector('.error-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'error-toast';
    toast.innerHTML = `
        <div class="toast-icon-box">
            <i data-lucide="alert-circle"></i>
        </div>
        <div class="toast-body">
            <div class="toast-title">Sign In Failed</div>
            <div class="toast-msg">${message}</div>
        </div>
        <button type="button" class="toast-close-btn" aria-label="Dismiss">&times;</button>
    `;
    document.body.appendChild(toast);
    if (window.lucide) lucide.createIcons();

    // Trigger entrance transition
    requestAnimationFrame(() => {
        toast.classList.add('toast-show');
    });

    const closeBtn = toast.querySelector('.toast-close-btn');
    const dismissToast = () => {
        toast.classList.remove('toast-show');
        setTimeout(() => toast.remove(), 300);
    };
    if (closeBtn) closeBtn.onclick = dismissToast;

    setTimeout(() => {
        if (document.body.contains(toast)) {
            dismissToast();
        }
    }, 6000);
}

// Modern, educational Grantee Access Denied Modal presenter
function showGranteeAccessDeniedModal(enteredId) {
    const cleanId = (enteredId || '').trim();

    let modal = document.getElementById('granteeDeniedModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'granteeDeniedModal';
        modal.className = 'grantee-modal-backdrop';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-hidden', 'true');
        modal.innerHTML = `
            <div class="grantee-modal-card">
                <div class="grantee-modal-handle"></div>
                <button type="button" class="grantee-modal-close" id="granteeModalCloseBtn" aria-label="Close modal">
                    <i data-lucide="x"></i>
                </button>
                <div class="grantee-hero-icon-wrapper">
                    <div class="grantee-hero-icon">
                        <i data-lucide="shield-alert"></i>
                    </div>
                </div>
                <div class="grantee-eyebrow-wrapper">
                    <span class="grantee-eyebrow-badge">
                        <i data-lucide="lock"></i> OFFICIAL GRANTEE RESTRICTION
                    </span>
                </div>
                <h2 class="grantee-modal-title">Grantee Record Not Found</h2>
                <p class="grantee-modal-subtitle">
                    ScholarDoc is strictly reserved for verified scholars listed in the official scholarship database.
                </p>
                <div class="grantee-id-box">
                    <div class="grantee-id-content">
                        <i data-lucide="badge-check" class="grantee-id-icon"></i>
                        <span class="grantee-id-label">Entered ID:</span>
                        <strong class="grantee-id-value" id="granteeModalEnteredId">None provided</strong>
                    </div>
                    <span class="grantee-status-badge">Not in Masterlist</span>
                </div>
                <div class="grantee-info-card">
                    <div class="grantee-card-header">
                        <i data-lucide="info" class="text-primary-navy"></i>
                        <h4>Why was access denied?</h4>
                    </div>
                    <div class="grantee-bullet">
                        <i data-lucide="graduation-cap"></i>
                        <div>
                            <strong>Eligible Grantees Only</strong>
                            <p>Only officially enrolled scholars (TES, UniFAST, and university grant recipients) can sign in to submit documents and verify Landbank accounts.</p>
                        </div>
                    </div>
                    <div class="grantee-bullet">
                        <i data-lucide="file-spreadsheet"></i>
                        <div>
                            <strong>Official Masterlist Sync</strong>
                            <p>Your student credentials do not match any active record in the verified grantee billing registry for AY 2026-2027.</p>
                        </div>
                    </div>
                </div>
                <div class="grantee-action-card">
                    <div class="grantee-card-header text-amber">
                        <i data-lucide="help-circle"></i>
                        <h4>What can you do?</h4>
                    </div>
                    <ol class="grantee-steps-list">
                        <li>Double-check your entered Student ID for any typographical error.</li>
                        <li>If you are a qualified grantee, visit the Scholarship & Student Affairs Unit at USTP Oroquieta Campus (Mobod).</li>
                        <li>Or contact the scholarship coordinator via email:</li>
                    </ol>
                    <div class="grantee-email-wrapper">
                        <button type="button" class="grantee-email-chip" id="granteeCopyEmailBtn" title="Click to copy email address">
                            <i data-lucide="mail"></i>
                            <span>scholarships.oroquieta@ustp.edu.ph</span>
                            <i data-lucide="copy" class="copy-icon"></i>
                        </button>
                        <span id="granteeCopyFeedback" class="copy-feedback-pill hidden">Copied to clipboard!</span>
                    </div>
                </div>
                <div class="grantee-modal-actions">
                    <button type="button" class="grantee-btn-primary" id="granteeRetryBtn">
                        <i data-lucide="refresh-cw"></i> Check & Re-enter Student ID
                    </button>
                    <button type="button" class="grantee-btn-secondary" id="granteeDismissBtn">
                        Dismiss
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    // Populate dynamic student ID
    const enteredIdEl = modal.querySelector('#granteeModalEnteredId');
    if (enteredIdEl) {
        enteredIdEl.textContent = cleanId || 'None provided';
    }

    if (window.lucide) lucide.createIcons();

    // Show modal with animation
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');

    const closeModal = () => {
        modal.classList.remove('active');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-open');
    };

    const closeBtn = modal.querySelector('#granteeModalCloseBtn');
    if (closeBtn) closeBtn.onclick = closeModal;

    const dismissBtn = modal.querySelector('#granteeDismissBtn');
    if (dismissBtn) dismissBtn.onclick = closeModal;

    // Retry action: close modal, focus Student ID field, select text for immediate re-entry
    const retryBtn = modal.querySelector('#granteeRetryBtn');
    if (retryBtn) {
        retryBtn.onclick = () => {
            closeModal();
            if (identifierInput) {
                identifierInput.focus();
                identifierInput.select();
            }
        };
    }

    // One-tap copyable email button
    const copyBtn = modal.querySelector('#granteeCopyEmailBtn');
    const feedback = modal.querySelector('#granteeCopyFeedback');
    if (copyBtn) {
        copyBtn.onclick = async () => {
            const email = 'scholarships.oroquieta@ustp.edu.ph';
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(email);
                } else {
                    const ta = document.createElement('textarea');
                    ta.value = email;
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    ta.remove();
                }
                if (feedback) {
                    feedback.classList.remove('hidden');
                    setTimeout(() => feedback.classList.add('hidden'), 2500);
                }
            } catch (_) {
                if (feedback) {
                    feedback.textContent = 'Copied!';
                    feedback.classList.remove('hidden');
                    setTimeout(() => feedback.classList.add('hidden'), 2500);
                }
            }
        };
    }

    // Close on outside click
    modal.onclick = (e) => {
        if (e.target === modal) {
            closeModal();
        }
    };

    // Close on Escape key
    const onKeydown = (e) => {
        if (e.key === 'Escape' && modal.classList.contains('active')) {
            closeModal();
            document.removeEventListener('keydown', onKeydown);
        }
    };
    document.addEventListener('keydown', onKeydown);
}

// Interactive First-Login OTP Delivery Method (SMS or Email) Selection Modal presenter
function showOtpChannelSelectionModal(cleanId, password, otpData) {
    let modal = document.getElementById('otpChannelModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'otpChannelModal';
        modal.className = 'grantee-modal-backdrop';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-hidden', 'true');
        modal.innerHTML = `
            <div class="grantee-modal-card channel-modal-card">
                <div class="grantee-modal-handle"></div>
                <button type="button" class="grantee-modal-close" id="otpChannelModalCloseBtn" aria-label="Close modal">
                    <i data-lucide="x"></i>
                </button>

                <div class="grantee-hero-icon-wrapper">
                    <div class="grantee-hero-icon" style="background: linear-gradient(135deg, rgba(10,25,49,0.08) 0%, rgba(245,176,37,0.18) 100%); border-color: rgba(245,176,37,0.45); color: #0A1931;">
                        <i data-lucide="shield-check" style="color: #0A1931;"></i>
                    </div>
                </div>

                <div class="grantee-eyebrow-wrapper">
                    <span class="grantee-eyebrow-badge" style="background: #FFFBEB; border-color: #FDE68A; color: #92400E;">
                        <i data-lucide="key-round" style="color: #F59E0B;"></i> FIRST-TIME LOGIN SECURITY SETUP
                    </span>
                </div>

                <h2 class="grantee-modal-title" style="text-align: center;">Choose Verification Method</h2>
                <p class="grantee-modal-subtitle" style="text-align: center; margin-bottom: 18px;">
                    Welcome, <strong id="channelStudentName">Student Scholar</strong>! For your account protection, select where you would like to receive your 6-digit one-time password (OTP):
                </p>

                <div class="alert-banner error hidden" id="channelModalError" style="margin-bottom: 16px;">
                    <i data-lucide="alert-circle"></i>
                    <span id="channelModalErrorMsg"></span>
                </div>

                <div class="channel-options-group" role="radiogroup" aria-label="Verification delivery method">
                    <!-- SMS Card -->
                    <label class="channel-option-card selected" id="smsOptionCard" for="channelRadioSms">
                        <input type="radio" name="otpDeliveryChannel" id="channelRadioSms" value="sms" checked>
                        <div class="channel-icon-box">
                            <i data-lucide="message-square"></i>
                        </div>
                        <div class="channel-text-content">
                            <div class="channel-header-row">
                                <span class="channel-name">SMS / Mobile Number</span>
                                <span class="channel-badge instant-badge" id="smsBadgeLabel">Instant SMS</span>
                            </div>
                            <div class="channel-target" id="channelDisplayPhone">Loading mobile...</div>
                            <div class="channel-desc">Dispatched directly to your registered mobile number</div>
                        </div>
                        <div class="channel-radio-indicator">
                            <i data-lucide="check"></i>
                        </div>
                    </label>

                    <!-- Email Card -->
                    <label class="channel-option-card" id="emailOptionCard" for="channelRadioEmail">
                        <input type="radio" name="otpDeliveryChannel" id="channelRadioEmail" value="email">
                        <div class="channel-icon-box">
                            <i data-lucide="mail"></i>
                        </div>
                        <div class="channel-text-content">
                            <div class="channel-header-row">
                                <span class="channel-name">Email Address</span>
                                <span class="channel-badge official-badge" id="emailBadgeLabel">Official Email</span>
                            </div>
                            <div class="channel-target" id="channelDisplayEmail">Loading email...</div>
                            <div class="channel-desc">Dispatched to your registered scholar email address</div>
                        </div>
                        <div class="channel-radio-indicator">
                            <i data-lucide="check"></i>
                        </div>
                    </label>
                </div>

                <div class="channel-security-note">
                    <i data-lucide="lock"></i>
                    <span>Your OTP code is single-use and will remain valid for 10 minutes.</span>
                </div>

                <div class="grantee-modal-actions" style="margin-top: 18px;">
                    <button type="button" class="grantee-btn-primary" id="btnSendOtpChoice">
                        <span id="btnSendOtpChoiceText"><i data-lucide="send" style="width:16px;height:16px;margin-right:6px;vertical-align:-2px;"></i> Send Verification Code</span>
                        <div class="spinner hidden" id="btnSendOtpSpinner"></div>
                    </button>
                    <button type="button" class="grantee-btn-secondary" id="btnCancelChannelSelection">
                        Back to Login
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    // Populate data
    const nameEl = modal.querySelector('#channelStudentName');
    const phoneEl = modal.querySelector('#channelDisplayPhone');
    const emailEl = modal.querySelector('#channelDisplayEmail');
    const smsCard = modal.querySelector('#smsOptionCard');
    const emailCard = modal.querySelector('#emailOptionCard');
    const smsRadio = modal.querySelector('#channelRadioSms');
    const emailRadio = modal.querySelector('#channelRadioEmail');
    const smsBadge = modal.querySelector('#smsBadgeLabel');
    const emailBadge = modal.querySelector('#emailBadgeLabel');
    const errorBox = modal.querySelector('#channelModalError');
    const errorMsg = modal.querySelector('#channelModalErrorMsg');
    const sendBtn = modal.querySelector('#btnSendOtpChoice');
    const sendBtnText = modal.querySelector('#btnSendOtpChoiceText');
    const sendBtnSpinner = modal.querySelector('#btnSendOtpSpinner');
    const closeBtn = modal.querySelector('#otpChannelModalCloseBtn');
    const cancelBtn = modal.querySelector('#btnCancelChannelSelection');

    if (errorBox) errorBox.classList.add('hidden');

    if (nameEl) nameEl.textContent = otpData.fullName || 'Student Scholar';
    if (phoneEl) phoneEl.textContent = otpData.maskedPhone || 'Not registered';
    if (emailEl) emailEl.textContent = otpData.maskedEmail || 'Not registered';

    const canSms = Boolean(otpData.availableChannels && otpData.availableChannels.sms);
    const canEmail = Boolean(otpData.availableChannels && otpData.availableChannels.email);

    if (smsCard && smsRadio) {
        if (!canSms) {
            smsCard.classList.add('disabled');
            smsRadio.disabled = true;
            if (smsBadge) {
                smsBadge.textContent = 'Unavailable';
                smsBadge.className = 'channel-badge unavailable-badge';
            }
        } else {
            smsCard.classList.remove('disabled');
            smsRadio.disabled = false;
            if (smsBadge) {
                smsBadge.textContent = 'Instant SMS';
                smsBadge.className = 'channel-badge instant-badge';
            }
        }
    }

    if (emailCard && emailRadio) {
        if (!canEmail) {
            emailCard.classList.add('disabled');
            emailRadio.disabled = true;
            if (emailBadge) {
                emailBadge.textContent = 'Unavailable';
                emailBadge.className = 'channel-badge unavailable-badge';
            }
        } else {
            emailCard.classList.remove('disabled');
            emailRadio.disabled = false;
            if (emailBadge) {
                emailBadge.textContent = 'Official Email';
                emailBadge.className = 'channel-badge official-badge';
            }
        }
    }

    // Default selection: choose SMS if available, otherwise Email
    let currentSelected = canSms ? 'sms' : (canEmail ? 'email' : 'sms');
    const updateSelection = (channel) => {
        currentSelected = channel;
        if (channel === 'sms' && canSms) {
            smsCard?.classList.add('selected');
            emailCard?.classList.remove('selected');
            if (smsRadio) smsRadio.checked = true;
            if (emailRadio) emailRadio.checked = false;
        } else if (channel === 'email' && canEmail) {
            emailCard?.classList.add('selected');
            smsCard?.classList.remove('selected');
            if (emailRadio) emailRadio.checked = true;
            if (smsRadio) smsRadio.checked = false;
        }
    };
    updateSelection(currentSelected);

    if (smsCard && canSms) {
        smsCard.onclick = () => updateSelection('sms');
    }
    if (emailCard && canEmail) {
        emailCard.onclick = () => updateSelection('email');
    }

    if (window.lucide) lucide.createIcons();

    // Show modal
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');

    const closeModal = () => {
        modal.classList.remove('active');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-open');
    };

    if (closeBtn) closeBtn.onclick = closeModal;
    if (cancelBtn) cancelBtn.onclick = closeModal;

    // Send Button click handler
    if (sendBtn) {
        sendBtn.onclick = async () => {
            if (errorBox) errorBox.classList.add('hidden');
            if (sendBtn) sendBtn.disabled = true;
            if (sendBtnText) sendBtnText.classList.add('hidden');
            if (sendBtnSpinner) sendBtnSpinner.classList.remove('hidden');

            try {
                const res = await fetch('/api/auth/student-login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        studentId: cleanId,
                        password: password,
                        channel: currentSelected
                    })
                });

                const data = await res.json();

                if (!res.ok || data.requiresOtp !== true) {
                    throw new Error(data.error || data.message || ('Failed to send OTP via ' + currentSelected.toUpperCase() + '.'));
                }

                // Store in session storage
                try {
                    sessionStorage.setItem('scholardoc_pending_otp_student', JSON.stringify({
                        studentId: cleanId,
                        password: password,
                        channel: data.channel || currentSelected,
                        maskedPhone: data.maskedPhone || otpData.maskedPhone,
                        maskedEmail: data.maskedEmail || otpData.maskedEmail,
                        availableChannels: data.availableChannels || otpData.availableChannels,
                        deliveryStatus: data.deliveryStatus || 'sent',
                        deliveryMessage: data.deliveryMessage || null,
                        deliveryError: data.deliveryError || null,
                        channelCooldowns: data.channelCooldowns || null,
                        challengeToken: data.challengeToken || null,
                        expiresIn: data.expiresIn || 600,
                        resendCooldown: data.resendCooldown || 30
                    }));
                } catch (_) {}

                // Redirect to OTP verification page
                window.location.href = '/otp.html?student_id=' + encodeURIComponent(cleanId) + '&channel=' + encodeURIComponent(data.channel || currentSelected);

            } catch (err) {
                if (errorBox && errorMsg) {
                    errorMsg.textContent = err.message || 'An error occurred while dispatching the OTP. Please try again.';
                    errorBox.classList.remove('hidden');
                }
                if (sendBtn) sendBtn.disabled = false;
                if (sendBtnText) sendBtnText.classList.remove('hidden');
                if (sendBtnSpinner) sendBtnSpinner.classList.add('hidden');
            }
        };
    }
}


function setLoading(loading) {
    if (loginBtn) loginBtn.disabled = loading;
    if (loginBtnText) loginBtnText.style.display = loading ? 'none' : 'block';
    if (loginBtnIcon) loginBtnIcon.style.display = loading ? 'none' : 'block';
    if (loginSpinner) loginSpinner.classList.toggle('hidden', !loading);
}

// Helper to format password to satisfy Supabase Auth's minimum 6-character requirement
function formatAuthPassword(pwd) {
    const clean = (pwd || '').trim();
    if (clean.length > 0 && clean.length < 6) {
        return clean.padStart(6, '0');
    }
    return clean;
}

// Helper email formatters
function getAdminEmail(raw) {
    const clean = raw.trim().toLowerCase();
    if (clean.includes('@')) return clean;
    if (clean === 'superadmin') return 'superadmin@scholardoc.com';
    if (clean === 'admin') return 'admin@scholardoc.com';
    return `${clean}@scholardoc.com`;
}

function getStudentEmail(raw) {
    const clean = raw.trim();
    if (clean.includes('@')) return clean;
    return `${clean.replaceAll(' ', '_')}@scholardoc.com`;
}

function formatPostgrestValue(val) {
    const s = String(val || '').trim();
    if (/[(),."\\]/.test(s)) {
        return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    }
    return s;
}

/**
 * Validates whether an identifier belongs to an authorized student grantee in student_grantees.
 * Returns the grantee record if eligible, or null if not in student_grantees.
 */
async function checkGranteeRecord(identifier) {
    if (!identifier) return null;
    const cleanId = String(identifier).trim();
    if (!cleanId) return null;
    const cleanNo = cleanId.replace(/[- ]/g, '');

    // 1. Try server backend endpoint first if available
    try {
        const res = await fetch('/api/auth/validate-grantee', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: cleanId })
        });
        if (res.ok) {
            const data = await res.json();
            if (data && data.isEligible && data.grantee) {
                return data.grantee;
            } else if (data && data.isEligible === false) {
                return null;
            }
        } else if (res.status === 403) {
            return null;
        }
    } catch (_) {}

    // 2. Direct Supabase query fallback strictly on student_grantees table
    if (!supabaseClient) return null;
    try {
        const safeId = formatPostgrestValue(cleanId);
        const filterTerms = [
            `student_no.eq.${safeId}`,
            `studentId.eq.${safeId}`
        ];
        if (cleanNo && cleanNo !== cleanId) {
            const safeNo = formatPostgrestValue(cleanNo);
            filterTerms.push(`student_no.eq.${safeNo}`);
            filterTerms.push(`studentId.eq.${safeNo}`);
        }
        if (cleanId.includes('@')) {
            filterTerms.push(`email_address.eq.${safeId}`);
            filterTerms.push(`email.eq.${safeId}`);
        }
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)) {
            filterTerms.push(`id.eq.${cleanId}`);
            filterTerms.push(`uid.eq.${cleanId}`);
        }

        const { data, error } = await supabaseClient
            .from('student_grantees')
            .select('*')
            .or(filterTerms.join(','))
            .limit(1);

        if (!error && data && data.length > 0) {
            return data[0];
        }
    } catch (e) {
        console.error('Error querying student_grantees table:', e);
    }

    return null;
}

// Role normalization helpers to ensure strict role verification
const SYSTEM_ADMIN_EMAILS = new Set([
    'admin@scholardoc.com',
    'superadmin@scholardoc.com',
    'registrar@scholardoc.com'
]);

function normalizeAdminRole(role) {
    const r = String(role || '').trim().toLowerCase();
    if (r === 'super admin' || r === 'superadmin' || r === 'super_admin') return 'Super Admin';
    if (r === 'admin' || r === 'registrar') return 'Admin';
    return null;
}

function isSystemAdminEmail(email) {
    return SYSTEM_ADMIN_EMAILS.has(String(email || '').trim().toLowerCase());
}

// Automatic Routing Helper based on Database Role
async function routeUserByRole(authUser, rawIdentifier, authSession, options = {}) {
    const uid = authUser.id;
    const userEmail = (authUser.email || '').trim().toLowerCase();
    const metadataRole = String(authUser.user_metadata?.role || '').trim().toLowerCase();

    const routeToStudentDashboard = async (studentData) => {
        // Log student activity
        try {
            await supabaseClient.from('audit_logs').insert({
                action: 'Logged in via Portal',
                userName: studentData?.full_name || studentData?.fullName || 'Student Grantee',
                role: 'Student',
                studentId: studentData?.student_no || studentData?.studentId || rawIdentifier,
            });
        } catch (_) {}

        await new Promise(r => setTimeout(r, 300));

        const primaryStudentId = studentData?.student_no || studentData?.studentId || rawIdentifier;

        // Save Student session to student storage key
        if (authSession) {
            try {
                localStorage.setItem(STUDENT_STORAGE_KEY, JSON.stringify(authSession));
                sessionStorage.setItem(STUDENT_STORAGE_KEY, JSON.stringify(authSession));
            } catch (_) {}
        }
        try {
            if (primaryStudentId) {
                localStorage.setItem('scholardoc_student_id', primaryStudentId);
                sessionStorage.setItem('scholardoc_student_id', primaryStudentId);
            }
        } catch (_) {}

        // Route to Student Dashboard with session tokens in hash
        const tokenHash = authSession ? `#access_token=${encodeURIComponent(authSession.access_token)}&refresh_token=${encodeURIComponent(authSession.refresh_token)}&student_id=${encodeURIComponent(primaryStudentId)}` : '';

        if (window.location.protocol === 'file:') {
            const isSubdir = /\/(admin_web|superadmin_web|student_web)\//i.test(window.location.pathname);
            window.location.href = `${isSubdir ? '../' : ''}student_web/dashboard.html${tokenHash}`;
        } else {
            window.location.href = `/student_web/dashboard.html${tokenHash}`;
        }
    };

    // 1. If authenticated via student login flow or user metadata explicitly marks Student
    if (options.loginType === 'student' || metadataRole === 'student') {
        let studentData = options.granteeRecord || await checkGranteeRecord(uid);
        if (!studentData) {
            studentData = await checkGranteeRecord(rawIdentifier);
        }
        if (!studentData && userEmail) {
            studentData = await checkGranteeRecord(userEmail);
        }

        if (!studentData) {
            try {
                await supabaseClient.auth.signOut();
                localStorage.removeItem(STUDENT_STORAGE_KEY);
                sessionStorage.removeItem(STUDENT_STORAGE_KEY);
            } catch (_) {}
            throw new Error(`Access denied. Student ID "${rawIdentifier}" is not registered as an eligible grantee in the scholarship database. Only official student grantees can log in.`);
        }

        await routeToStudentDashboard(studentData);
        return;
    }

    // 2. Check if user exists in admins table with a valid admin role
    let adminData = null;
    try {
        const { data: adminRows } = await supabaseClient
            .from('admins')
            .select('*')
            .or(`uid.eq.${uid},email.eq.${userEmail}`)
            .limit(1);
        if (adminRows && adminRows.length > 0) {
            adminData = adminRows[0];
        }
    } catch (_) {}

    // 3. Check if user is a student grantee (unless logging in with a dedicated system admin email)
    if (!isSystemAdminEmail(userEmail)) {
        let studentData = options.granteeRecord || await checkGranteeRecord(uid);
        if (!studentData) {
            studentData = await checkGranteeRecord(rawIdentifier);
        }
        if (!studentData && userEmail) {
            studentData = await checkGranteeRecord(userEmail);
        }
        if (studentData) {
            await routeToStudentDashboard(studentData);
            return;
        }
    }

    // 4. Verify explicit admin role (never infer admin from arbitrary email substring)
    const verifiedAdminRole =
        normalizeAdminRole(adminData?.role) ||
        normalizeAdminRole(authUser?.user_metadata?.role) ||
        (userEmail === 'superadmin@scholardoc.com'
            ? 'Super Admin'
            : (isSystemAdminEmail(userEmail) ? 'Admin' : null));

    if (!verifiedAdminRole) {
        try {
            await supabaseClient.auth.signOut();
            localStorage.removeItem(STUDENT_STORAGE_KEY);
            sessionStorage.removeItem(STUDENT_STORAGE_KEY);
        } catch (_) {}
        throw new Error(`Access denied. Account "${rawIdentifier}" is not authorized as an administrator or eligible student grantee.`);
    }

    // User is verified Admin / Super Admin
    const isSuper = verifiedAdminRole === 'Super Admin';
    const roleLabel = isSuper ? 'Super Admin' : (adminData?.role || 'Admin');
    const adminName = adminData?.username || (isSuper ? 'Super Admin' : 'Admin');

    try {
        await supabaseClient.from('audit_logs').insert({
            action: 'Logged in via Admin Portal',
            userName: adminName,
            role: roleLabel,
            studentId: isSuper ? 'superadmin' : 'admin',
        });
    } catch (_) {}

    // Persist session to the specific role's isolated storage
    if (authSession) {
        try {
            if (isSuper) {
                localStorage.setItem(SUPERADMIN_STORAGE_KEY, JSON.stringify(authSession));
                sessionStorage.setItem(SUPERADMIN_STORAGE_KEY, JSON.stringify(authSession));
            } else {
                localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(authSession));
                sessionStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(authSession));
            }
        } catch (_) {}
    }

    await new Promise(r => setTimeout(r, 300));

    // Route to respective portal
    if (isSuper) {
        if (window.location.protocol === 'file:') {
            const isSubdir = /\/(admin_web|superadmin_web|student_web)\//i.test(window.location.pathname);
            window.location.href = `${isSubdir ? '../' : ''}superadmin_web/superadmin.html`;
        } else {
            window.location.href = '/superadmin_web/superadmin.html';
        }
    } else {
        if (window.location.protocol === 'file:') {
            const isSubdir = /\/(admin_web|superadmin_web|student_web)\//i.test(window.location.pathname);
            window.location.href = `${isSubdir ? '../' : ''}admin_web/admin.html`;
        } else {
            window.location.href = '/admin_web/admin.html';
        }
    }
}

// Handle Form Submission
if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const rawIdentifier = identifierInput ? identifierInput.value.trim() : '';
        const password = passwordInput ? passwordInput.value.trim() : '';

        if (!rawIdentifier) {
            showError('Please enter your Student ID.');
            if (identifierInput) identifierInput.focus();
            return;
        }
        if (!password) {
            showError('Please enter your password.');
            if (passwordInput) passwordInput.focus();
            return;
        }

        setLoading(true);

        try {
            let authResponse = null;
            const lowerId = rawIdentifier.toLowerCase();
            const isExplicitSystemAdmin = lowerId === 'admin' || lowerId === 'superadmin' || isSystemAdminEmail(lowerId);
            let isAdmin = isExplicitSystemAdmin;
            let matchedAdminEmail = isSystemAdminEmail(lowerId) ? lowerId : null;
            let prefetchedGrantee = null;

            // Check student_grantees first unless an explicit system admin identifier was entered
            if (!isExplicitSystemAdmin) {
                prefetchedGrantee = await checkGranteeRecord(rawIdentifier);
            }

            // Strategy 0: Only check admins table if identifier is not a registered student grantee
            if (!prefetchedGrantee) {
                if (!rawIdentifier.includes('@')) {
                    try {
                        const { data: adminRows } = await supabaseClient
                            .from('admins')
                            .select('email, username, role')
                            .ilike('username', rawIdentifier.trim())
                            .limit(1);
                        if (adminRows && adminRows.length > 0 && adminRows[0].email && normalizeAdminRole(adminRows[0].role)) {
                            matchedAdminEmail = adminRows[0].email;
                            isAdmin = true;
                        }
                    } catch (_) {}

                    if (!matchedAdminEmail) {
                        if (lowerId === 'superadmin') {
                            matchedAdminEmail = 'superadmin@scholardoc.com';
                            isAdmin = true;
                        } else if (lowerId === 'admin') {
                            matchedAdminEmail = 'admin@scholardoc.com';
                            isAdmin = true;
                        }
                    }
                } else {
                    try {
                        const { data: adminRows } = await supabaseClient
                            .from('admins')
                            .select('email, username, role')
                            .ilike('email', rawIdentifier.trim())
                            .limit(1);
                        if (adminRows && adminRows.length > 0 && normalizeAdminRole(adminRows[0].role)) {
                            isAdmin = true;
                            matchedAdminEmail = adminRows[0].email;
                        }
                    } catch (_) {}
                }
            }

            if (isAdmin) {
                // Admin / Super Admin login flow
                const adminEmailToUse = matchedAdminEmail || getAdminEmail(rawIdentifier);
                const { data, error } = await supabaseClient.auth.signInWithPassword({
                    email: adminEmailToUse,
                    password: password,
                });
                if (error || !data.user) {
                    throw new Error('Invalid administrator credentials.');
                }
                authResponse = data;
            } else {
                // --- MANDATORY STUDENT GRANTEE VALIDATION ---
                // STRICT CHECK: Student MUST exist in student_grantees table before attempting login!
                const cleanId = rawIdentifier.trim();
                const cleanNo = cleanId.replace(/[- ]/g, '');
                const granteeRecord = prefetchedGrantee || await checkGranteeRecord(cleanId);

                if (!granteeRecord) {
                    throw new Error(`Access denied. Student ID "${cleanId}" is not registered as an eligible grantee in the scholarship database. Only official student grantees can log in.`);
                }

                // --- FIRST-LOGIN SECURITY VERIFICATION: SMS OTP GATE ---
                // Validate student credentials and check if first-login OTP is required
                let otpRes = null;
                let otpData = null;
                let backendReachable = false;

                try {
                    otpRes = await fetch('/api/auth/student-login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            studentId: cleanId,
                            password: password
                        })
                    });
                    const contentType = otpRes.headers.get('content-type') || '';
                    if (contentType.includes('application/json')) {
                        otpData = await otpRes.json();
                        backendReachable = true;
                    }
                } catch (_) {
                    backendReachable = false;
                }

                if (backendReachable) {
                    if (!otpRes.ok) {
                        if (otpRes.status === 403) {
                            throw new Error(`Access denied. Student ID "${cleanId}" is not registered as an eligible grantee in the scholarship database. Only official student grantees can log in.`);
                        }
                        if (otpRes.status === 401) {
                            throw new Error(otpData.error || 'Invalid initial credentials. On your first login, please enter your Student ID as both your username and password.');
                        }
                        if (otpRes.status === 429) {
                            throw new Error(otpData.error || 'Too many OTP requests. Please wait before trying again.');
                        }
                        throw new Error(otpData.error || otpData.message || 'Login failed. Please check your credentials.');
                    }

                    // If First Login: DO NOT ALLOW ACCESS TO SYSTEM. Channel selection & OTP required!
                    if (otpData.requiresOtp === true || otpData.isFirstLogin === true) {
                        setLoading(false);
                        if (otpData.requiresChannelSelection === true) {
                            showOtpChannelSelectionModal(cleanId, password, otpData);
                            return;
                        }
                        try {
                            sessionStorage.setItem('scholardoc_pending_otp_student', JSON.stringify({
                                studentId: cleanId,
                                password: password,
                                channel: otpData.channel || 'sms',
                                maskedPhone: otpData.maskedPhone,
                                maskedEmail: otpData.maskedEmail,
                                availableChannels: otpData.availableChannels,
                                deliveryStatus: otpData.deliveryStatus || 'sent',
                                deliveryMessage: otpData.deliveryMessage || null,
                                deliveryError: otpData.deliveryError || null,
                                channelCooldowns: otpData.channelCooldowns || null,
                                challengeToken: otpData.challengeToken || null,
                                expiresIn: otpData.expiresIn || 600,
                                resendCooldown: otpData.resendCooldown || 30
                            }));
                        } catch (_) {}
                        window.location.href = `/otp.html?student_id=${encodeURIComponent(cleanId)}&channel=${encodeURIComponent(otpData.channel || 'sms')}`;
                        return;
                    }

                    if (otpData.success !== true) {
                        throw new Error(otpData.error || otpData.message || 'Unable to verify your login status. Please try again.');
                    }
                }

                // Fetch live student_grantees rows directly from Supabase so canonical auth email,
                // UID, custom password flags, and first-login completion are always fresh (matches Mobile App)
                let matchingRecords = [];
                if (supabaseClient) {
                    try {
                        const safeId = formatPostgrestValue(cleanId);
                        const directTerms = [
                            `student_no.eq.${safeId}`,
                            `studentId.eq.${safeId}`
                        ];
                        if (cleanNo && cleanNo !== cleanId) {
                            const safeNo = formatPostgrestValue(cleanNo);
                            directTerms.push(`student_no.eq.${safeNo}`);
                            directTerms.push(`studentId.eq.${safeNo}`);
                        }
                        if (cleanId.includes('@')) {
                            directTerms.push(`email_address.eq.${safeId}`);
                            directTerms.push(`email.eq.${safeId}`);
                        }
                        const { data: freshRows, error: freshErr } = await supabaseClient
                            .from('student_grantees')
                            .select('*')
                            .or(directTerms.join(','));
                        if (!freshErr && Array.isArray(freshRows) && freshRows.length > 0) {
                            matchingRecords = freshRows;
                        }
                    } catch (_) {}
                }
                if (matchingRecords.length === 0) {
                    matchingRecords = [granteeRecord];
                }

                const freshGranteeRecord = matchingRecords[0];
                const primaryNo = String(freshGranteeRecord.student_no || freshGranteeRecord.studentId || cleanId).trim();
                const studentIdVariants = collectStudentIdVariants([cleanId, primaryNo], matchingRecords);

                if (!backendReachable) {
                    // Fallback: Direct Supabase verification when backend server is offline or unreachable (matches mobile AuthService)
                    const isFirstCompleted = isFirstLoginRecordCompleted(freshGranteeRecord);

                    if (!isFirstCompleted) {
                        const matchesInitialId = doesPasswordMatchStudentId(password, studentIdVariants);

                        if (!matchesInitialId) {
                            throw new Error('Invalid initial credentials. On your first login, please enter your Student ID as both your username and password.');
                        }

                        const rawPhone = String(freshGranteeRecord.mobile_number || freshGranteeRecord.contactNumber || '');
                        let maskedPhone = 'your registered contact';
                        const cleanDigits = rawPhone.replace(/\D/g, '');
                        if (cleanDigits.length === 11) {
                            maskedPhone = `${cleanDigits.substring(0, 4)} •••• ${cleanDigits.substring(8)}`;
                        } else if (cleanDigits.length > 4) {
                            maskedPhone = `${cleanDigits.substring(0, 2)} •••• ${cleanDigits.substring(cleanDigits.length - 2)}`;
                        }
                        throw new Error(`Unable to reach the verification server to send your OTP code (${maskedPhone}). Please ensure the ScholarDoc server is running and your device is connected.`);
                    }
                }

                // Returning Student: Authenticate using exact Mobile App credential rules
                // - Enforces canonical documents.auth_email when enforce_canonical_auth_email === true
                // - Never falls back to Student ID when user entered a different/wrong password
                // - Never auto-provisions a duplicate account when an existing auth UID is linked
                const primaryEmail = getStudentEmail(primaryNo);
                const candidateEmails = buildStudentCandidateEmails({
                    cleanId,
                    primaryStudentNo: primaryNo,
                    records: matchingRecords,
                });
                const passwordMatchesStudentId = doesPasswordMatchStudentId(password, studentIdVariants);
                const candidatePasswords = buildStudentPasswordCandidates({
                    enteredPassword: password,
                    studentIdVariants,
                    allowStudentIdVariants: true,
                });

                // Attempt sign-in with candidate credentials
                for (const em of candidateEmails) {
                    for (const pwd of candidatePasswords) {
                        if (pwd.length < 6) continue;
                        try {
                            const { data, error } = await supabaseClient.auth.signInWithPassword({
                                email: em,
                                password: pwd,
                            });
                            if (!error && data && data.user) {
                                authResponse = data;
                                break;
                            }
                        } catch (_) {}
                    }
                    if (authResponse && authResponse.user) break;
                }

                // Auto-provision ONLY when no auth UID is linked yet and password matches Student ID
                if (!authResponse || !authResponse.user) {
                    const hasExistingLinkedAuthUid = hasLinkedAuthUid(matchingRecords);
                    const allowAutoProvision = canAutoProvisionStudentAccount({
                        hasExistingLinkedAuthUid,
                        otpJustVerified: false,
                        passwordMatchesStudentId,
                    });

                    if (!allowAutoProvision) {
                        throw new Error(`Incorrect password for Student ID "${cleanId}". Please enter your registered password.`);
                    }

                    const autoPwd = formatAuthPassword(password || primaryNo);
                    const provisionEmails = [primaryEmail];
                    if (cleanNo && cleanNo !== cleanId && `${cleanNo}@scholardoc.com` !== primaryEmail) {
                        provisionEmails.push(`${cleanNo}@scholardoc.com`);
                    }

                    for (const provEmail of provisionEmails) {
                        try {
                            const { data: signUpData, error: signUpErr } = await supabaseClient.auth.signUp({
                                email: provEmail,
                                password: autoPwd,
                                options: {
                                    data: {
                                        role: 'Student',
                                        student_no: primaryNo
                                    }
                                }
                            });
                            if (!signUpErr && signUpData && signUpData.user) {
                                authResponse = signUpData;
                                if (!signUpData.session) {
                                    try {
                                        const { data: postSignIn } = await supabaseClient.auth.signInWithPassword({
                                            email: provEmail,
                                            password: autoPwd,
                                        });
                                        if (postSignIn && postSignIn.user) {
                                            authResponse = postSignIn;
                                        }
                                    } catch (_) {}
                                }
                                try {
                                    const existingDocs = (freshGranteeRecord.documents && typeof freshGranteeRecord.documents === 'object')
                                        ? { ...freshGranteeRecord.documents }
                                        : {};
                                    existingDocs.auth_email = provEmail;
                                    delete existingDocs.first_login_otp;
                                    const safePrimaryNo = formatPostgrestValue(primaryNo);
                                    await supabaseClient
                                        .from('student_grantees')
                                        .update({
                                            uid: authResponse.user.id,
                                            documents: existingDocs
                                        })
                                        .or(`student_no.eq.${safePrimaryNo},studentId.eq.${safePrimaryNo}`);
                                } catch (_) {}
                                break;
                            } else if (signUpErr) {
                                const errMsg = (signUpErr.message || '').toLowerCase();
                                if (errMsg.includes('already registered') || errMsg.includes('user already exists')) {
                                    throw new Error(`Incorrect password for Student ID "${cleanId}". Please enter your registered password.`);
                                }
                            }
                        } catch (spErr) {
                            if (spErr.message && spErr.message.includes('Incorrect password')) {
                                throw spErr;
                            }
                        }
                    }
                }

                if (!authResponse || !authResponse.user) {
                    throw new Error('Invalid credentials. Please verify your Student ID/Username and password.');
                }

                // Ensure student_grantees.uid is linked if missing (mirrors Mobile App Step 3)
                if (freshGranteeRecord.id && (!freshGranteeRecord.uid || freshGranteeRecord.uid !== authResponse.user.id)) {
                    try {
                        await supabaseClient
                            .from('student_grantees')
                            .update({ uid: authResponse.user.id })
                            .eq('id', freshGranteeRecord.id);
                    } catch (_) {}
                }

                await routeUserByRole(authResponse.user, rawIdentifier, authResponse.session, {
                    loginType: 'student',
                    granteeRecord: freshGranteeRecord
                });
                return;
            }

            if (!authResponse || !authResponse.user) {
                throw new Error('Invalid credentials. Please verify your Student ID/Username and password.');
            }

            // Automatically route user to the appropriate dashboard based on their verified account role
            await routeUserByRole(authResponse.user, rawIdentifier, authResponse.session, {
                loginType: 'admin'
            });

        } catch (err) {
            const rawMsg = (err.message || '').replace(/^Exception:\s*/i, '').trim();
            const lower = rawMsg.toLowerCase();
            const isGranteeError = lower.includes('eligible grantee') ||
                                   lower.includes('access denied') ||
                                   lower.includes('student_grantees') ||
                                   lower.includes('not registered as an eligible grantee');

            if (isGranteeError) {
                showGranteeAccessDeniedModal(rawIdentifier);
            } else {
                showError(rawMsg || 'Failed to sign in. Please check your credentials.');
            }
        } finally {
            setLoading(false);
        }
    });
}

// Adjust input placeholder dynamically according to viewport size
function updateResponsivePlaceholder() {
    if (identifierInput) {
        if (window.innerWidth <= 768) {
            identifierInput.placeholder = 'e.g. 2024-00123';
        } else {
            identifierInput.placeholder = 'e.g. 2024-00123 or admin';
        }
    }
}
window.addEventListener('resize', updateResponsivePlaceholder);
updateResponsivePlaceholder();
