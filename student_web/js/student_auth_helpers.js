// ScholarDoc Student Web — Shared Authentication & Password Policy Helpers
// Mirrors lib/services/auth_service.dart and lib/services/password_policy.dart

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

/**
 * Identifies whether an identifier refers to an Admin/SuperAdmin account.
 * Student internal auth emails (`<studentId>@scholardoc.com`) MUST NOT match.
 */
export function isAdminIdentifier(identifier) {
    const cleanLower = String(identifier || '').trim().toLowerCase();
    return cleanLower === 'admin' ||
        cleanLower === 'superadmin' ||
        cleanLower.includes('admin@');
}

/**
 * Strips spaces, hyphens, and underscores and lowercases for Student ID comparison.
 * Mirrors PasswordPolicy.normalizeToken.
 */
export function normalizePasswordToken(value) {
    return String(value || '').trim().replace(/[\s\-_]/g, '').toLowerCase();
}

/**
 * Formats a password to satisfy Supabase Auth's 6-character minimum
 * (used for legacy short Student IDs).
 * Mirrors AuthService.formatAuthPassword.
 */
export function formatAuthPassword(pwd) {
    const clean = String(pwd || '').trim();
    if (clean.length > 0 && clean.length < 6) {
        return clean.padStart(6, '0');
    }
    return clean;
}

/**
 * Generates the default internal Supabase Auth email for a student ID.
 * Mirrors AuthService._getAuthEmail.
 */
export function getStudentAuthEmail(studentId) {
    const clean = String(studentId || '').trim();
    if (clean.includes('@')) return clean;
    return `${clean.replaceAll(' ', '_')}@scholardoc.com`;
}

/**
 * Evaluates whether a `student_grantees` record has completed first-login OTP
 * verification. Respects explicit `first_login_completed === false` resets.
 * Mirrors AuthService.isFirstLoginRecordCompleted.
 */
export function isFirstLoginRecordCompleted(record) {
    if (!record || typeof record !== 'object') return false;
    const docs = (record.documents && typeof record.documents === 'object') ? record.documents : null;

    const explicitlyReset = record.first_login_completed === false ||
        (docs !== null &&
            docs.first_login_completed === false &&
            docs.otp_verified_at == null &&
            docs.has_custom_password !== true);
    if (explicitlyReset) return false;

    if (record.first_login_completed === true ||
        record.has_custom_password === true ||
        record.otp_verified_at != null) {
        return true;
    }
    if (docs !== null &&
        (docs.first_login_completed === true ||
            docs.has_custom_password === true ||
            docs.otp_verified_at != null)) {
        return true;
    }
    return false;
}

/**
 * Returns true if the `student_grantees` record has been explicitly reset
 * to require first-login OTP again.
 */
export function isFirstLoginExplicitlyReset(record) {
    if (!record || typeof record !== 'object') return false;
    const docs = (record.documents && typeof record.documents === 'object') ? record.documents : null;
    return record.first_login_completed === false ||
        (docs !== null &&
            docs.first_login_completed === false &&
            docs.otp_verified_at == null &&
            docs.has_custom_password !== true);
}

/**
 * Returns the canonical auth email when a student's password was reset via
 * Forgot Password and strict canonical auth enforcement is enabled.
 * Mirrors AuthService.resolveEnforcedCanonicalAuthEmail.
 */
export function resolveEnforcedCanonicalAuthEmail(record) {
    if (!record || typeof record !== 'object') return null;
    const docs = record.documents;
    if (!docs || typeof docs !== 'object') return null;
    if (docs.enforce_canonical_auth_email !== true) return null;
    const canonical = String(docs.auth_email || docs.authEmail || '').trim();
    if (!canonical || !canonical.includes('@')) return null;
    return canonical;
}

/**
 * Collects all non-empty Student ID variants (raw + hyphen/space-stripped)
 * across entered identifier, primary student number, and matching DB records.
 */
export function collectStudentIdVariants(identifiers = [], records = []) {
    const variants = new Set();

    const addVariant = (raw) => {
        if (raw == null) return;
        const clean = String(raw).trim();
        if (!clean || clean.toLowerCase() === 'null') return;
        variants.add(clean);
        const stripped = clean.replace(/[-\s]/g, '');
        if (stripped) variants.add(stripped);
    };

    for (const id of identifiers) addVariant(id);
    for (const rec of records) {
        if (!rec || typeof rec !== 'object') continue;
        addVariant(rec.student_no);
        addVariant(rec.studentId);
    }

    return Array.from(variants);
}

/**
 * Returns true when `enteredPassword` matches any of `studentIdVariants`
 * (exact or ignoring spaces/hyphens/underscores).
 * Mirrors AuthService.doesPasswordMatchStudentId.
 */
