// ScholarDoc Student Web — Academic Term Service
// Mirrors lib/services/academic_term_service.dart

const STORAGE_KEY_AY = 'scholardoc_active_academic_year';
const STORAGE_KEY_SEM = 'scholardoc_active_semester';

export const DEFAULT_ACADEMIC_YEAR = '2024-2025';
export const DEFAULT_SEMESTER = '1st Semester';

let _currentTerm = {
    academicYear: DEFAULT_ACADEMIC_YEAR,
    semester: DEFAULT_SEMESTER
};

/**
 * Normalizes any representation of an Academic Year into standard "YYYY-YYYY" format.
 */
export function normalizeYear(raw) {
    if (!raw) return '';
    let clean = String(raw)
        .replace(/\b2[oO]([0-9]{2})/gi, (_, tail) => `20${tail}`)
        .replace(/[oO](?=\d)/g, '0')
        .replace(/(?<=\d)[oO]/g, '0');

    clean = clean.replace(
        /[\u002D\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D/\\~_.]|(?<=\d)\s*(?:to|until)\s*(?=\d)/gi,
        '-'
    );

    clean = clean.replace(/\b(20)\s+(\d{2})\b/g, '$1$2');

    const match = clean.match(/(20\d{2})\s*-\s*(20\d{2}|\d{2})/);
    if (match) {
        const start = match[1];
        let end = match[2];
        if (end.length === 2) {
            end = `${start.substring(0, 2)}${end}`;
        }
        return `${start}-${end}`;
    }

    const singleMatch = clean.match(/\b(20\d{2})\b/);
    if (singleMatch) {
        const y = parseInt(singleMatch[1], 10);
        return `${y}-${y + 1}`;
    }

    return clean.trim();
}

/**
 * Normalizes semester string into "1st Semester", "2nd Semester", or "Summer / Midyear".
 */
