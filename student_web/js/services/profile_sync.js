// ScholarDoc Student Web — Shared Profile, Formatting & Database Sync Utilities
// Mirrors AuthService profile enrichment & live student_grantees schema whitelist

export const VALID_GRANTEE_COLUMNS = new Set([
    'uid', 'student_no', 'full_name', 'program_name', 'year_level', 'date_of_birth',
    'age', 'gender', 'civil_status', 'religion', 'mobile_number', 'email_address',
    'father_full_name', 'father_occupation', 'mother_full_name', 'mother_occupation',
    'status', 'scholarship_name', 'role', 'created_at', 'updated_at', 'studentId',
    'fullName', 'course', 'year', 'birthdate', 'email', 'contactNumber', 'createdAt',
    'updatedAt', 'saNumber', 'sa_number', 'submissionPdfUrl', 'submission_pdf_url',
    'submissionPdfName', 'submission_pdf_name', 'documents', 'idFrontUrl',
    'id_front_url', 'idBackUrl', 'id_back_url', 'atmCardUrl', 'atm_card_url',
    'atmCardFileName', 'pdfVerified', 'academicYear', 'academic_year', 'semester',
    'stickerValidated', 'sticker_validated', 'submittedAt', 'submitted_at',
    'requiresResubmission', 'adminRemarks', 'admin_remarks', 'familyDetails',
    'idValidationStatus', 'id_validation_status', 'saVerificationStatus',
    'sa_verification_status', 'profilePictureUrl', 'profile_picture_url'
]);

export function filterToValidGranteeColumns(payload = {}) {
    const clean = {};
    for (const [key, val] of Object.entries(payload)) {
        if (VALID_GRANTEE_COLUMNS.has(key) && val !== undefined) {
            clean[key] = val;
        }
    }
    return clean;
}

export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function pickNonEmpty(candidates = [], fallback = '') {
    for (const c of candidates) {
        if (c !== null && c !== undefined) {
            const s = String(c).trim();
            if (s !== '' && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined') {
                return s;
            }
        }
    }
    return fallback;
}

export function pickValidEmail(candidates = []) {
    for (const c of candidates) {
        if (c !== null && c !== undefined) {
            const s = String(c).trim();
            if (s && s.includes('@') && !s.toLowerCase().endsWith('@scholardoc.com')) {
                return s;
            }
        }
    }
    return '';
}

export function pickValidSa(candidates = []) {
    for (const c of candidates) {
        if (c !== null && c !== undefined) {
            const s = String(c).trim();
            if (s && s.toLowerCase() !== 'null' && s.toUpperCase() !== 'N/A' && s !== '—') {
                return s;
            }
        }
    }
    return '';
}

export function formatMaskedSa(sa) {
    const clean = String(sa || '').replace(/\D/g, '');
    if (!clean) return 'Not Provided';
    if (clean.length <= 4) return clean;
    const last4 = clean.slice(-4);
    return `•••• •••• ${last4}`;
}

export function toIsoDateOrNull(raw) {
    if (!raw) return null;
    const str = String(raw).trim();
    if (!str || str.toLowerCase() === 'null' || str.toUpperCase() === 'N/A') return null;
    const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
        return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    }
    if (str.includes('/')) {
        const parts = str.split('/');
        if (parts.length === 3) {
            if (parts[0].trim().length === 4) {
                return `${parts[0].trim()}-${parts[1].trim().padStart(2, '0')}-${parts[2].trim().padStart(2, '0')}`;
            }
            return `${parts[2].trim()}-${parts[0].trim().padStart(2, '0')}-${parts[1].trim().padStart(2, '0')}`;
        }
    }
    return null;
}

export function normalizePhMobile(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    let digits = trimmed.replace(/\D/g, '');
    if (digits.startsWith('63')) digits = digits.slice(2);
    if (digits.startsWith('0')) digits = digits.slice(1);
    if (/^9\d{9}$/.test(digits)) return `0${digits}`;
    return trimmed;
}

export function parseDocumentsJson(profile) {
    if (!profile) return {};
    const raw = profile.documents;
    if (!raw) return {};
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }
    return {};
}

export function parseFamilyDetails(profile) {
    if (!profile) return {};
    const raw = profile.familyDetails;
    if (!raw) return {};
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }
    return {};
}

/**
 * Extracts a friendly first name from either "LASTNAME, FIRSTNAME MIDDLENAME"
 * or "FIRSTNAME MIDDLENAME LASTNAME".
 */
export function parseFirstName(fullName) {
    const clean = String(fullName || '').trim();
    if (!clean) return 'Scholar';
    if (clean.includes(',')) {
        const afterComma = clean.split(',')[1]?.trim() || '';
        const firstToken = afterComma.split(/\s+/)[0];
        if (firstToken) return toTitleCaseWord(firstToken);
    }
    const firstToken = clean.split(/\s+/)[0];
    return firstToken ? toTitleCaseWord(firstToken) : 'Scholar';
}

