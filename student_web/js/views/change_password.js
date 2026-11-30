// ScholarDoc Student Web — Change Password & Email/SMS OTP View
// Full Mobile App Parity (change_password_screen.dart + password_change_otp_screen.dart)

import {
    hasMinPasswordLength,
    hasUppercase,
    hasLowercase,
    hasDigit,
    hasNoEdgeWhitespace,
    isNotStudentId,
    evaluatePasswordStrength,
    collectStudentIdVariants
} from '../student_auth_helpers.js';
import {
    verifyPasswordChangePrerequisites,
    sendPasswordChangeOtp,
    getPasswordChangeDeliveryStatus,
    verifyPasswordChangeOtp,
    completePasswordChange
} from '../services/password_change.js';
import {
    parseDocumentsJson,
    getStudentNumber,
    formatDateTime
} from '../services/profile_sync.js';

const sb = window.supabaseClient;
const uid = window.currentStudentUid;

let pendingNewPassword = '';
let channelInfo = null;
let activeChannel = 'email';
let challengeToken = '';
let expirySeconds = 600;
let cooldowns = { email: 0, sms: 0 };
let countdownInterval = null;
let deliveryPollTimer = null;
let isSubmittingOtp = false;

function renderSecurityHeader() {
    const profile = window.currentStudentProfile || {};
    const docs = parseDocumentsJson(profile);
    const hasCustom = docs.has_custom_password === true || profile.has_custom_password === true;
    const updatedAt = docs.password_updated_at || null;

    const banner = document.getElementById('pwd-security-banner');
    const icon = document.getElementById('pwd-banner-icon');
    const kicker = document.getElementById('pwd-banner-kicker');
    const title = document.getElementById('pwd-banner-title');
    const sub = document.getElementById('pwd-banner-subtitle');

    if (hasCustom) {
        if (banner) banner.className = 'status-banner-card status-banner-approved';
        if (icon) icon.innerHTML = '<i data-lucide="shield-check" style="width:24px;height:24px;color:#fff;"></i>';
        if (kicker) kicker.textContent = 'PASSWORD PROTECTED';
        if (title) title.textContent = 'Custom Password Active';
        if (sub) {
            sub.textContent = updatedAt
                ? `Last updated on ${formatDateTime(updatedAt).full}. You can rotate your password anytime via Email or SMS OTP.`
                : 'Your account is protected with a custom password.';
        }
    } else {
        if (banner) banner.className = 'status-banner-card status-banner-warning';
        if (icon) icon.innerHTML = '<i data-lucide="shield-alert" style="width:24px;height:24px;color:#fff;"></i>';
        if (kicker) kicker.textContent = 'ACCOUNT SECURITY';
        if (title) title.textContent = 'Update Your Default Password';
        if (sub) sub.textContent = 'Your account still uses your default Student ID password. Set a strong custom password now.';
    }
    if (window.lucide) window.lucide.createIcons();
}

