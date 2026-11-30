// ScholarDoc Student Web — Forgot Password OTP Recovery Controller
// Mirrors lib/screens/auth/forgot_password_screen.dart & lib/screens/auth/login_screen.dart

import {
    isAdminIdentifier,
    hasMinPasswordLength,
    hasUppercase,
    hasLowercase,
    hasDigit,
    hasNoEdgeWhitespace,
    isNotStudentId,
    validateNewPassword,
    validateConfirmPassword,
    evaluatePasswordStrength,
} from './student_auth_helpers.js';

function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
    }
}

function setIcon(container, iconName) {
    if (!container) return;
    container.innerHTML = `<i data-lucide="${iconName}"></i>`;
}

function cleanError(err) {
    const raw = String(err?.message || err || '')
        .replace(/^Exception:\s*/i, '')
        .trim();
    const lower = raw.toLowerCase();
    if (
        lower.includes('failed to fetch') ||
        lower.includes('networkerror') ||
        lower.includes('load failed') ||
        lower.includes('aborterror') ||
        lower.includes('timeout') ||
        lower.includes('econnrefused')
    ) {
        return 'Unable to reach the verification server. Please check your internet connection and try again.';
    }
    return raw || 'An unexpected error occurred. Please try again.';
}

function formatDuration(seconds) {
    const safe = Math.max(0, Number(seconds) || 0);
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function showForgotToast(message, variant = 'success') {
    const existing = document.querySelector('.fp-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = `fp-toast fp-toast-${variant}`;
    toast.setAttribute('role', 'status');

    const iconWrap = document.createElement('div');
    iconWrap.className = 'fp-toast-icon';
    iconWrap.innerHTML = `<i data-lucide="${variant === 'success' ? 'check-circle-2' : 'send'}"></i>`;

    const msgEl = document.createElement('div');
    msgEl.className = 'fp-toast-msg';
    msgEl.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fp-toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.innerHTML = '&times;';

    toast.appendChild(iconWrap);
    toast.appendChild(msgEl);
    toast.appendChild(closeBtn);
    document.body.appendChild(toast);
    refreshIcons();

    requestAnimationFrame(() => toast.classList.add('fp-toast-show'));

    const dismiss = () => {
        toast.classList.remove('fp-toast-show');
        setTimeout(() => toast.remove(), 260);
    };
    closeBtn.onclick = dismiss;
    setTimeout(() => {
        if (document.body.contains(toast)) dismiss();
    }, 5000);
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { ...options, signal: controller.signal });
        let data = {};
        try {
            data = await res.json();
        } catch (_) {
            throw new Error('Invalid response from the verification server. Please try again.');
        }
        return { res, data };
    } finally {
        clearTimeout(timer);
    }
}

