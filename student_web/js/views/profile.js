// ScholarDoc Student Web — Profile Management View
// Full Mobile App Parity (profile_screen.dart):
// Loads only authenticated student profile; adds Expand/Collapse All,
// snapshot-based Unsaved Changes diff tracking & Reset, quick-pick chips, payout stepper,
// banking status badge, validated avatar upload + audit log, and System & Account Settings.

import {
    pickNonEmpty,
    pickValidEmail,
    pickValidSa,
    toIsoDateOrNull,
    normalizePhMobile,
    parseDocumentsJson,
    parseFamilyDetails,
    getStudentDisplayName,
    getStudentNumber,
    getStudentProfilePhoto,
    normalizeScholarshipName,
    updateStudentGranteeRecord,
    syncGranteeToRelatedTables,
    logStudentAudit,
    formatDateTime,
    escapeHtml
} from '../services/profile_sync.js';
import { StorageService } from '../services/storage.js';
import { isFirstLoginRecordCompleted } from '../student_auth_helpers.js';

const sb = window.supabaseClient;
const uid = window.currentStudentUid;

const SECTION_FIELDS = {
    personal: ['input-fullname', 'input-gender', 'input-email', 'input-contact', 'input-birthdate', 'input-section'],
    academic: ['input-scholarship', 'input-course', 'input-year', 'input-scholar-year', 'input-payouts'],
    banking: ['input-sa']
};

let profileData = {};
let snapshot = {};
let allExpanded = false;

function readFormValues() {
    const out = {};
    for (const ids of Object.values(SECTION_FIELDS)) {
        for (const id of ids) {
            const el = document.getElementById(id);
            out[id] = el ? String(el.value ?? '').trim() : '';
        }
    }
    return out;
}

function captureSnapshot() {
    snapshot = readFormValues();
    updateDirtyIndicators();
}

function getDirtySections() {
    const current = readFormValues();
    const dirty = {};
    for (const [sec, ids] of Object.entries(SECTION_FIELDS)) {
        dirty[sec] = ids.some((id) => (current[id] || '') !== (snapshot[id] || ''));
    }
    return dirty;
}

function updateDirtyIndicators() {
    const dirty = getDirtySections();
    let dirtyCount = 0;
    for (const [sec, isDirty] of Object.entries(dirty)) {
        if (isDirty) dirtyCount++;
        document.getElementById(`unsaved-pill-${sec}`)?.classList.toggle('hidden', !isDirty);
        document.getElementById(`reset-${sec}-btn`)?.classList.toggle('hidden', !isDirty);
    }
    const banner = document.getElementById('profile-unsaved-banner');
    const countEl = document.getElementById('profile-unsaved-count');
    banner?.classList.toggle('hidden', dirtyCount === 0);
    if (countEl && dirtyCount > 0) {
        countEl.textContent = `You have unsaved changes in ${dirtyCount} section${dirtyCount > 1 ? 's' : ''}.`;
    }
    renderSummaryStrip();
}

function restoreSectionFromSnapshot(sectionKey) {
    const ids = SECTION_FIELDS[sectionKey] || [];
    for (const id of ids) {
        const el = document.getElementById(id);
        if (el && id in snapshot) el.value = snapshot[id];
    }
    updateDirtyIndicators();
}

function renderSummaryStrip() {
    const sch = document.getElementById('input-scholarship')?.value || 'TES';
    const yr = document.getElementById('input-year')?.value.trim() || 'Not Set';
    const sec = document.getElementById('input-section')?.value.trim() || '';
    const sa = document.getElementById('input-sa')?.value.trim() || '';
    const payouts = document.getElementById('input-payouts')?.value.trim() || '';

    const grantEl = document.getElementById('summary-grant');
    const yrSecEl = document.getElementById('summary-year-section');
    const disbEl = document.getElementById('summary-disbursement');

    if (grantEl) grantEl.textContent = sch;
    if (yrSecEl) yrSecEl.textContent = sec ? `${yr} • ${sec}` : yr;
    if (disbEl) {
        disbEl.textContent = sa
            ? (payouts ? `SA Set • ${payouts} Payout${Number(payouts) === 1 ? '' : 's'}` : 'SA Recorded')
            : 'SA Not Set';
    }
}