// ─── Live Password Strength & Policy Checklist ──────────────────────────────
function updatePasswordFeedback() {
    const profile = window.currentStudentProfile || {};
    const studentIds = collectStudentIdVariants([getStudentNumber(profile)], [profile]);
    const newVal = document.getElementById('pwd-new-input')?.value || '';
    const confirmVal = document.getElementById('pwd-confirm-input')?.value || '';

    const strength = evaluatePasswordStrength(newVal);
    const labelEl = document.getElementById('pwd-strength-label');
    const colorMap = { weak: '#EF4444', fair: '#F59E0B', good: '#3B82F6', strong: '#10B981', empty: 'var(--text-secondary)' };
    if (labelEl) {
        labelEl.textContent = strength.label;
        labelEl.style.color = colorMap[strength.level] || 'var(--text-secondary)';
    }

    for (let i = 1; i <= 4; i++) {
        const bar = document.getElementById(`sbar-${i}`);
        if (!bar) continue;
        bar.className = 'strength-bar';
        if (i <= strength.score && strength.level !== 'empty') {
            bar.classList.add(strength.level);
        }
    }

    const setRule = (id, met) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.toggle('met', Boolean(met));
        const iconSlot = el.querySelector('svg, i');
        if (iconSlot) {
            iconSlot.outerHTML = `<i data-lucide="${met ? 'check-circle-2' : 'circle'}" style="width:13px;height:13px;"></i>`;
        }
    };

    setRule('rule-length', hasMinPasswordLength(newVal));
    setRule('rule-upper', hasUppercase(newVal));
    setRule('rule-lower', hasLowercase(newVal));
    setRule('rule-digit', hasDigit(newVal));
    setRule('rule-not-id', newVal.length > 0 && isNotStudentId(newVal, studentIds));
    setRule('rule-no-space', hasNoEdgeWhitespace(newVal));

    const matchBadge = document.getElementById('pwd-match-badge');
    if (matchBadge) {
        if (!confirmVal) {
            matchBadge.classList.add('hidden');
        } else {
            matchBadge.classList.remove('hidden');
            const matches = confirmVal === newVal;
            matchBadge.textContent = matches ? 'Passwords Match' : 'Does Not Match';
            matchBadge.className = matches ? 'badge badge-success' : 'badge badge-error';
        }
    }

    if (window.lucide) window.lucide.createIcons();
}

// ─── Eye Toggles ────────────────────────────────────────────────────────────
document.querySelectorAll('.password-eye-btn[data-toggle-pwd]').forEach((btn) => {
    btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.togglePwd);
        if (!input) return;
        const showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        btn.innerHTML = `<i data-lucide="${showing ? 'eye' : 'eye-off'}" style="width:17px;height:17px;"></i>`;
        if (window.lucide) window.lucide.createIcons();
    });
});

document.getElementById('pwd-new-input')?.addEventListener('input', updatePasswordFeedback);
document.getElementById('pwd-confirm-input')?.addEventListener('input', updatePasswordFeedback);
document.getElementById('pwd-back-profile-btn')?.addEventListener('click', () => window.loadView?.('profile'));

// ─── Step 1: Prerequisite Validation & Choose Verification Method ───────────
function showFormError(msg) {
    const el = document.getElementById('pwd-form-error');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
}

document.getElementById('change-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError('');

    const currentPassword = document.getElementById('pwd-current-input')?.value || '';
    const newPassword = document.getElementById('pwd-new-input')?.value || '';
    const confirmPassword = document.getElementById('pwd-confirm-input')?.value || '';
    const btn = document.getElementById('pwd-continue-btn');

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<div class="sync-spinner" style="border-color:#fff;border-top-color:transparent;"></div> Verifying Credentials...';
    }

    try {
        channelInfo = await verifyPasswordChangePrerequisites(sb, {
            currentPassword,
            newPassword,
            confirmPassword,
            profile: window.currentStudentProfile
        });
        pendingNewPassword = newPassword;
        cooldowns = {
            email: Number(channelInfo.channelCooldowns?.email || 0),
            sms: Number(channelInfo.channelCooldowns?.sms || 0)
        };
        openChannelChoiceModal();
    } catch (err) {
        showFormError(err.message || 'Could not verify password requirements.');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="shield"></i> Continue to OTP Verification';
            if (window.lucide) window.lucide.createIcons();
        }
    }
});