export function normalizeSemester(raw) {
    if (!raw) return '';
    const lower = String(raw)
        .toLowerCase()
        .trim()
        .replace(/[\u00B0\u00BA˚]/g, '*')
        .replace(/\s+/g, ' ');

    const is2nd =
        /\b(?:2\s*nd|2\s*rd|second|2[*+#~^•]+|2)\s*[.-]?\s*sem(?:est(?:er|el|r|ev|or)?)?\b/i.test(lower) ||
        /\bsem(?:est(?:er|el|r|ev|or)?)?\s*[.\-:/]?\s*(?:2|ii)\b/i.test(lower) ||
        /\b(?:2|ii)\s*[/-]\s*sem\b/i.test(lower) ||
        /\b2nd\s+semester\b/i.test(lower) ||
        /\bsecond\s+semester\b/i.test(lower) ||
        lower.includes('2* semester') ||
        lower.includes('2* sem');
    if (is2nd) return '2nd Semester';

    const is1st =
        /\b(?:1\s*st|1\s*sl|1\s*si|first|[il]\s*st|1[*+#~^•]+|1)\s*[.-]?\s*sem(?:est(?:er|el|r|ev|or)?)?\b/i.test(lower) ||
        /\bsem(?:est(?:er|el|r|ev|or)?)?\s*[.\-:/]?\s*(?:1|i)\b/i.test(lower) ||
        /\b(?:1|i)\s*[/-]\s*sem\b/i.test(lower) ||
        /\b1st\s+semester\b/i.test(lower) ||
        /\bfirst\s+semester\b/i.test(lower) ||
        /\b[il]st\s+sem(?:ester)?\b/i.test(lower) ||
        lower.includes('1* semester') ||
        lower.includes('1* sem');
    if (is1st) return '1st Semester';

    if (lower.includes('summer') || lower.includes('midyear') || lower.includes('mid-year') || lower.includes('mid year')) {
        return 'Summer / Midyear';
    }

    if (['1st sem', '1st semester', 'first sem', 'first semester', '1st'].includes(lower)) {
        return '1st Semester';
    }
    if (['2nd sem', '2nd semester', 'second sem', 'second semester', '2nd'].includes(lower)) {
        return '2nd Semester';
    }

    return String(raw).trim();
}

export function isYearMatching(a, b) {
    const normA = normalizeYear(a);
    const normB = normalizeYear(b);
    return Boolean(normA && normB && normA === normB);
}

export function isSemesterMatching(a, b) {
    const normA = normalizeSemester(a);
    const normB = normalizeSemester(b);
    return Boolean(normA && normB && normA === normB);
}

export function createTerm(academicYear, semester) {
    const ay = normalizeYear(academicYear || DEFAULT_ACADEMIC_YEAR) || DEFAULT_ACADEMIC_YEAR;
    const sem = normalizeSemester(semester || DEFAULT_SEMESTER) || DEFAULT_SEMESTER;
    return {
        academicYear: ay,
        semester: sem,
        displayString: `AY ${ay} • ${sem}`,
        shortString: `AY ${ay}, ${sem.toLowerCase().includes('1st') ? '1st Sem' : sem.toLowerCase().includes('2nd') ? '2nd Sem' : sem}`
    };
}

export function termsEqual(a, b) {
    if (!a || !b) return false;
    return isYearMatching(a.academicYear, b.academicYear) &&
        isSemesterMatching(a.semester, b.semester);
}

export function getCurrentTerm() {
    return createTerm(_currentTerm.academicYear, _currentTerm.semester);
}

export function setActiveTerm(academicYear, semester) {
    const term = createTerm(academicYear, semester);
    _currentTerm = {
        academicYear: term.academicYear,
        semester: term.semester
    };
    try {
        localStorage.setItem(STORAGE_KEY_AY, term.academicYear);
        localStorage.setItem(STORAGE_KEY_SEM, term.semester);
    } catch (_) {}
    window.currentAcademicTerm = term;
    return term;
}

/**
 * Syncs the active academic period using the same 6-tier cascade as Mobile App:
 * 1. Backend REST API (/api/academic-term/current)
 * 2. Supabase system_settings
 * 3. Student grantee record (if studentUid provided)
 * 4. Supabase annex_form_2 latest record
 * 5. Supabase student_grantees latest configured record
 * 6. localStorage cache / default fallback
 */
export async function syncActiveTerm({ supabaseClient, studentUid } = {}) {
    const sb = supabaseClient || window.supabaseClient;

    // Load cached first so getCurrentTerm() is never stale during network wait
    try {
        const cachedAy = localStorage.getItem(STORAGE_KEY_AY);
        const cachedSem = localStorage.getItem(STORAGE_KEY_SEM);
        if (cachedAy && cachedSem) {
            _currentTerm = {
                academicYear: normalizeYear(cachedAy),
                semester: normalizeSemester(cachedSem)
            };
        }
    } catch (_) {}

    // 1. Backend REST API
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await fetch('/api/academic-term/current', { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
            const data = await res.json();
            if (data?.academicYear && data?.semester) {
                return setActiveTerm(data.academicYear, data.semester);
            }
        }
    } catch (_) {}

    // 2. Supabase system_settings
    if (sb) {
        try {
            const { data } = await sb
                .from('system_settings')
                .select('key, value')
                .in('key', ['academic_term', 'current_academic_year', 'current_semester']);
            if (Array.isArray(data) && data.length > 0) {
                let ay = '';
                let sem = '';
                for (const row of data) {
                    if (row.key === 'academic_term') {
                        const val = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
                        if (val && typeof val === 'object') {
                            ay = val.academic_year || val.academicYear || '';
                            sem = val.semester || '';
                            break;
                        }
                    } else if (row.key === 'current_academic_year') {
                        ay = String(row.value || '');
                    } else if (row.key === 'current_semester') {
                        sem = String(row.value || '');
                    }
                }
                if (ay && sem) return setActiveTerm(ay, sem);
            }
        } catch (_) {}

        // 3. Student grantee record
        if (studentUid) {
            try {
                const { data } = await sb
                    .from('student_grantees')
                    .select('academic_year, academicYear, semester')
                    .eq('uid', studentUid)
                    .limit(1);
                if (data && data.length > 0) {
                    const ay = data[0].academic_year || data[0].academicYear;
                    const sem = data[0].semester;
                    if (ay && sem) return setActiveTerm(ay, sem);
                }
            } catch (_) {}
        }

        // 4. annex_form_2 latest configured term
        try {
            const { data } = await sb
                .from('annex_form_2')
                .select('academic_year, semester')
                .order('created_at', { ascending: false })
                .limit(1);
            if (data && data.length > 0 && data[0].academic_year && data[0].semester) {
                return setActiveTerm(data[0].academic_year, data[0].semester);
            }
        } catch (_) {}
    }

    return setActiveTerm(_currentTerm.academicYear, _currentTerm.semester);
}

/**
 * Determines whether a student's documentary submission applies to `targetTerm`
 * (mirrors Mobile App semester-reset logic in home_screen.dart & status_tracking_screen.dart).
 */
export function evaluateSubmissionForTerm(profile, targetTerm) {
    const term = targetTerm || getCurrentTerm();
    const docs = (profile?.documents && typeof profile.documents === 'object')
        ? profile.documents
        : (() => {
            try { return typeof profile?.documents === 'string' ? JSON.parse(profile.documents) : {}; }
            catch (_) { return {}; }
        })();

    const pdfUrl = profile?.submissionPdfUrl || profile?.submission_pdf_url || docs.submissionPdfUrl || '';
    const frontUrl = profile?.idFrontUrl || profile?.id_front_url || docs.idFrontUrl || '';
    const backUrl = profile?.idBackUrl || profile?.id_back_url || docs.idBackUrl || '';
    const atmUrl = profile?.atmCardUrl || profile?.atm_card_url || docs.atmCardUrl || '';
    const corUrl = docs.corUrl || '';
    const depositUrl = docs.depositSlipUrl || '';
    const submittedAt = profile?.submittedAt || profile?.submitted_at || docs.submittedAt || null;

    const hasRawSubmission = Boolean(
        pdfUrl || frontUrl || backUrl || atmUrl || corUrl || depositUrl || submittedAt
    );

    const subAy = String(profile?.academicYear || profile?.academic_year || docs.academicYear || docs.corAcademicYear || '').trim();
    const subSem = String(profile?.semester || docs.semester || docs.corSemester || '').trim();

    let termMatches = false;
    if (subAy && subSem) {
        termMatches = isYearMatching(subAy, term.academicYear) && isSemesterMatching(subSem, term.semester);
    } else if (hasRawSubmission && !subAy && !subSem) {
        // Legacy record with no term metadata only matches the currently active term
        termMatches = termsEqual(term, getCurrentTerm());
    }

    return {
        hasRawSubmission,
        termMatches,
        hasSubmittedForTerm: hasRawSubmission && termMatches,
        submittedAcademicYear: subAy ? normalizeYear(subAy) : '',
        submittedSemester: subSem ? normalizeSemester(subSem) : '',
        submittedAt
    };
}

/**
 * Builds the selectable list of academic cycles for the Verification Status term switcher.
 */
export function getAvailableTerms(profile) {
    const current = getCurrentTerm();
    const list = [current];

    const addUnique = (ay, sem) => {
        if (!ay || !sem) return;
        const candidate = createTerm(ay, sem);
        if (!list.some((t) => termsEqual(t, candidate))) {
            list.push(candidate);
        }
    };

    if (profile) {
        const docs = (profile.documents && typeof profile.documents === 'object') ? profile.documents : {};
        addUnique(profile.academicYear || profile.academic_year || docs.academicYear, profile.semester || docs.semester);
    }

    const standardCycles = [
        ['2026-2027', '1st Semester'],
        ['2025-2026', '2nd Semester'],
        ['2025-2026', '1st Semester'],
        ['2024-2025', '2nd Semester'],
        ['2024-2025', '1st Semester']
    ];
    for (const [ay, sem] of standardCycles) {
        addUnique(ay, sem);
    }

    return list;
}

export const AcademicTermService = {
    normalizeYear,
    normalizeSemester,
    isYearMatching,
    isSemesterMatching,
    createTerm,
    termsEqual,
    getCurrentTerm,
    setActiveTerm,
    syncActiveTerm,
    evaluateSubmissionForTerm,
    getAvailableTerms
};

window.AcademicTermService = AcademicTermService;