async function loadProfile(forceFetch = false) {
    if (forceFetch) {
        await window.refreshStudentProfile?.();
    }
    profileData = window.currentStudentProfile || {};
    if (!profileData || Object.keys(profileData).length === 0) {
        window.showToast?.('Profile Unavailable', 'Unable to load your student record. Please sign in again.', 'error');
        return;
    }

    const fam = parseFamilyDetails(profileData);
    const docs = parseDocumentsJson(profileData);

    const fullName = getStudentDisplayName(profileData);
    const studentId = getStudentNumber(profileData) || '—';
    const course = pickNonEmpty([profileData.course, profileData.program_name], 'Not Specified');
    const year = pickNonEmpty([profileData.year, profileData.year_level], 'Not Specified');
    const scholarship = normalizeScholarshipName(profileData.scholarship_name || profileData.scholarshipName);
    const status = pickNonEmpty([profileData.status], 'Active Scholar');

    // Hero Header
    const fnEl = document.getElementById('profile-fullname');
    const cyEl = document.getElementById('profile-course-year');
    const idTextEl = document.getElementById('profile-id-text');
    const schBadgeEl = document.getElementById('profile-scholarship-badge');
    const statusBadgeEl = document.getElementById('profile-status-badge');
    if (fnEl) fnEl.textContent = fullName;
    if (cyEl) cyEl.textContent = `${course} • ${year}`;
    if (idTextEl) idTextEl.textContent = `ID: ${studentId}`;
    if (schBadgeEl) schBadgeEl.textContent = scholarship;
    if (statusBadgeEl) statusBadgeEl.textContent = status;

    const personalSub = document.getElementById('personal-subtitle');
    const academicSub = document.getElementById('academic-subtitle');
    if (personalSub) personalSub.textContent = `${fullName} • Contact & identity`;
    if (academicSub) academicSub.textContent = `${scholarship} • ${year}`;

    // Avatar
    const photoUrl = getStudentProfilePhoto(profileData);
    const avatarEl = document.getElementById('profile-avatar-lg');
    if (avatarEl) {
        avatarEl.innerHTML = photoUrl
            ? `<img src="${escapeHtml(photoUrl)}" alt="Avatar" style="width:100%;height:100%;object-fit:cover;">`
            : `<span>${escapeHtml(fullName.charAt(0).toUpperCase() || 'S')}</span>`;
    }

    // Personal Info
    document.getElementById('input-fullname').value = fullName === 'Student Scholar' ? '' : fullName;

    const genderSelect = document.getElementById('input-gender');
    const rawGender = pickNonEmpty([profileData.gender, fam.gender], 'Male');
    let normGender = 'Male';
    if (rawGender.toLowerCase().startsWith('f')) normGender = 'Female';
    else if (rawGender.toLowerCase().includes('prefer')) normGender = 'Prefer not to say';
    else if (rawGender && rawGender !== 'Not Specified' && rawGender !== 'N/A') normGender = rawGender;
    if (genderSelect) {
        if (![...genderSelect.options].some((o) => o.value === normGender)) {
            const opt = document.createElement('option');
            opt.value = normGender;
            opt.textContent = normGender;
            genderSelect.appendChild(opt);
        }
        genderSelect.value = normGender;
    }

    document.getElementById('input-email').value = pickValidEmail([profileData.email, profileData.email_address, fam.email]);
    document.getElementById('input-contact').value = pickNonEmpty([profileData.contactNumber, profileData.mobile_number, fam.contactNumber]);
    document.getElementById('input-section').value = pickNonEmpty([profileData.section, fam.section, fam.section_name]);
    document.getElementById('input-birthdate').value = toIsoDateOrNull(pickNonEmpty([profileData.date_of_birth, profileData.birthdate, fam.birthdate])) || '';

    // Academic Info
    document.getElementById('input-studentid').value = studentId;
    const schSelect = document.getElementById('input-scholarship');
    if (schSelect) {
        if (![...schSelect.options].some((o) => o.value === scholarship)) {
            const opt = document.createElement('option');
            opt.value = scholarship;
            opt.textContent = scholarship;
            schSelect.appendChild(opt);
        }
        schSelect.value = scholarship;
    }
    document.getElementById('input-course').value = pickNonEmpty([profileData.course, profileData.program_name]);
    document.getElementById('input-year').value = pickNonEmpty([profileData.year, profileData.year_level]);
    document.getElementById('input-scholar-year').value = pickNonEmpty([
        profileData.scholarYearLevel,
        profileData.yearBecameScholar,
        profileData.year_became_scholar,
        fam.scholarYearLevel,
        fam.yearBecameScholar,
        fam.year_became_scholar
    ]);
    const pRec = profileData.payoutsReceived ?? fam.payoutsReceived ?? profileData.payouts_received ?? fam.payouts_received;
    const hasP = pRec !== null && pRec !== undefined && String(pRec).trim() !== '' && String(pRec).toLowerCase() !== 'null';
    document.getElementById('input-payouts').value = hasP ? String(pRec).trim() : '0';

    // Banking Info & Badge
    const resolvedSa = pickValidSa([
        profileData.saNumber,
        profileData.sa_number,
        fam.saNumber,
        docs.saNumber,
        docs.sa_number,
        docs.atmExtractedSaNumber
    ]);
    document.getElementById('input-sa').value = resolvedSa;
    const saStatus = pickNonEmpty([profileData.saVerificationStatus, profileData.sa_verification_status]).toLowerCase();
    const bankBadge = document.getElementById('banking-status-badge');
    const bankSub = document.getElementById('banking-subtitle');
    if (bankBadge) {
        if (resolvedSa && (saStatus.includes('verif') || saStatus.includes('approv'))) {
            bankBadge.textContent = 'Verified Account';
            bankBadge.className = 'badge badge-success';
        } else if (resolvedSa) {
            bankBadge.textContent = 'Recorded';
            bankBadge.className = 'badge badge-info';
        } else {
            bankBadge.textContent = 'Not Configured';
            bankBadge.className = 'badge badge-neutral';
        }
    }
    if (bankSub) {
        bankSub.textContent = resolvedSa ? `SA Account: ${resolvedSa}` : 'Registered Landbank Savings Account (SA) information';
    }

    // Password Security Status Row
    const hasCustomPwd = docs.has_custom_password === true || profileData.has_custom_password === true;
    const pwdUpdatedAt = docs.password_updated_at || null;
    const pwdBadge = document.getElementById('profile-pwd-badge');
    const pwdSub = document.getElementById('profile-pwd-subtitle');
    if (pwdBadge) {
        pwdBadge.textContent = hasCustomPwd ? 'Secured' : 'Recommended';
        pwdBadge.className = hasCustomPwd ? 'badge badge-success' : 'badge badge-warning';
    }
    if (pwdSub) {
        pwdSub.textContent = hasCustomPwd
            ? (pwdUpdatedAt ? `Custom password active • Last updated ${formatDateTime(pwdUpdatedAt).date}` : 'Custom password is active on your account')
            : 'Using default Student ID password — update via Email/SMS OTP for stronger protection';
    }

    captureSnapshot();
    if (window.lucide) window.lucide.createIcons();
}