function openChannelChoiceModal() {
    if (!channelInfo) return;
    const emailBtn = document.getElementById('btn-choose-email-channel');
    const smsBtn = document.getElementById('btn-choose-sms-channel');
    const maskedEmail = document.getElementById('channel-masked-email');
    const maskedPhone = document.getElementById('channel-masked-phone');

    const canEmail = Boolean(channelInfo.availableChannels?.email);
    const canSms = Boolean(channelInfo.availableChannels?.sms);

    if (maskedEmail) maskedEmail.textContent = canEmail ? channelInfo.maskedEmail : 'Unavailable / Not registered';
    if (maskedPhone) maskedPhone.textContent = canSms ? channelInfo.maskedPhone : 'Unavailable / Not registered';
    if (emailBtn) {
        emailBtn.disabled = !canEmail;
        emailBtn.style.opacity = canEmail ? '1' : '0.45';
    }
    if (smsBtn) {
        smsBtn.disabled = !canSms;
        smsBtn.style.opacity = canSms ? '1' : '0.45';
    }

    // If only one channel is available, go directly to OTP modal
    if (canEmail && !canSms) {
        startOtpFlow('email');
        return;
    }
    if (canSms && !canEmail) {
        startOtpFlow('sms');
        return;
    }

    document.getElementById('pwd-channel-modal')?.classList.add('open');
    if (window.lucide) window.lucide.createIcons();
}

function closeChannelModal() {
    document.getElementById('pwd-channel-modal')?.classList.remove('open');
}

document.getElementById('close-channel-modal-btn')?.addEventListener('click', closeChannelModal);
document.getElementById('cancel-channel-modal-btn')?.addEventListener('click', closeChannelModal);
document.getElementById('btn-choose-email-channel')?.addEventListener('click', () => {
    closeChannelModal();
    startOtpFlow('email');
});
document.getElementById('btn-choose-sms-channel')?.addEventListener('click', () => {
    closeChannelModal();
    startOtpFlow('sms');
});

// ─── Step 2: 6-Digit OTP Modal, Telemetry Polling & Timers ──────────────────
function stopOtpTimers() {
    if (countdownInterval) { clearInterval(countdownInterval); countdownInterval = null; }
    if (deliveryPollTimer) { clearTimeout(deliveryPollTimer); deliveryPollTimer = null; }
}

function setOtpError(msg) {
    const el = document.getElementById('otp-modal-error');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
}

function clearOtpBoxes() {
    document.querySelectorAll('#otp-inputs-row .otp-digit-input').forEach((inp) => { inp.value = ''; });
    document.querySelector('#otp-inputs-row .otp-digit-input[data-otp-idx="0"]')?.focus();
}

function getOtpCode() {
    return Array.from(document.querySelectorAll('#otp-inputs-row .otp-digit-input'))
        .map((inp) => inp.value.trim())
        .join('');
}

function updateOtpChannelUI() {
    const emailTab = document.getElementById('otp-tab-email');
    const smsTab = document.getElementById('otp-tab-sms');
    const chip = document.getElementById('otp-target-chip');
    const canEmail = Boolean(channelInfo?.availableChannels?.email);
    const canSms = Boolean(channelInfo?.availableChannels?.sms);

    if (emailTab) {
        emailTab.className = activeChannel === 'email' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
        emailTab.disabled = !canEmail;
    }
    if (smsTab) {
        smsTab.className = activeChannel === 'sms' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
        smsTab.disabled = !canSms;
    }
    if (chip) {
        chip.textContent = activeChannel === 'email'
            ? `Email: ${channelInfo?.maskedEmail || ''}`
            : `SMS: ${channelInfo?.maskedPhone || ''}`;
    }
}

function updateTimersDisplay() {
    const expEl = document.getElementById('otp-expiry-countdown');
    const resendBtn = document.getElementById('otp-resend-btn');
    const m = String(Math.floor(expirySeconds / 60)).padStart(2, '0');
    const s = String(expirySeconds % 60).padStart(2, '0');
    if (expEl) expEl.textContent = expirySeconds > 0 ? `Expires in ${m}:${s}` : 'Code expired';

    const cd = cooldowns[activeChannel] || 0;
    if (resendBtn) {
        resendBtn.disabled = cd > 0;
        resendBtn.textContent = cd > 0 ? `Resend in ${cd}s` : 'Resend Code';
    }
}