function toTitleCaseWord(word) {
    if (!word) return '';
    if (word === word.toUpperCase() && word.length > 1) {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    }
    return word;
}

export function normalizeScholarshipName(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return 'TES';
    if (clean.toUpperCase().includes('TES')) return 'TES';
    return clean;
}

export function getStudentDisplayName(profile) {
    return pickNonEmpty([profile?.fullName, profile?.full_name], 'Student Scholar');
}

export function getStudentNumber(profile) {
    return pickNonEmpty([profile?.student_no, profile?.studentId], '');
}

export function getStudentProfilePhoto(profile) {
    return pickNonEmpty([profile?.profilePictureUrl, profile?.profile_picture_url], '');
}

export function getStudentCourse(profile) {
    return pickNonEmpty([profile?.course, profile?.program_name], 'Not Specified');
}

export function getStudentYear(profile) {
    return pickNonEmpty([profile?.year, profile?.year_level], 'Not Specified');
}

export function getStudentSaNumber(profile) {
    const fam = parseFamilyDetails(profile);
    const docs = parseDocumentsJson(profile);
    return pickValidSa([
        profile?.saNumber,
        profile?.sa_number,
        fam?.saNumber,
        docs?.saNumber,
        docs?.sa_number,
        docs?.atmExtractedSaNumber
    ]);
}

export function getStudentContactNumber(profile) {
    const fam = parseFamilyDetails(profile);
    return pickNonEmpty([
        profile?.contactNumber,
        profile?.mobile_number,
        fam?.contactNumber
    ], '');
}

export function getStudentPersonalEmail(profile) {
    const fam = parseFamilyDetails(profile);
    return pickValidEmail([
        profile?.email,
        profile?.email_address,
        fam?.email
    ]);
}