// ─── Save Profile Changes (Single Section or Save All) ──────────────────────
async function saveProfileChanges(sectionLabel = 'all') {
    const fullName = document.getElementById('input-fullname')?.value.trim() || '';
    const gender = document.getElementById('input-gender')?.value || 'Male';
    const email = document.getElementById('input-email')?.value.trim() || '';
    const contactRaw = document.getElementById('input-contact')?.value.trim() || '';
    const contact = normalizePhMobile(contactRaw);
    const birthdate = toIsoDateOrNull(document.getElementById('input-birthdate')?.value || '');
    const section = document.getElementById('input-section')?.value.trim() || '';
    const scholarship = document.getElementById('input-scholarship')?.value || 'TES';
    const course = document.getElementById('input-course')?.value.trim() || '';
    const year = document.getElementById('input-year')?.value.trim() || '';
    const scholarYear = document.getElementById('input-scholar-year')?.value.trim() || '';
    const payouts = document.getElementById('input-payouts')?.value.trim() || '0';
    const sa = document.getElementById('input-sa')?.value.replace(/\D/g, '').trim() || '';

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        window.showToast?.('Invalid Email', 'Please enter a valid personal email address.', 'warning');
        return;
    }
    if (sa && (sa.length < 10 || sa.length > 12)) {
        window.showToast?.('Invalid SA Number', 'Landbank SA Number must be 10 to 12 numeric digits.', 'warning');
        return;
    }

    const studentNo = getStudentNumber(profileData);
    const existingFam = parseFamilyDetails(profileData);
    const existingDocs = parseDocumentsJson(profileData);
    const nowIso = new Date().toISOString();

    const updatedFam = {
        ...existingFam,
        gender,
        email: email || existingFam.email || null,
        contactNumber: contact || existingFam.contactNumber || null,
        birthdate: birthdate || existingFam.birthdate || null,
        section: section || null,
        scholarYearLevel: scholarYear || null,
        yearBecameScholar: scholarYear || null,
        payoutsReceived: Number(payouts) || 0,
        saNumber: sa || existingFam.saNumber || null
    };

    const payload = {
        fullName: fullName || undefined,
        full_name: fullName || undefined,
        gender,
        email: email || null,
        email_address: email || null,
        contactNumber: contact || null,
        mobile_number: contact || null,
        birthdate,
        date_of_birth: birthdate,
        scholarship_name: scholarship,
        course: course || undefined,
        program_name: course || undefined,
        year: year || undefined,
        year_level: year || undefined,
        saNumber: sa || null,
        sa_number: sa || null,
        familyDetails: updatedFam,
        documents: sa ? { ...existingDocs, saNumber: sa, sa_number: sa } : existingDocs,
        updated_at: nowIso,
        updatedAt: nowIso
    };

    try {
        await updateStudentGranteeRecord(sb, { uid, studentNo, payload });

        // Sync school_students, annex_form_2 & Supabase Auth metadata
        await syncGranteeToRelatedTables(sb, {
            studentNo,
            fullName,
            course,
            year,
            scholarship,
            saNumber: sa,
            mobileNumber: contact,
            emailAddress: email,
            gender,
            dateOfBirth: birthdate
        });

        try {
            await sb.auth.updateUser({
                data: {
                    full_name: fullName,
                    course,
                    year_level: year,
                    contact_number: contact
                }
            });
        } catch (_) {}

        await logStudentAudit(sb, {
            action: sectionLabel === 'all'
                ? 'Updated student profile information'
                : `Updated profile (${sectionLabel} section)`,
            profile: profileData,
            uid,
            studentId: studentNo
        });

        await loadProfile(true);
        window.showToast?.('Profile Saved', 'Your profile changes have been synchronized.', 'success');
    } catch (err) {
        console.error('[Profile save]', err);
        window.showToast?.('Save Failed', err.message || 'Unable to save profile updates.', 'error');
    }
}