export function doesPasswordMatchStudentId(enteredPassword, studentIdVariants = []) {
    const cleanEntered = String(enteredPassword || '').trim();
    if (!cleanEntered) return false;
    const normEntered = normalizePasswordToken(cleanEntered);
    if (!normEntered) return false;

    for (const rawVariant of studentIdVariants) {
        const cleanVariant = String(rawVariant || '').trim();
        if (!cleanVariant) continue;
        if (cleanEntered === cleanVariant) return true;
        const normVariant = normalizePasswordToken(cleanVariant);
        if (normVariant && normEntered === normVariant) return true;
    }
    return false;
}

/**
 * Builds the ordered list of password candidates to attempt against Supabase Auth.
 *
 * Security invariant (mirrors AuthService.buildStudentPasswordCandidates):
 * - Always includes ONLY the password actually entered by the user (plus its
 *   6-char zero-padded form when shorter than 6 characters).
 * - Only adds alternate Student ID formatting variants (e.g. with/without hyphens)
 *   when `allowStudentIdVariants` is true AND the user genuinely entered their
 *   Student ID as the password.
 * - An incorrect/unrelated password NEVER falls back to the Student ID.
 */
export function buildStudentPasswordCandidates({
    enteredPassword,
    studentIdVariants = [],
    allowStudentIdVariants = true,
}) {
    const candidates = new Set();

    const addCandidate = (p) => {
        if (p == null) return;
        const clean = String(p).trim();
        if (!clean) return;
        if (clean.length >= 6) {
            candidates.add(clean);
        } else {
            candidates.add(formatAuthPassword(clean));
        }
    };

    addCandidate(enteredPassword);

    if (allowStudentIdVariants &&
        doesPasswordMatchStudentId(enteredPassword, studentIdVariants)) {
        for (const variant of studentIdVariants) {
            addCandidate(variant);
        }
    }

    return Array.from(candidates);
}

/**
 * Builds the ordered list of candidate Supabase Auth emails for a student login.
 * Mirrors AuthService.loginStudent email resolution (lines 1919-1973):
 * - If `enforce_canonical_auth_email === true` with a valid `documents.auth_email`,
 *   returns STRICTLY ONLY that canonical email so superseded forgotten passwords
 *   are never accepted.
 * - Otherwise includes `documents.auth_email` (prioritized), primary & entered
 *   `@scholardoc.com` variants, `_auth@scholardoc.com` variants, and linked emails.
 */
export function buildStudentCandidateEmails({ cleanId, primaryStudentNo, records = [] }) {
    const firstRecord = Array.isArray(records) && records.length > 0 ? records[0] : null;
    const enforcedCanonicalEmail = resolveEnforcedCanonicalAuthEmail(firstRecord);
    if (enforcedCanonicalEmail) {
        return [enforcedCanonicalEmail];
    }

    const candidateEmails = new Set();
    const addEmail = (em) => {
        if (!em) return;
        const clean = String(em).trim();
        if (clean && clean.includes('@')) candidateEmails.add(clean);
    };

    // Prioritize stored documents.auth_email if present on any matching record
    for (const data of records) {
        if (data && data.documents && typeof data.documents === 'object') {
            addEmail(data.documents.auth_email || data.documents.authEmail);
        }
    }

    const trimmedId = String(cleanId || '').trim();
    const primaryNo = String(primaryStudentNo || trimmedId).trim();
    const cleanNo = trimmedId.replace(/[-\s]/g, '');
    const cleanPrimaryNo = primaryNo.replace(/[-\s]/g, '');

    if (primaryNo) {
        addEmail(getStudentAuthEmail(primaryNo));
        addEmail(`${primaryNo}_auth@scholardoc.com`);
    }
    if (trimmedId) {
        addEmail(getStudentAuthEmail(trimmedId));
        addEmail(`${trimmedId}_auth@scholardoc.com`);
    }
    if (cleanNo) {
        addEmail(`${cleanNo}@scholardoc.com`);
        addEmail(`${cleanNo}_auth@scholardoc.com`);
    }
    if (cleanPrimaryNo) {
        addEmail(`${cleanPrimaryNo}@scholardoc.com`);
        addEmail(`${cleanPrimaryNo}_auth@scholardoc.com`);
    }

    for (const data of records) {
        if (!data || typeof data !== 'object') continue;
        const sNo = String(data.student_no || '').trim();
        const sId = String(data.studentId || '').trim();
        const authEmailField = String(data.authEmail || '').trim();
        const emailField = String(data.email_address || data.email || '').trim();

        if (sNo) {
            addEmail(getStudentAuthEmail(sNo));
            addEmail(`${sNo}_auth@scholardoc.com`);
        }
        if (sId) {
            addEmail(getStudentAuthEmail(sId));
            addEmail(`${sId}_auth@scholardoc.com`);
        }
        addEmail(authEmailField);
        addEmail(emailField);
    }

    return Array.from(candidateEmails);
}