export function formatRelativeTime(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return '';
    const diffMs = Date.now() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const dayDiff = Math.round((todayStart - dateStart) / 86400000);
    if (dayDiff === 0) return 'Today';
    if (dayDiff === 1) return 'Yesterday';
    if (dayDiff < 7) return `${dayDiff}d ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(timestamp) {
    if (!timestamp) return { date: '—', time: '', full: '—' };
    const d = new Date(timestamp);
    if (Number.isNaN(d.getTime())) return { date: '—', time: '', full: '—' };
    const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return { date, time, full: `${date} • ${time}` };
}

/**
 * Fetches student grantee record and enriches missing name/course/year fields
 * from `school_students` (mirroring Mobile App AuthService.getStudentProfile).
 */
export async function fetchStudentGranteeProfile(sb, { uid, studentId, email } = {}) {
    if (!sb) return null;
    let studentRecord = null;

    if (uid) {
        try {
            const { data, error } = await sb
                .from('student_grantees')
                .select('*')
                .eq('uid', uid)
                .limit(1);
            if (!error && data && data.length > 0) {
                studentRecord = data[0];
            }
        } catch (_) {}
    }

    if (!studentRecord) {
        const cleanId = String(studentId || '').trim();
        const cleanEmail = String(email || '').trim();
        const clauses = [];
        if (cleanId) {
            clauses.push(`student_no.eq.${cleanId}`, `studentId.eq.${cleanId}`);
        }
        if (cleanEmail) {
            clauses.push(`email_address.eq.${cleanEmail}`, `email.eq.${cleanEmail}`);
        }
        if (clauses.length > 0) {
            try {
                const { data } = await sb
                    .from('student_grantees')
                    .select('*')
                    .or(clauses.join(','))
                    .limit(1);
                if (data && data.length > 0) {
                    studentRecord = data[0];
                }
            } catch (_) {}
        }
    }

    if (!studentRecord) return null;

    // Enrich missing core fields from school_students (matching Mobile App)
    const sNo = getStudentNumber(studentRecord);
    const needsEnrich = !pickNonEmpty([studentRecord.fullName, studentRecord.full_name]) ||
        !pickNonEmpty([studentRecord.course, studentRecord.program_name]) ||
        !pickNonEmpty([studentRecord.year, studentRecord.year_level]) ||
        !pickNonEmpty([studentRecord.date_of_birth, studentRecord.birthdate]);

    if (needsEnrich && sNo) {
        try {
            const { data: schoolRows } = await sb
                .from('school_students')
                .select('*')
                .or(`student_no.eq.${sNo},studentId.eq.${sNo}`)
                .limit(1);
            if (schoolRows && schoolRows.length > 0) {
                const s = schoolRows[0];
                studentRecord = {
                    ...studentRecord,
                    full_name: pickNonEmpty([studentRecord.full_name, studentRecord.fullName, s.full_name, s.fullName]),
                    fullName: pickNonEmpty([studentRecord.fullName, studentRecord.full_name, s.fullName, s.full_name]),
                    program_name: pickNonEmpty([studentRecord.program_name, studentRecord.course, s.program_name, s.course]),
                    course: pickNonEmpty([studentRecord.course, studentRecord.program_name, s.course, s.program_name]),
                    year_level: pickNonEmpty([studentRecord.year_level, studentRecord.year, s.year_level, s.year]),
                    year: pickNonEmpty([studentRecord.year, studentRecord.year_level, s.year, s.year_level]),
                    date_of_birth: pickNonEmpty([studentRecord.date_of_birth, studentRecord.birthdate, s.date_of_birth, s.birthdate]) || null,
                    birthdate: pickNonEmpty([studentRecord.birthdate, studentRecord.date_of_birth, s.birthdate, s.date_of_birth]) || null,
                    mobile_number: pickNonEmpty([studentRecord.mobile_number, studentRecord.contactNumber, s.mobile_number, s.contactNumber]),
                    contactNumber: pickNonEmpty([studentRecord.contactNumber, studentRecord.mobile_number, s.contactNumber, s.mobile_number]),
                };
            }
        } catch (_) {}
    }

    return studentRecord;
}

/**
 * Updates `student_grantees` cleanly using only live whitelisted columns.
 */
export async function updateStudentGranteeRecord(sb, { uid, studentNo, payload }) {
    if (!sb) throw new Error('Database client unavailable');
    const cleanPayload = filterToValidGranteeColumns(payload);
    if (uid) {
        const { error } = await sb.from('student_grantees').update(cleanPayload).eq('uid', uid);
        if (!error) return true;
        console.warn('[profile_sync] Update by uid failed, trying student_no:', error.message);
    }
    if (studentNo) {
        const { error } = await sb.from('student_grantees').update(cleanPayload).eq('student_no', studentNo);
        if (!error) return true;
        const { error: err2 } = await sb.from('student_grantees').update(cleanPayload).eq('studentId', studentNo);
        if (err2) throw err2;
        return true;
    }
    throw new Error('Missing student identifier for update');
}

/**
 * Non-blocking sync to `school_students` and `annex_form_2` when student submits or updates profile.
 */
export async function syncGranteeToRelatedTables(sb, {
    studentNo,
    fullName,
    course,
    year,
    scholarship,
    saNumber,
    academicYear,
    semester,
    mobileNumber,
    emailAddress,
    gender,
    dateOfBirth
}) {
    if (!sb || !studentNo) return;
    const nowIso = new Date().toISOString();

    // Sync school_students (best-effort)
    try {
        const schoolPatch = { updated_at: nowIso };
        if (fullName) schoolPatch.full_name = fullName;
        if (course) schoolPatch.program_name = course;
        if (year) schoolPatch.year_level = year;
        if (mobileNumber) schoolPatch.mobile_number = mobileNumber;
        if (emailAddress) schoolPatch.email_address = emailAddress;
        if (gender) schoolPatch.gender = gender;
        if (dateOfBirth) schoolPatch.date_of_birth = dateOfBirth;
        await sb.from('school_students').update(schoolPatch).eq('student_no', studentNo);
    } catch (_) {}

    // Sync annex_form_2 (best-effort)
    try {
        const annexPatch = {};
        if (fullName) annexPatch.full_name = fullName;
        if (course) annexPatch.degree_program = course;
        if (year) annexPatch.year_level = year;
        if (mobileNumber) annexPatch.contact_number = mobileNumber;
        if (emailAddress) annexPatch.email_address = emailAddress;
        if (saNumber) annexPatch.sa_number = saNumber;
        if (academicYear) annexPatch.academic_year = academicYear;
        if (semester) annexPatch.semester = semester;
        if (scholarship) annexPatch.scholarship_name = scholarship;
        if (Object.keys(annexPatch).length > 0) {
            await sb.from('annex_form_2').update(annexPatch).eq('student_no', studentNo);
        }
    } catch (_) {}
}

/**
 * Logs a student action to `audit_logs` with consistent schema matching Mobile App.
 */
export async function logStudentAudit(sb, { action, profile, uid, studentId }) {
    if (!sb || !action) return;
    try {
        const displayName = getStudentDisplayName(profile);
        const sNo = studentId || getStudentNumber(profile);
        const resolvedUid = uid || profile?.uid || window.currentStudentUid || null;
        await sb.from('audit_logs').insert({
            action,
            userName: displayName,
            adminName: displayName,
            role: 'student',
            targetUser: resolvedUid || sNo || 'unknown',
            studentId: sNo || resolvedUid || null,
            ipAddress: 'Web Browser (Student Portal)',
            timestamp: new Date().toISOString()
        });
    } catch (e) {
        console.warn('[audit_logs] Non-blocking write failed:', e?.message || e);
    }
}