function initForgotPasswordModal() {
    const triggerBtn = document.getElementById('forgotPasswordBtn');
    const modal = document.getElementById('forgotPasswordModal');
    if (!triggerBtn || !modal) return;

    const loginUsernameInput = document.getElementById('username') || document.getElementById('studentId');
    const loginPasswordInput = document.getElementById('password');
    const loginBtn = document.getElementById('loginBtn');

    // Top controls & banner
    const backBtn = document.getElementById('fpBackBtn');
    const closeBtn = document.getElementById('fpCloseBtn');
    const bannerIconWrap = document.getElementById('fpBannerIconWrap');
    const bannerTitle = document.getElementById('fpBannerTitle');
    const bannerSubtitle = document.getElementById('fpBannerSubtitle');
    const stepPills = [
        document.getElementById('fpStepPill0'),
        document.getElementById('fpStepPill1'),
        document.getElementById('fpStepPill2'),
    ];
    const errorBanner = document.getElementById('fpErrorBanner');
    const errorText = document.getElementById('fpErrorText');

    // Step sections
    const stepViews = [
        document.getElementById('fpStep0'),
        document.getElementById('fpStep1'),
        document.getElementById('fpStep2'),
    ];

    // Step 0 controls
    const lookupForm = document.getElementById('fpLookupForm');
    const studentIdInput = document.getElementById('fpStudentIdInput');
    const lookupBtn = document.getElementById('fpLookupBtn');
    const lookupBtnLabel = document.getElementById('fpLookupBtnLabel');
    const lookupBtnIconWrap = document.getElementById('fpLookupBtnIconWrap');
    const lookupSpinner = document.getElementById('fpLookupSpinner');
    const accountFoundSection = document.getElementById('fpAccountFoundSection');
    const foundFullName = document.getElementById('fpFoundFullName');
    const foundStudentId = document.getElementById('fpFoundStudentId');
    const methodEmailCard = document.getElementById('fpMethodEmail');
    const methodSmsCard = document.getElementById('fpMethodSms');
    const methodEmailBadge = document.getElementById('fpMethodEmailBadge');
    const methodSmsBadge = document.getElementById('fpMethodSmsBadge');
    const methodEmailTarget = document.getElementById('fpMethodEmailTarget');
    const methodSmsTarget = document.getElementById('fpMethodSmsTarget');
    const methodEmailCheck = document.getElementById('fpMethodEmailCheck');
    const methodSmsCheck = document.getElementById('fpMethodSmsCheck');
    const sendOtpBtn = document.getElementById('fpSendOtpBtn');
    const sendOtpBtnLabel = document.getElementById('fpSendOtpBtnLabel');
    const sendOtpBtnIconWrap = document.getElementById('fpSendOtpBtnIconWrap');
    const sendOtpSpinner = document.getElementById('fpSendOtpSpinner');

    // Step 1 controls
    const channelTabEmail = document.getElementById('fpChannelTabEmail');
    const channelTabSms = document.getElementById('fpChannelTabSms');
    const channelTabEmailSub = document.getElementById('fpChannelTabEmailSub');
    const channelTabSmsSub = document.getElementById('fpChannelTabSmsSub');
    const channelTabEmailCheck = document.getElementById('fpChannelTabEmailCheck');
    const channelTabSmsCheck = document.getElementById('fpChannelTabSmsCheck');
    const activeTargetIconWrap = document.getElementById('fpActiveTargetIconWrap');
    const activeTargetText = document.getElementById('fpActiveTargetText');
    const deliveryBanner = document.getElementById('fpDeliveryBanner');
    const deliveryIconWrap = document.getElementById('fpDeliveryIconWrap');
    const deliverySpinner = document.getElementById('fpDeliverySpinner');
    const deliveryText = document.getElementById('fpDeliveryText');
    const otpInputs = Array.from(modal.querySelectorAll('.fp-otp-digit'));
    const expireRow = document.getElementById('fpExpireRow');
    const expireText = document.getElementById('fpExpireText');
    const verifyOtpBtn = document.getElementById('fpVerifyOtpBtn');
    const verifyOtpBtnLabel = document.getElementById('fpVerifyOtpBtnLabel');
    const verifyOtpIconWrap = document.getElementById('fpVerifyOtpIconWrap');
    const verifyOtpSpinner = document.getElementById('fpVerifyOtpSpinner');
    const resendPrompt = document.getElementById('fpResendPrompt');
    const resendBtn = document.getElementById('fpResendBtn');
    const quickSwitchWrap = document.getElementById('fpQuickSwitchWrap');
    const quickSwitchBtn = document.getElementById('fpQuickSwitchBtn');

    // Step 2 controls
    const resetForm = document.getElementById('fpResetForm');
    const verifiedBannerText = document.getElementById('fpVerifiedBannerText');
    const newPasswordInput = document.getElementById('fpNewPasswordInput');
    const toggleNewPwdBtn = document.getElementById('fpToggleNewPwd');
    const confirmPasswordInput = document.getElementById('fpConfirmPasswordInput');
    const toggleConfirmPwdBtn = document.getElementById('fpToggleConfirmPwd');
    const strengthBox = document.getElementById('fpStrengthBox');
    const strengthLabel = document.getElementById('fpStrengthLabel');
    const strengthBars = [
        document.getElementById('fpStrengthBar0'),
        document.getElementById('fpStrengthBar1'),
        document.getElementById('fpStrengthBar2'),
        document.getElementById('fpStrengthBar3'),
    ];
    const reqItems = {
        length: document.getElementById('fpReqLength'),
        casing: document.getElementById('fpReqCase'),
        digit: document.getElementById('fpReqDigit'),
        notId: document.getElementById('fpReqNotId'),
        noSpaces: document.getElementById('fpReqNoSpaces'),
    };
    const matchIndicator = document.getElementById('fpMatchIndicator');
    const matchIconWrap = document.getElementById('fpMatchIconWrap');
    const matchText = document.getElementById('fpMatchText');
    const resetSubmitBtn = document.getElementById('fpResetSubmitBtn');
    const resetSubmitLabel = document.getElementById('fpResetSubmitLabel');
    const resetSubmitIconWrap = document.getElementById('fpResetSubmitIconWrap');
    const resetSubmitSpinner = document.getElementById('fpResetSubmitSpinner');

    // Internal state (mirrors _ForgotPasswordScreenState)
    const state = {
        isOpen: false,
        step: 0, // 0 = Account & Method, 1 = Verify OTP, 2 = Set New Password
        isLookingUp: false,
        isSendingOtp: false,
        accountFound: false,
        resolvedStudentId: '',
        studentFullName: '',
        maskedPhone: 'Not registered',
        maskedEmail: 'Not registered',
        smsAvailable: false,
        emailAvailable: false,
        selectedChannel: null, // 'email' | 'sms' | null
        isVerifyingOtp: false,
        deliveryStatus: 'sent', // 'sending' | 'sent' | 'failed'
        deliveryMessage: null,
        deliveryError: null,
        deliveryLatencyMs: null,
        challengeToken: null,
        expireRemaining: 600,
        smsCooldown: 0,
        emailCooldown: 0,
        telemetryPollCount: 0,
        obscureNew: true,
        obscureConfirm: true,
        isResetting: false,
        resetToken: '',
        verifiedChannel: 'email',
        errorMessage: null,
    };

    let expireTimer = null;
    let cooldownTimer = null;
    let telemetryTimer = null;

    function clearTimers() {
        if (expireTimer) {
            clearInterval(expireTimer);
            expireTimer = null;
        }
        if (cooldownTimer) {
            clearInterval(cooldownTimer);
            cooldownTimer = null;
        }
        if (telemetryTimer) {
            clearTimeout(telemetryTimer);
            telemetryTimer = null;
        }
    }

    function isEmailSelected() {
        return state.selectedChannel === 'email';
    }

    function getActiveCooldown() {
        return isEmailSelected() ? state.emailCooldown : state.smsCooldown;
    }

    function getCurrentOtp() {
        return otpInputs.map((inp) => inp.value).join('');
    }

    function clearOtpInputs() {
        otpInputs.forEach((inp) => {
            inp.value = '';
            inp.classList.remove('filled');
        });
    }

    function getStudentIdVariants() {
        const raw = String(state.resolvedStudentId || studentIdInput.value || '').trim();
        if (!raw) return [];
        const stripped = raw.replace(/[-\s]/g, '');
        return Array.from(new Set([raw, ...(stripped ? [stripped] : [])]));
    }

    function getActiveTargetDisplay() {
        if (isEmailSelected()) {
            return (state.maskedEmail && state.maskedEmail !== 'Not registered')
                ? state.maskedEmail
                : 'your registered email';
        }
        return (state.maskedPhone && state.maskedPhone !== 'Not registered')
            ? state.maskedPhone
            : 'your registered mobile number';
    }

    function resetState(prefillStudentId = '') {
        clearTimers();
        state.step = 0;
        state.isLookingUp = false;
        state.isSendingOtp = false;
        state.accountFound = false;
        state.resolvedStudentId = '';
        state.studentFullName = '';
        state.maskedPhone = 'Not registered';
        state.maskedEmail = 'Not registered';
        state.smsAvailable = false;
        state.emailAvailable = false;
        state.selectedChannel = null;
        state.isVerifyingOtp = false;
        state.deliveryStatus = 'sent';
        state.deliveryMessage = null;
        state.deliveryError = null;
        state.deliveryLatencyMs = null;
        state.challengeToken = null;
        state.expireRemaining = 600;
        state.smsCooldown = 0;
        state.emailCooldown = 0;
        state.telemetryPollCount = 0;
        state.obscureNew = true;
        state.obscureConfirm = true;
        state.isResetting = false;
        state.resetToken = '';
        state.verifiedChannel = 'email';
        state.errorMessage = null;

        studentIdInput.value = (prefillStudentId && !isAdminIdentifier(prefillStudentId)) ? prefillStudentId : '';
        clearOtpInputs();
        newPasswordInput.value = '';
        confirmPasswordInput.value = '';
        newPasswordInput.type = 'password';
        confirmPasswordInput.type = 'password';
        setIcon(toggleNewPwdBtn, 'eye-off');
        setIcon(toggleConfirmPwdBtn, 'eye-off');
    }

    function startTimers() {
        if (expireTimer) clearInterval(expireTimer);
        if (cooldownTimer) clearInterval(cooldownTimer);

        expireTimer = setInterval(() => {
            if (!state.isOpen) {
                clearTimers();
                return;
            }
            if (state.expireRemaining > 0) {
                state.expireRemaining -= 1;
                renderOtpTimers();
            } else {
                clearInterval(expireTimer);
                expireTimer = null;
                renderOtpTimers();
            }
        }, 1000);

        if (state.smsCooldown > 0 || state.emailCooldown > 0) {
            cooldownTimer = setInterval(() => {
                if (!state.isOpen) {
                    clearTimers();
                    return;
                }
                if (state.smsCooldown > 0 || state.emailCooldown > 0) {
                    if (state.smsCooldown > 0) state.smsCooldown -= 1;
                    if (state.emailCooldown > 0) state.emailCooldown -= 1;
                    renderOtpTimers();
                } else {
                    clearInterval(cooldownTimer);
                    cooldownTimer = null;
                    renderOtpTimers();
                }
            }, 1000);
        }
    }

    function scheduleTelemetryPoll() {
        if (telemetryTimer) clearTimeout(telemetryTimer);
        if (state.telemetryPollCount >= 5) return;
        telemetryTimer = setTimeout(async () => {
            if (!state.isOpen || state.step !== 1 || !state.resolvedStudentId) return;
            state.telemetryPollCount += 1;
            try {
                const { res, data } = await fetchJsonWithTimeout(
                    `/api/auth/forgot-password/otp/delivery-status?studentId=${encodeURIComponent(state.resolvedStudentId)}`,
                    { method: 'GET' },
                    3000
                );
                if (!state.isOpen || state.step !== 1 || !res.ok || !data) return;

                const liveStatus = data.deliveryStatus || state.deliveryStatus;
                state.deliveryStatus = liveStatus;
                if (typeof data.deliveryMessage === 'string') {
                    state.deliveryMessage = data.deliveryMessage;
                }
                state.deliveryError = data.deliveryError || null;
                if (typeof data.deliveryLatencyMs === 'number') {
                    state.deliveryLatencyMs = data.deliveryLatencyMs;
                }
                if (data.channelCooldowns && typeof data.channelCooldowns === 'object') {
                    if (typeof data.channelCooldowns.sms === 'number') state.smsCooldown = data.channelCooldowns.sms;
                    if (typeof data.channelCooldowns.email === 'number') state.emailCooldown = data.channelCooldowns.email;
                }
                renderDeliveryBanner();
                renderOtpTimers();

                if (liveStatus === 'sending') {
                    scheduleTelemetryPoll();
                }
            } catch (_) {}
        }, 1400);
    }

    function renderHeaderAndSteps() {
        const titles = [
            'Recover Your Scholar Account',
            'Verify Your Identity',
            'Create a New Password',
        ];
        const subtitles = [
            'Enter your Student ID and choose Email or SMS to receive a secure 6-digit password reset code.',
            `Enter the 6-digit code sent to ${getActiveTargetDisplay()} to unlock password reset.`,
            `Choose a strong private password that only you know for Student ID ${state.resolvedStudentId}.`,
        ];

        bannerTitle.textContent = titles[state.step];
        bannerSubtitle.textContent = subtitles[state.step];
        setIcon(bannerIconWrap, state.step === 2 ? 'key-round' : 'shield-check');

        stepPills.forEach((pill, i) => {
            if (!pill) return;
            pill.classList.toggle('active', state.step === i);
            pill.classList.toggle('done', state.step > i);
        });

        stepViews.forEach((view, i) => {
            if (!view) return;
            view.classList.toggle('hidden', state.step !== i);
        });

        if (backBtn) {
            backBtn.setAttribute('aria-label', state.step === 1 ? 'Back to account selection' : 'Close password recovery');
        }
    }

    function renderError() {
        if (!errorBanner || !errorText) return;
        if (state.errorMessage) {
            errorText.textContent = state.errorMessage;
            errorBanner.classList.remove('hidden');
        } else {
            errorText.textContent = '';
            errorBanner.classList.add('hidden');
        }
    }

    function renderStep0() {
        lookupBtn.classList.toggle('hidden', state.accountFound);
        lookupBtn.disabled = state.isLookingUp;
        lookupBtnLabel.textContent = state.isLookingUp ? 'Searching Account...' : 'Find My Account';
        lookupBtnIconWrap.classList.toggle('hidden', state.isLookingUp);
        lookupSpinner.classList.toggle('hidden', !state.isLookingUp);

        accountFoundSection.classList.toggle('hidden', !state.accountFound);
        if (!state.accountFound) return;

        foundFullName.textContent = state.studentFullName || 'Student Scholar';
        foundStudentId.textContent = `Student ID: ${state.resolvedStudentId}`;

        // Email method card
        const emailSelected = state.selectedChannel === 'email';
        methodEmailCard.classList.toggle('selected', emailSelected);
        methodEmailCard.classList.toggle('disabled', !state.emailAvailable);
        methodEmailCard.setAttribute('aria-disabled', String(!state.emailAvailable));
        methodEmailBadge.textContent = state.emailAvailable ? 'Fast Inbox' : 'Not linked';
        methodEmailBadge.className = `fp-method-badge ${state.emailAvailable ? 'fp-badge-email' : 'fp-badge-disabled'}`;
        methodEmailTarget.textContent = state.maskedEmail;
        setIcon(methodEmailCheck, emailSelected ? 'check-circle-2' : 'circle');

        // SMS method card
        const smsSelected = state.selectedChannel === 'sms';
        methodSmsCard.classList.toggle('selected', smsSelected);
        methodSmsCard.classList.toggle('disabled', !state.smsAvailable);
        methodSmsCard.setAttribute('aria-disabled', String(!state.smsAvailable));
        methodSmsBadge.textContent = state.smsAvailable ? 'Instant SMS' : 'Not linked';
        methodSmsBadge.className = `fp-method-badge ${state.smsAvailable ? 'fp-badge-sms' : 'fp-badge-disabled'}`;
        methodSmsTarget.textContent = state.maskedPhone;
        setIcon(methodSmsCheck, smsSelected ? 'check-circle-2' : 'circle');

        const canSend = state.accountFound && !state.isSendingOtp && state.selectedChannel != null && (state.emailAvailable || state.smsAvailable);
        sendOtpBtn.disabled = !canSend;

        const label = state.selectedChannel === 'email'
            ? 'Send Reset Code via Email'
            : (state.selectedChannel === 'sms' ? 'Send Reset Code via SMS' : 'Select Email or SMS to Continue');
        sendOtpBtnLabel.textContent = state.isSendingOtp ? 'Sending Code...' : label;
        sendOtpBtnIconWrap.classList.toggle('hidden', state.isSendingOtp);
        sendOtpSpinner.classList.toggle('hidden', !state.isSendingOtp);
        setIcon(
            sendOtpBtnIconWrap,
            state.selectedChannel === 'email'
                ? 'mail'
                : (state.selectedChannel === 'sms' ? 'send' : 'shield-check')
        );
    }

    function renderDeliveryBanner() {
        const isSending = state.deliveryStatus === 'sending' || state.isSendingOtp;
        const isFailed = !isSending && state.deliveryStatus === 'failed';

        deliveryBanner.classList.remove('fp-delivery-sending', 'fp-delivery-failed', 'fp-delivery-sent');
        if (isSending) {
            deliveryBanner.classList.add('fp-delivery-sending');
        } else if (isFailed) {
            deliveryBanner.classList.add('fp-delivery-failed');
        } else {
            deliveryBanner.classList.add('fp-delivery-sent');
        }

        deliverySpinner.classList.toggle('hidden', !isSending);
        deliveryIconWrap.classList.toggle('hidden', isSending);
        if (!isSending) {
            setIcon(deliveryIconWrap, isFailed ? 'alert-circle' : 'check-circle-2');
        }

        let statusLabel;
        if (isSending) {
            statusLabel = state.deliveryMessage ||
                (isEmailSelected() ? 'Sending OTP via Email...' : 'Sending OTP via SMS...');
        } else if (isFailed) {
            statusLabel = state.deliveryError || 'Delivery delayed or failed';
        } else {
            const speedTag = (state.deliveryLatencyMs && state.deliveryLatencyMs > 0)
                ? ` (${(state.deliveryLatencyMs / 1000).toFixed(1)}s)`
                : '';
            statusLabel = state.deliveryMessage
                ? `${state.deliveryMessage}${speedTag}`
                : (isEmailSelected()
                    ? `Email OTP Sent${speedTag} • Check your inbox`
                    : `SMS OTP Sent${speedTag} • Ready to verify`);
        }
        deliveryText.textContent = statusLabel;
        refreshIcons();
    }

    function renderOtpTimers() {
        const isExpired = state.expireRemaining <= 0;
        expireRow.classList.toggle('expired', isExpired);
        expireText.textContent = isExpired
            ? 'Code expired'
            : `Code expires in ${formatDuration(state.expireRemaining)}`;

        const activeCd = getActiveCooldown();
        resendBtn.disabled = activeCd > 0 || state.isSendingOtp;
        resendBtn.textContent = activeCd > 0 ? `Resend in ${activeCd}s` : 'Resend Code';
    }

    function renderStep1() {
        const emailSelected = isEmailSelected();

        channelTabEmail.classList.toggle('selected', emailSelected);
        channelTabEmail.classList.toggle('unavailable', !state.emailAvailable);
        channelTabEmailSub.textContent = state.emailAvailable ? 'Fast Inbox' : 'Not linked';
        channelTabEmailCheck.classList.toggle('hidden', !emailSelected);

        channelTabSms.classList.toggle('selected', !emailSelected);
        channelTabSms.classList.toggle('unavailable', !state.smsAvailable);
        channelTabSmsSub.textContent = state.smsAvailable ? 'Mobile Text' : 'Not linked';
        channelTabSmsCheck.classList.toggle('hidden', emailSelected);

        setIcon(activeTargetIconWrap, emailSelected ? 'mail' : 'smartphone');
        activeTargetText.textContent = getActiveTargetDisplay();

        verifyOtpBtn.disabled = state.isVerifyingOtp || state.isSendingOtp;
        verifyOtpBtnLabel.textContent = state.isVerifyingOtp ? 'VERIFYING CODE...' : 'VERIFY CODE';
        verifyOtpIconWrap.classList.toggle('hidden', state.isVerifyingOtp);
        verifyOtpSpinner.classList.toggle('hidden', !state.isVerifyingOtp);

        resendPrompt.textContent = emailSelected ? "Didn't receive Email?" : "Didn't receive SMS?";
        const canSwitchAlternate = emailSelected ? state.smsAvailable : state.emailAvailable;
        quickSwitchWrap.classList.toggle('hidden', !canSwitchAlternate);
        quickSwitchBtn.disabled = state.isSendingOtp;
        quickSwitchBtn.textContent = emailSelected ? 'Send via SMS' : 'Send via Email';

        renderDeliveryBanner();
        renderOtpTimers();
    }

    function renderStep2() {
        const newPassword = newPasswordInput.value;
        const confirmPassword = confirmPasswordInput.value;
        const channelLabel = state.verifiedChannel === 'sms' ? 'SMS' : 'Email';
        verifiedBannerText.textContent = `Identity verified via ${channelLabel} OTP. Set your new password below.`;

        // Strength meter
        const strength = evaluatePasswordStrength(newPassword);
        strengthBox.classList.toggle('hidden', newPassword.length === 0);
        if (newPassword.length > 0) {
            strengthLabel.textContent = strength.label;
            strengthBox.setAttribute('data-level', strength.level);
            strengthBars.forEach((bar, idx) => {
                if (bar) bar.classList.toggle('filled', idx < strength.score);
            });
        }

        // Requirements checklist
        const variants = getStudentIdVariants();
        const rules = {
            length: hasMinPasswordLength(newPassword),
            casing: hasUppercase(newPassword) && hasLowercase(newPassword),
            digit: hasDigit(newPassword),
            notId: newPassword.length > 0 && isNotStudentId(newPassword, variants),
            noSpaces: newPassword.length > 0 && hasNoEdgeWhitespace(newPassword),
        };

        for (const [key, met] of Object.entries(rules)) {
            const el = reqItems[key];
            if (!el) continue;
            el.classList.toggle('met', met);
            const iconBox = el.querySelector('.fp-req-icon');
            setIcon(iconBox, met ? 'check-circle-2' : 'circle');
        }

        // Confirm password match indicator
        const showMatch = confirmPassword.length > 0;
        matchIndicator.classList.toggle('hidden', !showMatch);
        if (showMatch) {
            const matches = newPassword.length > 0 && confirmPassword === newPassword;
            matchIndicator.classList.toggle('matched', matches);
            matchIndicator.classList.toggle('mismatched', !matches);
            setIcon(matchIconWrap, matches ? 'check-circle-2' : 'alert-circle');
            matchText.textContent = matches ? 'Passwords match' : 'Passwords do not match yet';
        }

        resetSubmitBtn.disabled = state.isResetting;
        resetSubmitLabel.textContent = state.isResetting ? 'Resetting Password...' : 'Reset Password';
        resetSubmitIconWrap.classList.toggle('hidden', state.isResetting);
        resetSubmitSpinner.classList.toggle('hidden', !state.isResetting);
    }

    function renderAll() {
        renderHeaderAndSteps();
        renderError();
        if (state.step === 0) renderStep0();
        if (state.step === 1) renderStep1();
        if (state.step === 2) renderStep2();
        refreshIcons();
    }

    function openModal() {
        if (loginBtn && loginBtn.disabled) return;
        const prefill = loginUsernameInput ? loginUsernameInput.value.trim() : '';
        resetState(prefill);
        state.isOpen = true;
        renderAll();
        modal.classList.add('active');
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('modal-open');
        setTimeout(() => studentIdInput?.focus(), 60);
    }

    function closeModal() {
        clearTimers();
        state.isOpen = false;
        newPasswordInput.value = '';
        confirmPasswordInput.value = '';
        modal.classList.remove('active');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-open');
    }

    // ── STEP 0: Lookup Account & Resolve Channels ───────────────────────────
    async function handleLookupAccount() {
        if (state.isLookingUp || state.isSendingOtp) return;
        const enteredId = studentIdInput.value.trim();

        if (!enteredId) {
            state.errorMessage = 'Please enter your Student ID';
            renderAll();
            studentIdInput.focus();
            return;
        }
        if (isAdminIdentifier(enteredId)) {
            state.errorMessage = 'Forgot Password via OTP is available for student scholar accounts only.';
            renderAll();
            return;
        }

        state.isLookingUp = true;
        state.errorMessage = null;
        renderAll();

        try {
            const { res, data } = await fetchJsonWithTimeout(
                '/api/auth/forgot-password/otp/channels',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ studentId: enteredId }),
                },
                15000
            );

            if (!res.ok || data.success !== true) {
                throw new Error(data.error || data.message || 'Unable to find student account.');
            }

            const avail = (data.availableChannels && typeof data.availableChannels === 'object')
                ? data.availableChannels
                : {};
            const canSms = avail.sms === true;
            const canEmail = avail.email === true;

            let initialChoice = null;
            if (canEmail && !canSms) initialChoice = 'email';
            else if (canSms && !canEmail) initialChoice = 'sms';

            state.accountFound = true;
            state.resolvedStudentId = (data.studentId && String(data.studentId).trim())
                ? String(data.studentId).trim()
                : enteredId;
            state.studentFullName = data.fullName || 'Student Scholar';
            state.maskedPhone = data.maskedPhone || 'Not registered';
            state.maskedEmail = data.maskedEmail || 'Not registered';
            state.smsAvailable = canSms;
            state.emailAvailable = canEmail;
            state.selectedChannel = initialChoice;
            if (data.channelCooldowns && typeof data.channelCooldowns === 'object') {
                state.smsCooldown = Number(data.channelCooldowns.sms) || 0;
                state.emailCooldown = Number(data.channelCooldowns.email) || 0;
            }
        } catch (err) {
            state.accountFound = false;
            state.errorMessage = cleanError(err);
        } finally {
            state.isLookingUp = false;
            renderAll();
        }
    }

    // ── STEP 0 -> 1 & Channel Switch / Resend: Send OTP ─────────────────────
    async function dispatchOtp({ channel, isChannelSwitch, fromStepZero }) {
        if (state.isSendingOtp || state.isVerifyingOtp) return;
        const cleanChannel = channel === 'sms' ? 'sms' : 'email';

        state.isSendingOtp = true;
        state.errorMessage = null;
        if (!fromStepZero) {
            state.deliveryStatus = 'sending';
            state.deliveryError = null;
            state.deliveryMessage = cleanChannel === 'email'
                ? 'Sending password reset code via Email...'
                : 'Sending password reset code via SMS...';
        }
        renderAll();

        try {
            const { res, data } = await fetchJsonWithTimeout(
                '/api/auth/forgot-password/otp/send',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        studentId: state.resolvedStudentId,
                        channel: cleanChannel,
                    }),
                },
                15000
            );

            if (!res.ok || data.success !== true) {
                throw new Error(data.error || data.message || 'Failed to send verification code.');
            }

            clearOtpInputs();

            const newCooldown = Number(data.resendCooldown) || 30;
            const newExpire = Number(data.expiresIn) || 600;
            const respStatus = data.deliveryStatus || 'sent';

            state.step = 1;
            state.selectedChannel = data.channel || cleanChannel;
            state.expireRemaining = newExpire;
            if (typeof data.challengeToken === 'string' && data.challengeToken.trim()) {
                state.challengeToken = data.challengeToken.trim();
            }
            if (data.channelCooldowns && typeof data.channelCooldowns === 'object') {
                if (typeof data.channelCooldowns.sms === 'number') state.smsCooldown = data.channelCooldowns.sms;
                if (typeof data.channelCooldowns.email === 'number') state.emailCooldown = data.channelCooldowns.email;
            } else if (state.selectedChannel === 'email') {
                state.emailCooldown = newCooldown;
            } else {
                state.smsCooldown = newCooldown;
            }
            if (typeof data.maskedPhone === 'string' && data.maskedPhone.trim()) {
                state.maskedPhone = data.maskedPhone;
            }
            if (typeof data.maskedEmail === 'string' && data.maskedEmail.trim()) {
                state.maskedEmail = data.maskedEmail;
            }
            if (data.availableChannels && typeof data.availableChannels === 'object') {
                if (typeof data.availableChannels.sms === 'boolean') state.smsAvailable = data.availableChannels.sms;
                if (typeof data.availableChannels.email === 'boolean') state.emailAvailable = data.availableChannels.email;
            }
            state.deliveryStatus = respStatus;
            state.deliveryError = data.deliveryError || null;
            state.deliveryLatencyMs = typeof data.deliveryLatencyMs === 'number' ? data.deliveryLatencyMs : null;
            state.deliveryMessage = data.deliveryMessage ||
                (state.selectedChannel === 'email'
                    ? 'Reset OTP sent via Email • Check your inbox'
                    : 'Reset OTP sent via SMS');

            startTimers();
            if (respStatus === 'sending') {
                state.telemetryPollCount = 0;
                scheduleTelemetryPoll();
            }

            if (!fromStepZero) {
                const snackText = state.selectedChannel === 'email'
                    ? (isChannelSwitch
                        ? `Switched to Email — code sent to ${getActiveTargetDisplay()}.`
                        : 'A new password reset code was sent via Email.')
                    : (isChannelSwitch
                        ? `Switched to SMS — code sent to ${getActiveTargetDisplay()}.`
                        : 'A new password reset code was sent via SMS.');
                showForgotToast(snackText, 'info');
            }

            setTimeout(() => otpInputs[0]?.focus(), 60);
        } catch (err) {
            const cleaned = cleanError(err);
            const isCooldown = cleaned.toLowerCase().includes('please wait') ||
                cleaned.toLowerCase().includes('rate limit');
            state.errorMessage = cleaned;
            if (!fromStepZero && !isCooldown) {
                state.deliveryStatus = 'failed';
                state.deliveryError = cleaned;
            }
        } finally {
            state.isSendingOtp = false;
            renderAll();
        }
    }

    async function selectChannelInOtpStep(targetChannel) {
        if (state.isSendingOtp || state.isVerifyingOtp) return;
        const normalized = targetChannel === 'sms' ? 'sms' : 'email';

        if (normalized === 'email' && !state.emailAvailable) {
            state.errorMessage = 'No valid email address is registered on your account. Please verify via SMS.';
            renderAll();
            return;
        }
        if (normalized === 'sms' && !state.smsAvailable) {
            state.errorMessage = 'No valid Philippine mobile number is registered on your account. Please verify via Email.';
            renderAll();
            return;
        }
        if (normalized === state.selectedChannel) {
            if (state.deliveryStatus === 'failed' && getActiveCooldown() <= 0) {
                await dispatchOtp({ channel: normalized, isChannelSwitch: false, fromStepZero: false });
            }
            return;
        }

        const targetCooldown = normalized === 'email' ? state.emailCooldown : state.smsCooldown;
        state.selectedChannel = normalized;
        state.errorMessage = null;
        if (targetCooldown <= 0) {
            await dispatchOtp({ channel: normalized, isChannelSwitch: true, fromStepZero: false });
        } else {
            state.deliveryStatus = 'sent';
            state.deliveryError = null;
            state.deliveryMessage = normalized === 'email'
                ? 'Code already sent via Email • Check your inbox'
                : 'Code already sent via SMS • Check your messages';
            renderAll();
        }
    }

    // ── STEP 1 -> 2: Verify 6-Digit OTP ─────────────────────────────────────
    async function handleVerifyOtp() {
        if (state.isVerifyingOtp || state.isSendingOtp) return;
        const otp = getCurrentOtp().trim();

        if (otp.length !== 6) {
            state.errorMessage = isEmailSelected()
                ? 'Please enter all 6 digits of the code sent to your email.'
                : 'Please enter all 6 digits of the code sent to your mobile number.';
            renderAll();
            return;
        }
        if (state.expireRemaining <= 0) {
            state.errorMessage = 'This verification code has expired. Please tap "Resend Code" to receive a new one.';
            renderAll();
            return;
        }

        state.isVerifyingOtp = true;
        state.errorMessage = null;
        renderAll();

        try {
            const payload = {
                studentId: state.resolvedStudentId,
                otp,
            };
            if (state.challengeToken) {
                payload.challengeToken = state.challengeToken;
            }

            const { res, data } = await fetchJsonWithTimeout(
                '/api/auth/forgot-password/otp/verify',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                },
                15000
            );

            if (!res.ok) {
                throw new Error(data.error || data.message || 'OTP verification failed.');
            }

            const token = String(data.resetToken || '').trim();
            const channel = String(data.channel || state.selectedChannel || 'email').trim();
            if (data.verified !== true || !token) {
                throw new Error('OTP verification could not be confirmed. Please try again.');
            }

            clearTimers();
            state.resetToken = token;
            state.verifiedChannel = channel;
            state.step = 2;
            state.errorMessage = null;
            setTimeout(() => newPasswordInput?.focus(), 60);
        } catch (err) {
            state.errorMessage = cleanError(err);
        } finally {
            state.isVerifyingOtp = false;
            renderAll();
        }
    }

    // ── STEP 2: Submit New Password ─────────────────────────────────────────
    async function handleResetPassword() {
        if (state.isResetting) return;

        const newPassword = newPasswordInput.value;
        const confirmPassword = confirmPasswordInput.value;

        const newErr = validateNewPassword(newPassword, { studentIds: getStudentIdVariants() });
        if (newErr) {
            state.errorMessage = newErr;
            renderAll();
            newPasswordInput.focus();
            return;
        }

        const confirmErr = validateConfirmPassword(confirmPassword, newPassword);
        if (confirmErr) {
            state.errorMessage = confirmErr;
            renderAll();
            confirmPasswordInput.focus();
            return;
        }

        if (!state.resetToken.trim()) {
            state.errorMessage = 'OTP verification is required before resetting your password.';
            renderAll();
            return;
        }

        state.isResetting = true;
        state.errorMessage = null;
        renderAll();

        try {
            const { res, data } = await fetchJsonWithTimeout(
                '/api/auth/forgot-password/reset',
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        studentId: state.resolvedStudentId,
                        resetToken: state.resetToken,
                        newPassword,
                        confirmPassword,
                    }),
                },
                20000
            );

            if (!res.ok || data.success !== true) {
                throw new Error(data.error || data.message || 'Unable to reset password.');
            }

            const completedStudentId = state.resolvedStudentId;
            closeModal();

            if (loginPasswordInput) {
                loginPasswordInput.value = '';
            }
            if (loginUsernameInput && !loginUsernameInput.value.trim() && completedStudentId) {
                loginUsernameInput.value = completedStudentId;
            }
            if (loginPasswordInput) {
                loginPasswordInput.focus();
            }

            showForgotToast('Password reset successfully! Sign in with your new password.', 'success');
        } catch (err) {
            state.errorMessage = cleanError(err);
        } finally {
            state.isResetting = false;
            if (state.isOpen) renderAll();
        }
    }

    // ── Event Bindings ──────────────────────────────────────────────────────
    triggerBtn.addEventListener('click', openModal);

    if (closeBtn) {
        closeBtn.addEventListener('click', closeModal);
    }

    if (backBtn) {
        backBtn.addEventListener('click', () => {
            if (state.step === 1) {
                clearTimers();
                state.step = 0;
                state.errorMessage = null;
                renderAll();
            } else {
                closeModal();
            }
        });
    }

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && state.isOpen) {
            closeModal();
        }
    });

    // Step 0 events
    lookupForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!state.accountFound) {
            handleLookupAccount();
        } else if (state.selectedChannel) {
            dispatchOtp({ channel: state.selectedChannel, isChannelSwitch: false, fromStepZero: true });
        }
    });

    studentIdInput.addEventListener('input', () => {
        const trimmed = studentIdInput.value.trim();
        if (state.accountFound && trimmed !== state.resolvedStudentId) {
            state.accountFound = false;
            state.selectedChannel = null;
            state.errorMessage = null;
            renderAll();
        } else if (state.errorMessage) {
            state.errorMessage = null;
            renderError();
        }
    });

    methodEmailCard.addEventListener('click', () => {
        if (!state.emailAvailable || state.isSendingOtp) return;
        state.selectedChannel = 'email';
        state.errorMessage = null;
        renderAll();
    });

    methodSmsCard.addEventListener('click', () => {
        if (!state.smsAvailable || state.isSendingOtp) return;
        state.selectedChannel = 'sms';
        state.errorMessage = null;
        renderAll();
    });

    sendOtpBtn.addEventListener('click', () => {
        if (!state.selectedChannel || state.isSendingOtp) return;
        dispatchOtp({
            channel: state.selectedChannel,
            isChannelSwitch: false,
            fromStepZero: true,
        });
    });

    // Step 1 events
    channelTabEmail.addEventListener('click', () => selectChannelInOtpStep('email'));
    channelTabSms.addEventListener('click', () => selectChannelInOtpStep('sms'));

    otpInputs.forEach((input, index) => {
        input.addEventListener('input', () => {
            if (state.errorMessage) {
                state.errorMessage = null;
                renderError();
            }
            const digits = input.value.replace(/\D/g, '');
            if (digits.length > 1) {
                if (digits.length === 2) {
                    input.value = digits.slice(-1);
                    input.classList.add('filled');
                    if (index < 5) {
                        otpInputs[index + 1].focus();
                    } else {
                        input.blur();
                        if (getCurrentOtp().length === 6) handleVerifyOtp();
                    }
                    return;
                }
                const sliced = digits.slice(0, 6);
                for (let i = 0; i < 6; i++) {
                    otpInputs[i].value = sliced[i] || '';
                    otpInputs[i].classList.toggle('filled', Boolean(sliced[i]));
                }
                if (sliced.length >= 6) {
                    otpInputs[5].blur();
                    handleVerifyOtp();
                } else {
                    otpInputs[sliced.length]?.focus();
                }
                return;
            }

            input.value = digits;
            input.classList.toggle('filled', digits.length > 0);
            if (digits.length === 1) {
                if (index < 5) {
                    otpInputs[index + 1].focus();
                } else {
                    input.blur();
                    if (getCurrentOtp().length === 6) handleVerifyOtp();
                }
            }
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace') {
                if (!input.value && index > 0) {
                    otpInputs[index - 1].value = '';
                    otpInputs[index - 1].classList.remove('filled');
                    otpInputs[index - 1].focus();
                } else {
                    input.value = '';
                    input.classList.remove('filled');
                }
            } else if (e.key === 'ArrowLeft' && index > 0) {
                otpInputs[index - 1].focus();
            } else if (e.key === 'ArrowRight' && index < 5) {
                otpInputs[index + 1].focus();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                handleVerifyOtp();
            }
        });

        input.addEventListener('paste', (e) => {
            e.preventDefault();
            const pasted = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
            if (!pasted) return;
            for (let i = 0; i < 6; i++) {
                otpInputs[i].value = pasted[i] || '';
                otpInputs[i].classList.toggle('filled', Boolean(pasted[i]));
            }
            if (pasted.length === 6) {
                otpInputs[5].blur();
                handleVerifyOtp();
            } else {
                otpInputs[Math.min(pasted.length, 5)]?.focus();
            }
        });
    });

    verifyOtpBtn.addEventListener('click', handleVerifyOtp);

    resendBtn.addEventListener('click', () => {
        if (getActiveCooldown() > 0 || state.isSendingOtp) return;
        dispatchOtp({
            channel: state.selectedChannel || 'email',
            isChannelSwitch: false,
            fromStepZero: false,
        });
    });

    quickSwitchBtn.addEventListener('click', () => {
        if (state.isSendingOtp) return;
        selectChannelInOtpStep(isEmailSelected() ? 'sms' : 'email');
    });

    // Step 2 events
    resetForm.addEventListener('submit', (e) => {
        e.preventDefault();
        handleResetPassword();
    });

    const onPasswordInput = () => {
        if (state.errorMessage) {
            state.errorMessage = null;
            renderError();
        }
        renderStep2();
        refreshIcons();
    };
    newPasswordInput.addEventListener('input', onPasswordInput);
    confirmPasswordInput.addEventListener('input', onPasswordInput);

    toggleNewPwdBtn.addEventListener('click', () => {
        state.obscureNew = !state.obscureNew;
        newPasswordInput.type = state.obscureNew ? 'password' : 'text';
        setIcon(toggleNewPwdBtn, state.obscureNew ? 'eye-off' : 'eye');
        refreshIcons();
    });

    toggleConfirmPwdBtn.addEventListener('click', () => {
        state.obscureConfirm = !state.obscureConfirm;
        confirmPasswordInput.type = state.obscureConfirm ? 'password' : 'text';
        setIcon(toggleConfirmPwdBtn, state.obscureConfirm ? 'eye-off' : 'eye');
        refreshIcons();
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initForgotPasswordModal);
} else {
    initForgotPasswordModal();
}