// ─── Avatar Upload ──────────────────────────────────────────────────────────
document.getElementById('btn-change-avatar')?.addEventListener('click', () => {
    document.getElementById('input-avatar-file')?.click();
});
document.getElementById('input-avatar-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
        window.showToast?.('Uploading Photo', 'Uploading your new profile picture...', 'info');
        const url = await StorageService.uploadProfilePicture(file);
        const nowIso = new Date().toISOString();
        const studentNo = getStudentNumber(profileData);
        await updateStudentGranteeRecord(sb, {
            uid,
            studentNo,
            payload: {
                profilePictureUrl: url,
                profile_picture_url: url,
                updated_at: nowIso,
                updatedAt: nowIso
            }
        });
        await logStudentAudit(sb, {
            action: 'Updated profile picture',
            profile: profileData,
            uid,
            studentId: studentNo
        });
        await loadProfile(true);
        window.showToast?.('Photo Updated', 'Your profile picture has been updated.', 'success');
    } catch (err) {
        window.showToast?.('Upload Failed', err.message || 'Could not update profile picture.', 'error');
    }
});

// ─── Accordions, Quick Chips, Payouts Stepper & Dirty Listeners ─────────────
document.querySelectorAll('[data-toggle-section]').forEach((hdr) => {
    hdr.addEventListener('click', () => {
        const key = hdr.dataset.toggleSection;
        document.getElementById(`section-${key}`)?.classList.toggle('open');
    });
});