function startCountdownLoop() {
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
        if (expirySeconds > 0) expirySeconds--;
        if (cooldowns.email > 0) cooldowns.email--;
        if (cooldowns.sms > 0) cooldowns.sms--;
        updateTimersDisplay();
    }, 1000);
}

function updateDeliveryBanner({ status, message, latencyMs }) {
    const textEl = document.getElementById('otp-delivery-text');
    const fallbackBtn = document.getElementById('otp-switch-fallback-btn');
    const otherChannel = activeChannel === 'email' ? 'sms' : 'email';
    const canSwitch = Boolean(channelInfo?.availableChannels?.[otherChannel]);

    if (textEl) {
        if (status === 'sent') {
            textEl.innerHTML = `<strong style="color:#059669;">Sent</strong> • ${message || 'Verification code dispatched'}${latencyMs ? ` (${latencyMs}ms)` : ''}`;
        } else if (status === 'failed') {
            textEl.innerHTML = `<strong style="color:#DC2626;">Delivery Failed</strong> • ${message || 'Please try another channel.'}`;
        } else {
            textEl.innerHTML = `<strong style="color:#2563EB;">Sending...</strong> ${message || 'Dispatching verification code...'}`;
        }
    }
    if (fallbackBtn) {
        fallbackBtn.classList.toggle('hidden', status !== 'failed' || !canSwitch);
        fallbackBtn.textContent = otherChannel === 'sms' ? 'Try SMS' : 'Try Email';
    }
}

async function pollDeliveryStatus(studentId, attempt = 0) {
    if (attempt >= 5) return;
    try {
        const res = await getPasswordChangeDeliveryStatus(studentId);
        if (res?.hasActiveSession && res.channel === activeChannel) {
            updateDeliveryBanner({
                status: res.deliveryStatus,
                message: res.deliveryMessage || res.deliveryError,
                latencyMs: res.deliveryLatencyMs
            });
            if (res.deliveryStatus === 'sent' || res.deliveryStatus === 'failed') return;
        }
    } catch (_) {}
    deliveryPollTimer = setTimeout(() => pollDeliveryStatus(studentId, attempt + 1), 1400);
}

async function startOtpFlow(channel) {
    if (!channelInfo) return;
    activeChannel = channel;
    setOtpError('');
    clearOtpBoxes();
    updateOtpChannelUI();
    document.getElementById('pwd-otp-modal')?.classList.add('open');
    updateDeliveryBanner({ status: 'sending', message: `Sending 6-digit code via ${channel.toUpperCase()}...` });
    if (window.lucide) window.lucide.createIcons();

    try {
        const res = await sendPasswordChangeOtp({
            studentId: channelInfo.studentId,
            channel
        });
        challengeToken = res.challengeToken || '';
        expirySeconds = Number(res.expiresIn || 600);
        if (res.channelCooldowns) {
            cooldowns.email = Number(res.channelCooldowns.email || cooldowns.email);
            cooldowns.sms = Number(res.channelCooldowns.sms || cooldowns.sms);
        } else {
            cooldowns[channel] = Number(res.resendCooldown || 60);
        }
        updateTimersDisplay();
        startCountdownLoop();

        updateDeliveryBanner({
            status: res.deliveryStatus || 'sent',
            message: res.deliveryMessage || res.message,
            latencyMs: res.deliveryLatencyMs
        });
        if (res.deliveryStatus === 'sending') {
            pollDeliveryStatus(channelInfo.studentId, 0);
        }
    } catch (err) {
        if (err.payload?.cooldownRemaining) {
            cooldowns[channel] = Number(err.payload.cooldownRemaining);
            updateTimersDisplay();
            startCountdownLoop();
        }
        updateDeliveryBanner({ status: 'failed', message: err.message });
        setOtpError(err.message);
    }
}