/**
 * Determines whether a student sign-in attempt may auto-provision a brand new
 * Supabase Auth account when sign-in fails.
 * Prevents duplicate account creation or UID hijacking when a returning student
 * with an existing linked auth UID enters an incorrect password.
 * Mirrors AuthService.canAutoProvisionStudentAccount.
 */
export function canAutoProvisionStudentAccount({
    hasExistingLinkedAuthUid,
    otpJustVerified,
    passwordMatchesStudentId,
}) {
    if (otpJustVerified) return true;
    if (hasExistingLinkedAuthUid) return false;
    return Boolean(passwordMatchesStudentId);
}

/**
 * Returns true if any matching `student_grantees` record already has a linked UID.
 */
export function hasLinkedAuthUid(records = []) {
    return records.some((record) => {
        const uid = String(record?.uid || '').trim();
        return uid.length > 0 && uid.toLowerCase() !== 'null';
    });
}

// ── Shared Password Policy (Mirrors lib/services/password_policy.dart) ──────

export function hasMinPasswordLength(password) {
    return typeof password === 'string' &&
        password.length >= PASSWORD_MIN_LENGTH &&
        password.length <= PASSWORD_MAX_LENGTH;
}

export function hasUppercase(password) {
    return /[A-Z]/.test(String(password || ''));
}

export function hasLowercase(password) {
    return /[a-z]/.test(String(password || ''));
}

export function hasDigit(password) {
    return /[0-9]/.test(String(password || ''));
}

export function hasSpecialChar(password) {
    return /[^A-Za-z0-9\s]/.test(String(password || ''));
}

export function hasNoEdgeWhitespace(password) {
    return typeof password === 'string' && password.length > 0 && password === password.trim();
}

export function isNotStudentId(newPassword, studentIds = []) {
    const trimmedNew = String(newPassword || '').trim();
    if (!trimmedNew) return true;
    const normNew = normalizePasswordToken(trimmedNew);
    if (!normNew) return true;

    for (const rawId of studentIds) {
        const cleanId = String(rawId || '').trim();
        if (!cleanId) continue;
        if (trimmedNew.toLowerCase() === cleanId.toLowerCase()) {
            return false;
        }
        const normId = normalizePasswordToken(cleanId);
        if (normId && normNew === normId) {
            return false;
        }
    }
    return true;
}

export function validateNewPassword(value, { studentIds = [] } = {}) {
    if (typeof value !== 'string' || value.length === 0) {
        return 'Please enter a new password';
    }
    if (value !== value.trim()) {
        return 'Password cannot start or end with spaces';
    }
    if (value.length < PASSWORD_MIN_LENGTH) {
        return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`;
    }
    if (value.length > PASSWORD_MAX_LENGTH) {
        return `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`;
    }
    if (!hasUppercase(value)) {
        return 'Include at least one uppercase letter (A–Z)';
    }
    if (!hasLowercase(value)) {
        return 'Include at least one lowercase letter (a–z)';
    }
    if (!hasDigit(value)) {
        return 'Include at least one number (0–9)';
    }
    if (!isNotStudentId(value, studentIds)) {
        return 'New password cannot be the same as your Student ID';
    }
    return null;
}

export function validateConfirmPassword(value, newPassword) {
    if (typeof value !== 'string' || value.length === 0) {
        return 'Please confirm your new password';
    }
    if (value !== newPassword) {
        return 'Passwords do not match';
    }
    return null;
}

/**
 * Evaluates password strength on a 0..4 scale.
 * Mirrors PasswordPolicy.evaluateStrength.
 */
export function evaluatePasswordStrength(password) {
    if (!password) {
        return { level: 'empty', score: 0, label: '' };
    }

    let points = 0;
    if (password.length >= PASSWORD_MIN_LENGTH) points++;
    if (password.length >= 12) points++;
    if (hasUppercase(password) && hasLowercase(password)) points++;
    if (hasDigit(password)) points++;
    if (hasSpecialChar(password)) points++;

    if (password.length < PASSWORD_MIN_LENGTH || points <= 1) {
        return { level: 'weak', score: 1, label: 'Weak' };
    }
    if (points === 2) {
        return { level: 'fair', score: 2, label: 'Fair' };
    }
    if (points === 3 || points === 4) {
        const meetsRequired = hasMinPasswordLength(password) &&
            hasUppercase(password) &&
            hasLowercase(password) &&
            hasDigit(password);
        if (meetsRequired && (hasSpecialChar(password) || password.length >= 12)) {
            return { level: 'strong', score: 4, label: 'Strong' };
        }
        return { level: 'good', score: 3, label: 'Good' };
    }
    return { level: 'strong', score: 4, label: 'Strong' };
}