document.getElementById('btn-toggle-all-sections')?.addEventListener('click', () => {
    allExpanded = !allExpanded;
    ['personal', 'academic', 'banking'].forEach((k) => {
        document.getElementById(`section-${k}`)?.classList.toggle('open', allExpanded);
    });
    const lbl = document.getElementById('toggle-all-label');
    if (lbl) lbl.textContent = allExpanded ? 'Collapse All' : 'Expand All';
});

document.querySelectorAll('.quick-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
        const target = document.getElementById(chip.dataset.target);
        if (target) {
            target.value = chip.dataset.val || '';
            updateDirtyIndicators();
        }
    });
});

document.getElementById('btn-payouts-dec')?.addEventListener('click', () => {
    const input = document.getElementById('input-payouts');
    if (!input) return;
    input.value = String(Math.max(0, (parseInt(input.value, 10) || 0) - 1));
    updateDirtyIndicators();
});
document.getElementById('btn-payouts-inc')?.addEventListener('click', () => {
    const input = document.getElementById('input-payouts');
    if (!input) return;
    input.value = String(Math.min(20, (parseInt(input.value, 10) || 0) + 1));
    updateDirtyIndicators();
});

for (const ids of Object.values(SECTION_FIELDS)) {
    for (const id of ids) {
        const el = document.getElementById(id);
        el?.addEventListener('input', updateDirtyIndicators);
        el?.addEventListener('change', updateDirtyIndicators);
    }
}

document.getElementById('reset-personal-btn')?.addEventListener('click', () => restoreSectionFromSnapshot('personal'));
document.getElementById('reset-academic-btn')?.addEventListener('click', () => restoreSectionFromSnapshot('academic'));
document.getElementById('reset-banking-btn')?.addEventListener('click', () => restoreSectionFromSnapshot('banking'));

document.getElementById('btn-discard-all')?.addEventListener('click', () => {
    restoreSectionFromSnapshot('personal');
    restoreSectionFromSnapshot('academic');
    restoreSectionFromSnapshot('banking');
    window.showToast?.('Reverted', 'Unsaved profile edits have been discarded.', 'info');
});

document.getElementById('btn-save-all-top')?.addEventListener('click', () => saveProfileChanges('all'));
document.getElementById('save-personal-btn')?.addEventListener('click', () => saveProfileChanges('personal'));
document.getElementById('save-academic-btn')?.addEventListener('click', () => saveProfileChanges('academic'));
document.getElementById('save-banking-btn')?.addEventListener('click', () => saveProfileChanges('banking'));

document.getElementById('refresh-profile-btn')?.addEventListener('click', async () => {
    await loadProfile(true);
    window.showToast?.('Profile Synced', 'Loaded latest scholarship and profile records.', 'success');
});

document.getElementById('profile-id-pill')?.addEventListener('click', async () => {
    const sNo = getStudentNumber(profileData);
    if (!sNo) return;
    try {
        await navigator.clipboard.writeText(sNo);
        window.showToast?.('Copied', `Student ID (${sNo}) copied to clipboard.`, 'info');
    } catch (_) {}
});

// System & Account Settings actions
document.getElementById('profile-theme-toggle-btn')?.addEventListener('click', () => {
    window.toggleStudentTheme?.();
});

document.getElementById('row-open-change-password')?.addEventListener('click', () => {
    if (!isFirstLoginRecordCompleted(profileData)) {
        window.showToast?.('Verification Required', 'Complete first-login OTP verification before changing your password.', 'warning');
        return;
    }
    window.loadView?.('change_password');
});

document.getElementById('row-open-activity-log')?.addEventListener('click', () => {
    window.loadView?.('activity_log');
});

document.getElementById('profile-logout-btn')?.addEventListener('click', () => {
    window.handleStudentLogout?.();
});

// Init
loadProfile(false);
