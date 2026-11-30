// ScholarDoc Student Web — Password Change & Email/SMS OTP Service
// Mirrors lib/services/auth_service.dart 5-stage password change flow

import {
    validateNewPassword,
    validateConfirmPassword,
    buildStudentPasswordCandidates,
    collectStudentIdVariants,
    isFirstLoginRecordCompleted,
    getStudentAuthEmail
} from '../student_auth_helpers.js';
import {
    getStudentNumber,
    getStudentContactNumber,
    parseDocumentsJson,
    updateStudentGranteeRecord,
    logStudentAudit
} from './profile_sync.js';
import { NotificationService } from './notifications.js';

async function postJson(url, payload) {
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
}

/**
 * Checks whether the student is allowed to change password and validates
 * current password via live Supabase re-authentication + queries available OTP channels.
 */
export async function verifyPasswordChangePrerequisites(sb, {
    currentPassword,
    newPassword,
    confirmPassword,
    profile
}) {
    if (!sb) throw new Error('Authentication client unavailable.');

    const { data: { session } } = await sb.auth.getSession();
    if (!session?.user) {
        throw new Error('Your session has expired. Please log in again.');
    }

    if (profile && !isFirstLoginRecordCompleted(profile)) {
        throw new Error('Please complete first-login OTP verification before changing your password.');
    }

    const studentId = getStudentNumber(profile);
    const idVariants = collectStudentIdVariants([studentId], profile ? [profile] : []);

    if (!currentPassword || !currentPassword.trim()) {
        throw new Error('Please enter your current password.');
    }

    const newPwdErr = validateNewPassword(newPassword, { studentIds: idVariants });
    if (newPwdErr) throw new Error(newPwdErr);

    const confirmErr = validateConfirmPassword(confirmPassword, newPassword);
    if (confirmErr) throw new Error(confirmErr);

    if (currentPassword === newPassword) {
        throw new Error('New password must be different from your current password.');
    }

    // Re-authenticate with current Supabase Auth email using Mobile App password candidates
    const authEmail = session.user.email || getStudentAuthEmail(studentId);
    const candidates = buildStudentPasswordCandidates({
        enteredPassword: currentPassword,
        studentIdVariants: idVariants,
        allowStudentIdVariants: true
    });

    let reauthed = false;
    for (const candidate of candidates) {
        const { error } = await sb.auth.signInWithPassword({
            email: authEmail,
            password: candidate
        });
        if (!error) {
            reauthed = true;
            break;
        }
    }

    if (!reauthed) {
        throw new Error('Current password is incorrect. Please check and try again.');
    }

    // Fetch available Email / SMS OTP channels from backend
    const { ok, data } = await postJson('/api/auth/password-change/otp/channels', {
        studentId
    });
    if (!ok || !data?.success) {
        throw new Error(data?.error || 'Could not retrieve verification channels.');
    }

    return {
        studentId: data.studentId || studentId,
        fullName: data.fullName || profile?.fullName || profile?.full_name || 'Student Scholar',
        maskedPhone: data.maskedPhone || 'Not registered',
        maskedEmail: data.maskedEmail || 'Not registered',
        availableChannels: data.availableChannels || { sms: false, email: false },
        channelCooldowns: data.channelCooldowns || { sms: 0, email: 0 }
    };
}

export async function sendPasswordChangeOtp({ studentId, channel }) {
    const { ok, status, data } = await postJson('/api/auth/password-change/otp/send', {
        studentId,
        channel
    });
    if (!ok || !data?.success) {
        const err = new Error(data?.error || `Failed to send ${channel.toUpperCase()} OTP.`);
        err.status = status;
        err.payload = data;
        throw err;
    }
    return data;
}

export async function getPasswordChangeDeliveryStatus(studentId) {
    const res = await fetch(`/api/auth/password-change/otp/delivery-status?studentId=${encodeURIComponent(studentId)}`);
    return res.json().catch(() => ({ success: false }));
}