async function submitOtpVerification() {
    if (isSubmittingOtp || !channelInfo) return;
    const otp = getOtpCode();
    if (!/^\d{6}$/.test(otp)) {
        setOtpError('Please enter all 6 digits of your verification code.');
        return;
    }

    isSubmittingOtp = true;
    setOtpError('');
    const verifyBtn = document.getElementById('verify-update-pwd-btn');
    if (verifyBtn) {
        verifyBtn.disabled = true;
        verifyBtn.innerHTML = '<div class="sync-spinner" style="border-color:#fff;border-top-color:transparent;"></div> Updating Password...';
    }

    try {
        const verifyRes = await verifyPasswordChangeOtp({
            studentId: channelInfo.studentId,
            otp,
            challengeToken
        });

        await completePasswordChange(sb, {
            studentId: channelInfo.studentId,
            verificationToken: verifyRes.verificationToken,
            newPassword: pendingNewPassword,
            profile: window.currentStudentProfile,
            uid,
            channel: verifyRes.channel || activeChannel
        });

        // Immediately clear plaintext password buffers from DOM & memory
        pendingNewPassword = '';
        ['pwd-current-input', 'pwd-new-input', 'pwd-confirm-input'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        updatePasswordFeedback();
        stopOtpTimers();
        document.getElementById('pwd-otp-modal')?.classList.remove('open');

        await window.refreshStudentProfile?.();
        renderSecurityHeader();
        window.showToast?.(
            'Password Updated!',
            'Your password has been updated and all other active sessions were signed out.',
            'success'
        );
    } catch (err) {
        setOtpError(err.message || 'Verification failed. Please check the code and try again.');
        if (err.payload?.expired || err.payload?.invalidated) {
            clearOtpBoxes();
        }
    } finally {
        isSubmittingOtp = false;
        if (verifyBtn) {
            verifyBtn.disabled = false;
            verifyBtn.innerHTML = '<i data-lucide="check-circle"></i> Verify & Update Password';
            if (window.lucide) window.lucide.createIcons();
        }
    }
}

// Wire OTP 6-digit boxes (paste, auto-advance, backspace, auto-submit)
const otpBoxes = Array.from(document.querySelectorAll('#otp-inputs-row .otp-digit-input'));
otpBoxes.forEach((box, idx) => {
    box.addEventListener('input', (e) => {
        const digit = e.target.value.replace(/\D/g, '').slice(-1);
        e.target.value = digit;
        if (digit && idx < 5) otpBoxes[idx + 1].focus();
        if (getOtpCode().length === 6) submitOtpVerification();
    });
    box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !box.value && idx > 0) {
            otpBoxes[idx - 1].focus();
        }
    });
    box.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
        if (!pasted) return;
        pasted.split('').forEach((ch, i) => {
            if (otpBoxes[i]) otpBoxes[i].value = ch;
        });
        if (pasted.length === 6) submitOtpVerification();
        else otpBoxes[Math.min(pasted.length, 5)]?.focus();
    });
});

document.getElementById('otp-tab-email')?.addEventListener('click', () => {
    if (activeChannel !== 'email') startOtpFlow('email');
});
document.getElementById('otp-tab-sms')?.addEventListener('click', () => {
    if (activeChannel !== 'sms') startOtpFlow('sms');
});
document.getElementById('otp-switch-fallback-btn')?.addEventListener('click', () => {
    const other = activeChannel === 'email' ? 'sms' : 'email';
    startOtpFlow(other);
});
document.getElementById('otp-resend-btn')?.addEventListener('click', () => startOtpFlow(activeChannel));
document.getElementById('verify-update-pwd-btn')?.addEventListener('click', submitOtpVerification);

function closeOtpModal() {
    stopOtpTimers();
    document.getElementById('pwd-otp-modal')?.classList.remove('open');
}
document.getElementById('close-otp-modal-btn')?.addEventListener('click', closeOtpModal);
document.getElementById('cancel-otp-modal-btn')?.addEventListener('click', closeOtpModal);

window.registerViewCleanup?.(() => {
    stopOtpTimers();
    pendingNewPassword = '';
});

// Init
renderSecurityHeader();
updatePasswordFeedback();