export async function verifyPasswordChangeOtp({ studentId, otp, challengeToken }) {
    const { ok, data } = await postJson('/api/auth/password-change/otp/verify', {
        studentId,
        otp,
        challengeToken
    });
    if (!ok || !data?.success || !data?.verificationToken) {
        const err = new Error(data?.error || 'Invalid or expired OTP code.');
        err.payload = data;
        throw err;
    }
    return data;
}

/**
 * Finalizes password update:
 * 1. Validates & consumes single-use verification token on backend
 * 2. Updates Supabase Auth password + user metadata
 * 3. Signs out other devices (`scope: 'others'`)
 * 4. Syncs `student_grantees.documents` (`has_custom_password`, `password_updated_at`, `auth_email`, `enforce_canonical_auth_email`)
 * 5. Writes `audit_logs`, in-app `notifications`, and best-effort SMS alert
 */
export async function completePasswordChange(sb, {
    studentId,
    verificationToken,
    newPassword,
    profile,
    uid,
    channel = 'email'
}) {
    const { ok, data } = await postJson('/api/auth/password-change/otp/validate', {
        studentId,
        verificationToken,
        consume: true
    });
    if (!ok || !data?.valid) {
        throw new Error(data?.error || 'OTP verification could not be confirmed.');
    }

    const nowIso = new Date().toISOString();
    const { data: updateData, error: updateError } = await sb.auth.updateUser({
        password: newPassword,
        data: {
            has_custom_password: true,
            password_updated_at: nowIso
        }
    });
    if (updateError) {
        throw new Error(updateError.message || 'Failed to update password in authentication service.');
    }

    // Revoke other active sessions (matching Mobile App)
    try {
        await sb.auth.signOut({ scope: 'others' });
    } catch (_) {}

    const authEmail = updateData?.user?.email || (await sb.auth.getSession()).data?.session?.user?.email || null;
    const resolvedUid = uid || updateData?.user?.id || profile?.uid || window.currentStudentUid;
    const existingDocs = parseDocumentsJson(profile);
    const updatedDocs = {
        ...existingDocs,
        first_login_completed: true,
        has_custom_password: true,
        password_updated_at: nowIso,
        password_change_channel: channel,
        ...(authEmail ? { auth_email: authEmail, enforce_canonical_auth_email: true } : {})
    };

    try {
        await updateStudentGranteeRecord(sb, {
            uid: resolvedUid,
            studentNo: studentId,
            payload: {
                documents: updatedDocs,
                updated_at: nowIso,
                updatedAt: nowIso
            }
        });
        if (window.currentStudentProfile) {
            window.currentStudentProfile.documents = updatedDocs;
            window.currentStudentProfile.updated_at = nowIso;
        }
    } catch (e) {
        console.warn('[password_change] Grantee metadata sync warning:', e?.message || e);
    }

    const channelLabel = channel === 'sms' ? 'SMS' : 'Email';
    await logStudentAudit(sb, {
        action: `Changed account password (verified via ${channelLabel} OTP)`,
        profile,
        uid: resolvedUid,
        studentId
    });

    await NotificationService.sendNotification({
        studentId: resolvedUid,
        title: 'Password Updated Successfully',
        message: `Your ScholarDoc account password was updated via ${channelLabel} OTP verification and other sessions were signed out. If you did not perform this action, contact the Scholarship Office immediately.`,
        type: 'success'
    });

    const phone = getStudentContactNumber(profile);
    if (phone) {
        NotificationService.sendStudentSms({
            studentId,
            uid: resolvedUid,
            studentNo: studentId,
            phone,
            eventType: 'password_changed',
            title: 'Password Updated',
            message: `ScholarDoc Security Alert: Your password for Student ID ${studentId} was successfully updated. If this was not you, contact the USTP Scholarship Office immediately.`
        });
    }

    return { success: true, passwordUpdatedAt: nowIso };
}
