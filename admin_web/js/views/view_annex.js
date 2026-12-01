// js/views/view_annex.js
import { BillingService } from '../services/billing_service.js';
import { AdminNotificationService } from '../services/admin_notification_service.js';
import { AcademicYearService } from '../services/academic_year_service.js';

const supabase = window.supabaseClient;

// State
let rawForm2Records = [];
let rawForm3Records = [];
let currentFilteredF2 = [];
let currentFilteredF3 = [];
let activeTab = 'f2'; // 'f2' or 'f3'
let totalArchivedRecordsCount = 0;

// Normalization & Matching Helpers for Scholarship Program, Batch, Year Level, Sex & Multi-Token Search
const MASTERLIST_META_REGISTRY_STUDENT_ID = 'admin_masterlist_meta_registry';

function normalizeScholarshipName(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const u = s.toUpperCase();
    if (u === 'TES' || u === 'CHED TES' || u === 'CHED-TES' || u.includes('TERTIARY EDUCATION SUBSIDY')) return 'CHED TES';
    if (u === 'TDP' || u.includes('TULONG DUNONG')) return 'TDP';
    if (u === 'STUFAP' || u.includes('STUFAP')) return 'STUFAP';
    return s;
}

function formatCleanBatchNumber(rawBatch) {
    let clean = String(rawBatch || '').replace(/^batch\s*/i, '').trim();
    if (!clean) return '1.2';
    if (clean === '1') return '1.1';
    return clean;
}

function formatBatchDisplay(rawBatch) {
    return `Batch ${formatCleanBatchNumber(rawBatch)}`;
}

function normalizeYearDigit(rawYear) {
    const m = String(rawYear || '').match(/[1-5]/);
    return m ? m[0] : '';
}

function normalizeSexCode(rawSex) {
    const s = String(rawSex || '').trim().toUpperCase();
    if (s.startsWith('F')) return 'F';
    if (s.startsWith('M')) return 'M';
    return '';
}

function isScholarshipProgramMatch(recordProgram, filterProgram) {
    if (!filterProgram || filterProgram === 'All' || filterProgram === 'All Programs') return true;
    const normRec = normalizeScholarshipName(recordProgram || 'CHED TES');
    const normFilter = normalizeScholarshipName(filterProgram);
    if (!normRec) return false;
    return normRec === normFilter;
}

function isBatchFilterMatch(recordBatch, filterBatchVal) {
    if (!filterBatchVal || filterBatchVal === 'All' || filterBatchVal === 'All Batches') return true;
    const recClean = formatCleanBatchNumber(recordBatch || '').toLowerCase();
    const filtClean = formatCleanBatchNumber(filterBatchVal).toLowerCase();
    return recClean === filtClean;
}

function isYearLevelMatch(recordYear, filterYear) {
    if (!filterYear || filterYear === 'All') return true;
    return normalizeYearDigit(recordYear) === normalizeYearDigit(filterYear);
}

function isSexMatch(recordSex, filterSex) {
    if (!filterSex || filterSex === 'All') return true;
    return normalizeSexCode(recordSex) === normalizeSexCode(filterSex);
}

function buildNameKey(lastName, firstName, middleName = '') {
    const clean = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const l = clean(lastName);
    const f = clean(firstName);
    const m = clean(middleName);
    return `${l}|${f}|${m}`;
}

function buildShortNameKey(lastName, firstName) {
    const l = String(lastName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const fFirst = String(firstName || '').trim().toLowerCase().split(/\s+/)[0]?.replace(/[^a-z0-9]/g, '') || '';
    return l && fFirst ? `${l}|${fFirst}` : '';
}

function isMultiTokenSearchMatch(row, query) {
    const q = String(query || '').toLowerCase().trim();
    if (!q) return true;
    const tokens = q.split(/\s+/).filter(Boolean);
    const batchVal = row._cleanBatch || formatCleanBatchNumber(row.tes_batch || '');
    const haystack = [
        row.last_name,
        row.given_name,
        row.middle_initial,
        `${row.last_name || ''}, ${row.given_name || ''} ${row.middle_initial || ''}`,
        `${row.given_name || ''} ${row.middle_initial || ''} ${row.last_name || ''}`,
        row.student_number,
        row.tes_application_number,
        row.control_number,
        row.degree_program,
        row.year_level,
        `${normalizeYearDigit(row.year_level)}`,
        row.sex_at_birth,
        normalizeSexCode(row.sex_at_birth) === 'F' ? 'female' : (normalizeSexCode(row.sex_at_birth) === 'M' ? 'male' : ''),
        row._scholarshipProgram || 'CHED TES',
        batchVal,
        batchVal ? `batch ${batchVal}` : '',
        row.academic_year,
        row.semester,
        row.status,
        row.remarks
    ].filter(Boolean).join(' ').toLowerCase();
    return tokens.every(tok => haystack.includes(tok));
}

function sortViewRecords(records, sortBy = 'default') {
    const list = [...(records || [])];
    if (!sortBy || sortBy === 'default') return list;

    return list.sort((a, b) => {
        const lastA = String(a.last_name || '').toLowerCase();
        const lastB = String(b.last_name || '').toLowerCase();
        const firstA = String(a.given_name || '').toLowerCase();
        const firstB = String(b.given_name || '').toLowerCase();

        if (sortBy === 'name-asc') {
            if (lastA !== lastB) return lastA.localeCompare(lastB);
            return firstA.localeCompare(firstB);
        }
        if (sortBy === 'name-desc') {
            if (lastA !== lastB) return lastB.localeCompare(lastA);
            return firstB.localeCompare(firstA);
        }
        if (sortBy === 'batch-asc') {
            const bA = a._cleanBatch || formatCleanBatchNumber(a.tes_batch || '1.2');
            const bB = b._cleanBatch || formatCleanBatchNumber(b.tes_batch || '1.2');
            if (bA !== bB) return bA.localeCompare(bB, undefined, { numeric: true, sensitivity: 'base' });
            if (lastA !== lastB) return lastA.localeCompare(lastB);
            return firstA.localeCompare(firstB);
        }
        if (sortBy === 'program-asc') {
            const pA = String(a.degree_program || '').toLowerCase();
            const pB = String(b.degree_program || '').toLowerCase();
            if (pA !== pB) return pA.localeCompare(pB);
            if (lastA !== lastB) return lastA.localeCompare(lastB);
            return firstA.localeCompare(firstB);
        }
        if (sortBy === 'year-asc') {
            const yA = parseInt(normalizeYearDigit(a.year_level) || '99', 10);
            const yB = parseInt(normalizeYearDigit(b.year_level) || '99', 10);
            if (yA !== yB) return yA - yB;
            if (lastA !== lastB) return lastA.localeCompare(lastB);
            return firstA.localeCompare(firstB);
        }
        if (sortBy === 'term-desc') {
            const ayA = String(a.academic_year || '');
            const ayB = String(b.academic_year || '');
            if (ayA !== ayB) return ayB.localeCompare(ayA, undefined, { numeric: true });
            const semRank = (s) => {
                const low = String(s || '').toLowerCase();
                if (low.includes('summer') || low.includes('midyear')) return 3;
                if (low.includes('2nd')) return 2;
                if (low.includes('1st')) return 1;
                return 0;
            };
            const rDiff = semRank(b.semester) - semRank(a.semester);
            if (rDiff !== 0) return rDiff;
            if (lastA !== lastB) return lastA.localeCompare(lastB);
            return firstA.localeCompare(firstB);
        }
        return 0;
    });
}

// Known Program Acronym and Equivalent Mappings for robust filtering
const PROGRAM_MAPPINGS = {
    'bsit': ['bachelor of science in information technology', 'bs in information technology', 'information technology', 'bsit', 'bs-it', 'bs it'],
    'bscs': ['bachelor of science in computer science', 'bs in computer science', 'computer science', 'bscs', 'bs-cs', 'bs cs'],
    'bsee': ['bachelor of science in electrical engineering', 'bs in electrical engineering', 'electrical engineering', 'bsee', 'bs-ee', 'bs ee'],
    'bsce': ['bachelor of science in civil engineering', 'bs in civil engineering', 'civil engineering', 'bsce', 'bs-ce', 'bs ce'],
    'bsme': ['bachelor of science in mechanical engineering', 'bs in mechanical engineering', 'mechanical engineering', 'bsme', 'bs-me', 'bs me'],
    'bsece': ['bachelor of science in electronics engineering', 'bs in electronics engineering', 'electronics engineering', 'bsece', 'bs-ece', 'bs ece'],
    'bsba': ['bachelor of science in business administration', 'bs in business administration', 'business administration', 'bsba', 'bs-ba', 'bs ba'],
    'bsed': ['bachelor of secondary education', 'bs in secondary education', 'secondary education', 'bsed', 'bs-ed', 'bs ed'],
    'beed': ['bachelor of elementary education', 'bs in elementary education', 'elementary education', 'beed', 'bs-ed', 'be-ed', 'be ed'],
    'bstm': ['bachelor of science in tourism management', 'tourism management', 'bstm', 'bs-tm', 'bs tm'],
    'bshm': ['bachelor of science in hospitality management', 'hospitality management', 'bshm', 'bs-hm', 'bs hm'],
    'bsa': ['bachelor of science in agriculture', 'agriculture', 'bsa', 'bs-a', 'bs a'],
    'bscrim': ['bachelor of science in criminology', 'criminology', 'bs crim', 'bscrim', 'bs-crim'],
    'btled': ['bachelor of technology and livelihood education', 'btled', 'bt-led', 'bt led']
};

/**
 * Checks if a student's degree program matches the selected program filter.
 */
function isProgramMatch(recordProgram, selectedFilter) {
    if (!selectedFilter || selectedFilter === 'All') return true;
    if (!recordProgram) return false;

    const rTrim = String(recordProgram).trim();
    const fTrim = String(selectedFilter).trim();
    if (!rTrim) return false;

    const rNorm = rTrim.toLowerCase().replace(/[^a-z0-9]/g, '');
    const fNorm = fTrim.toLowerCase().replace(/[^a-z0-9]/g, '');

    // 1. Direct normalized match (e.g. "BS-IT" vs "bsit")
    if (rNorm === fNorm) return true;

    // 2. Direct substring match (e.g. "BSIT" inside "Bachelor of Science in Information Technology (BSIT)")
    const rLower = rTrim.toLowerCase();
    const fLower = fTrim.toLowerCase();
    if (rLower.includes(fLower) || fLower.includes(rLower)) return true;

    // 3. Synonym / mapping lookup
    for (const [key, aliases] of Object.entries(PROGRAM_MAPPINGS)) {
        const keyNorm = key.replace(/[^a-z0-9]/g, '');
        const filterMatchesFamily = (fNorm === keyNorm) || aliases.some(a => {
            const aNorm = a.toLowerCase().replace(/[^a-z0-9]/g, '');
            return fNorm === aNorm || fLower.includes(a) || a.includes(fLower);
        });
        const recordMatchesFamily = (rNorm === keyNorm) || aliases.some(a => {
            const aNorm = a.toLowerCase().replace(/[^a-z0-9]/g, '');
            return rNorm === aNorm || rLower.includes(a) || a.includes(rLower);
        });

        if (filterMatchesFamily && recordMatchesFamily) {
            return true;
        }
    }

    return false;
}

// ── 1. Initialization ───────────────────────────────────────────────
async function initViewAnnex() {
    setupEventListeners();
    await Promise.all([
        populateDistinctAcademicYears(),
        populateDistinctPrograms()
    ]);
    await fetchRecordsFromSupabase();
}

// ── 2. Populate Distinct School Years & Programs from Database ──────
async function populateDistinctAcademicYears() {
    const selAY = document.getElementById('view-filter-ay');
    if (!selAY) return;

    const defaultTerm = AcademicYearService.getDefaultTerm() || { academicYear: '2026-2027', semester: '1st Semester' };
    const baseYears = new Set(['2026-2027', '2025-2026', '2024-2025', '2023-2024', '2022-2023', '2021-2022']);
    if (defaultTerm.academicYear) {
        baseYears.add(defaultTerm.academicYear.trim());
    }

    try {
        if (AcademicYearService && typeof AcademicYearService.getAcademicYears === 'function') {
            const svcYears = await AcademicYearService.getAcademicYears();
            (svcYears || []).forEach(y => { if (y && y !== 'All') baseYears.add(String(y).trim()); });
        }
        if (supabase) {
            const [resF2, resF3] = await Promise.all([
                supabase.from('annex_form_2').select('academic_year'),
                supabase.from('annex_form_3').select('academic_year')
            ]);

            (resF2.data || []).forEach(r => { if (r.academic_year) baseYears.add(r.academic_year.trim()); });
            (resF3.data || []).forEach(r => { if (r.academic_year) baseYears.add(r.academic_year.trim()); });
        }
    } catch (e) {
        console.warn('Could not query distinct academic years from Supabase:', e);
    }

    const sortedYears = Array.from(baseYears).sort().reverse();
    const currentVal = selAY.value || defaultTerm.academicYear || '2026-2027';

    selAY.innerHTML = sortedYears.map(y => `<option value="${y}">${y}</option>`).join('') +
        `<option value="All">All School Years</option>`;

    if (defaultTerm.academicYear && sortedYears.includes(defaultTerm.academicYear)) {
        selAY.value = defaultTerm.academicYear;
    } else if (sortedYears.includes(currentVal)) {
        selAY.value = currentVal;
    } else if (sortedYears.length > 0) {
        selAY.value = sortedYears[0];
    }

    const selSem = document.getElementById('view-filter-sem');
    if (selSem) {
        const baseSems = new Set(['1st Semester', '2nd Semester', 'Summer / Midyear']);
        try {
            if (AcademicYearService && typeof AcademicYearService.getSemesters === 'function') {
                const svcSems = await AcademicYearService.getSemesters();
                (svcSems || []).forEach(s => { if (s && s !== 'All') baseSems.add(String(s).trim()); });
            }
        } catch (_) { }
        const currentSemVal = selSem.value || defaultTerm.semester || '1st Semester';
        selSem.innerHTML = Array.from(baseSems).map(s => `<option value="${s}">${s}</option>`).join('') +
            `<option value="All">All Semesters</option>`;
        if (defaultTerm.semester && baseSems.has(defaultTerm.semester)) {
            selSem.value = defaultTerm.semester;
        } else if (baseSems.has(currentSemVal) || currentSemVal === 'All') {
            selSem.value = currentSemVal;
        }
    }
}

async function populateDistinctPrograms() {
    const selProg = document.getElementById('view-filter-program');
    if (!selProg) return;

    const currentVal = selProg.value || 'All';
    const basePrograms = new Set(['BSIT', 'BSCS', 'BSHM', 'BSTM', 'BSED', 'BEED']);

    [...rawForm2Records, ...rawForm3Records].forEach(r => {
        if (r.degree_program && r.degree_program.trim()) {
            basePrograms.add(r.degree_program.trim());
        }
    });

    try {
        if (supabase) {
            const [resF2, resF3] = await Promise.all([
                supabase.from('annex_form_2').select('degree_program'),
                supabase.from('annex_form_3').select('degree_program')
            ]);
            (resF2.data || []).forEach(r => {
                if (r.degree_program && r.degree_program.trim()) basePrograms.add(r.degree_program.trim());
            });
            (resF3.data || []).forEach(r => {
                if (r.degree_program && r.degree_program.trim()) basePrograms.add(r.degree_program.trim());
            });
        }
    } catch (e) {
        console.warn('Could not query distinct degree programs from Supabase:', e);
    }

    const sortedPrograms = Array.from(basePrograms).filter(Boolean).sort((a, b) => a.localeCompare(b));

    selProg.innerHTML = `<option value="All">All Programs</option>` +
        sortedPrograms.map(p => `<option value="${p}">${p}</option>`).join('');

    if (sortedPrograms.includes(currentVal) || currentVal === 'All') {
        selProg.value = currentVal;
    } else {
        selProg.value = 'All';
    }
}

function updateProgramDropdownFromLoadedRecords() {
    const selProg = document.getElementById('view-filter-program');
    if (!selProg) return;

    const currentVal = selProg.value || 'All';
    const existingOptions = new Set();
    Array.from(selProg.options).forEach(opt => existingOptions.add(opt.value));

    let hasNew = false;
    [...rawForm2Records, ...rawForm3Records].forEach(r => {
        const prog = (r.degree_program || '').trim();
        if (prog && !existingOptions.has(prog)) {
            existingOptions.add(prog);
            hasNew = true;
        }
    });

    if (hasNew) {
        const sorted = Array.from(existingOptions).filter(v => v !== 'All').sort((a, b) => a.localeCompare(b));
        selProg.innerHTML = `<option value="All">All Programs</option>` +
            sorted.map(p => `<option value="${p}">${p}</option>`).join('');
        selProg.value = currentVal;
    }
}

function updateScholarshipAndBatchDropdowns() {
    const selSch = document.getElementById('view-filter-scholarship');
    const selBatch = document.getElementById('view-filter-batch');
    const allLoaded = [...rawForm2Records, ...rawForm3Records];

    if (selSch) {
        const currentVal = selSch.value || 'All';
        const schCounts = new Map([
            ['CHED TES', { label: 'CHED TES', count: 0 }],
            ['TDP', { label: 'TDP', count: 0 }],
            ['STUFAP', { label: 'STUFAP', count: 0 }]
        ]);

        allLoaded.forEach(r => {
            const rawProg = String(r._scholarshipProgram || 'CHED TES').trim();
            const norm = normalizeScholarshipName(rawProg) || 'CHED TES';
            if (!schCounts.has(norm)) {
                schCounts.set(norm, { label: norm === 'CHED TES' ? 'CHED TES' : rawProg, count: 0 });
            }
            schCounts.get(norm).count++;
        });

        selSch.innerHTML = `<option value="All">All Scholarship Programs${allLoaded.length > 0 ? ` (${allLoaded.length})` : ''}</option>`;
        let matched = currentVal === 'All';
        Array.from(schCounts.values()).forEach(({ label, count }) => {
            const opt = document.createElement('option');
            opt.value = label;
            opt.textContent = count > 0 ? `${label} (${count})` : label;
            if (currentVal !== 'All' && isScholarshipProgramMatch(label, currentVal)) {
                opt.selected = true;
                matched = true;
            }
            selSch.appendChild(opt);
        });
        if (!matched) selSch.value = 'All';
    }

    if (selBatch) {
        const currentVal = selBatch.value || 'All';
        const activeSch = selSch ? selSch.value : 'All';
        const scopedRows = allLoaded.filter(r => isScholarshipProgramMatch(r._scholarshipProgram || 'CHED TES', activeSch));

        const batchCounts = new Map();
        ['1.1', '1.2', '1.3', '1.4', '1.5', '2.1', '2.2', '2.3', '3.1', '3.2'].forEach(b => batchCounts.set(b, 0));

        scopedRows.forEach(r => {
            const clean = r._cleanBatch || formatCleanBatchNumber(r.tes_batch || '1.2');
            batchCounts.set(clean, (batchCounts.get(clean) || 0) + 1);
        });

        const sortedBatches = Array.from(batchCounts.keys()).sort((a, b) =>
            a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
        );

        selBatch.innerHTML = `<option value="All">All Batches${scopedRows.length > 0 ? ` (${scopedRows.length})` : ''}</option>`;
        let matched = currentVal === 'All';
        sortedBatches.forEach(b => {
            const count = batchCounts.get(b) || 0;
            const opt = document.createElement('option');
            opt.value = b;
            opt.textContent = count > 0 ? `Batch ${b} (${count})` : `Batch ${b}`;
            if (currentVal !== 'All' && isBatchFilterMatch(b, currentVal)) {
                opt.selected = true;
                matched = true;
            }
            selBatch.appendChild(opt);
        });
        if (!matched) selBatch.value = 'All';
    }
}

async function enrichRecordsWithMetadata(f2Rows, f3Rows) {
    const metaById = new Map();
    const metaByName = new Map();
    const metaByShort = new Map();
    const metaByStudentNo = new Map();

    const recordMeta = (keys, meta) => {
        if (keys.id) metaById.set(String(keys.id), meta);
        if (keys.studentNo) metaByStudentNo.set(String(keys.studentNo).trim(), meta);
        if (keys.fullKey && keys.fullKey !== '||') metaByName.set(keys.fullKey, meta);
        if (keys.shortKey) metaByShort.set(keys.shortKey, meta);
    };

    try {
        if (supabase) {
            const [metaRes, masterRes, sgRes] = await Promise.all([
                supabase.from('notifications')
                    .select('message')
                    .eq('studentId', MASTERLIST_META_REGISTRY_STUDENT_ID)
                    .eq('title', 'masterlist_meta_map')
                    .order('timestamp', { ascending: false })
                    .limit(1)
                    .then(r => r).catch(() => ({ data: [] })),
                supabase.from('new_grantees_masterlist').select('*').then(r => r).catch(() => ({ data: [] })),
                supabase.from('student_grantees').select('student_no, studentId, full_name, fullName, scholarship_name, documents').then(r => r).catch(() => ({ data: [] }))
            ]);

            // 1. Seed from student_grantees (lowest priority)
            (sgRes?.data || []).forEach(sg => {
                const sch = sg.scholarship_name || sg.documents?.scholarshipName || '';
                const batch = sg.documents?.batch || '';
                const sNo = String(sg.student_no || sg.studentId || '').trim();
                const fullName = String(sg.full_name || sg.fullName || '').trim();
                let ln = '', fn = '';
                if (fullName.includes(',')) {
                    const parts = fullName.split(',');
                    ln = parts[0].trim();
                    fn = (parts[1] || '').trim().split(/\s+/)[0] || '';
                }
                if (sch || batch) {
                    recordMeta(
                        { studentNo: sNo, shortKey: buildShortNameKey(ln, fn) },
                        { scholarshipProgram: sch || 'CHED TES', batch: batch ? formatCleanBatchNumber(batch) : '' }
                    );
                }
            });

            // 2. Seed from new_grantees_masterlist
            (masterRes?.data || []).forEach(m => {
                const sch = m.scholarship_name || m.scholarship_type || '';
                const batch = m.batch ? formatCleanBatchNumber(m.batch) : '';
                if (sch || batch) {
                    recordMeta(
                        {
                            id: m.id,
                            studentNo: m.student_id || '',
                            fullKey: buildNameKey(m.last_name, m.first_name, m.middle_name),
                            shortKey: buildShortNameKey(m.last_name, m.first_name)
                        },
                        { scholarshipProgram: sch || 'CHED TES', batch }
                    );
                }
            });

            // 3. Seed from shared Supabase masterlist metadata registry (highest priority for custom programs/batches)
            if (Array.isArray(metaRes?.data) && metaRes.data.length > 0) {
                try {
                    const parsed = JSON.parse(metaRes.data[0].message || '{}');
                    const mapObj = parsed.records || parsed || {};
                    Object.entries(mapObj).forEach(([k, val]) => {
                        if (!val || typeof val !== 'object') return;
                        const entry = {
                            scholarshipProgram: val.scholarshipProgram || 'CHED TES',
                            batch: val.batch ? formatCleanBatchNumber(val.batch) : ''
                        };
                        if (k.startsWith('name:')) {
                            metaByName.set(k.slice(5), entry);
                            const parts = k.slice(5).split('|');
                            if (parts[0] && parts[1]) metaByShort.set(`${parts[0]}|${parts[1]}`, entry);
                        } else {
                            metaById.set(k, entry);
                        }
                    });
                } catch (_) { }
            }
        }
    } catch (e) {
        console.warn('Could not load metadata enrichment for Registrar View:', e);
    }

    const enrich = (row) => {
        const sNo = String(row.student_number || '').trim();
        const fullKey = buildNameKey(row.last_name, row.given_name, row.middle_initial);
        const shortKey = buildShortNameKey(row.last_name, row.given_name);
        const meta = (row.id && metaById.get(String(row.id))) ||
            (sNo && metaByStudentNo.get(sNo)) ||
            (fullKey && metaByName.get(fullKey)) ||
            (shortKey && metaByShort.get(shortKey)) ||
            null;

        const cleanBatch = row.tes_batch
            ? formatCleanBatchNumber(row.tes_batch)
            : (meta?.batch || '1.2');
        const scholarshipProgram = (row.scholarship_name || row.scholarship_type || meta?.scholarshipProgram || 'CHED TES').trim();

        return {
            ...row,
            _cleanBatch: cleanBatch,
            _scholarshipProgram: scholarshipProgram
        };
    };

    return {
        f2: (f2Rows || []).map(enrich),
        f3: (f3Rows || []).map(enrich)
    };
}

// ── 3. Fetch Records from Supabase ──────────────────────────────────
async function fetchRecordsFromSupabase() {
    const tbodyF2 = document.getElementById('view-tbody-f2');
    const tbodyF3 = document.getElementById('view-tbody-f3');
    const iconRefresh = document.getElementById('icon-view-refresh');

    if (iconRefresh) iconRefresh.classList.add('sync-spin');

    const selAY = document.getElementById('view-filter-ay');
    const selSem = document.getElementById('view-filter-sem');

    const defaultTerm = AcademicYearService.getDefaultTerm() || { academicYear: '2026-2027', semester: '1st Semester' };
    const filterAY = selAY && selAY.value ? selAY.value : (defaultTerm.academicYear || '2026-2027');
    const filterSem = selSem && selSem.value ? selSem.value : (defaultTerm.semester || '1st Semester');

    updateFilterBadge(filterAY, filterSem);

    try {
        if (!supabase) {
            throw new Error('Supabase client is not available.');
        }

        // Build query for Form 2
        let qF2 = supabase.from('annex_form_2').select('*').order('control_number', { ascending: true });
        if (filterAY !== 'All') qF2 = qF2.eq('academic_year', filterAY);
        if (filterSem !== 'All') qF2 = qF2.eq('semester', filterSem);

        // Build query for Form 3
        let qF3 = supabase.from('annex_form_3').select('*').order('control_number', { ascending: true });
        if (filterAY !== 'All') qF3 = qF3.eq('academic_year', filterAY);
        if (filterSem !== 'All') qF3 = qF3.eq('semester', filterSem);

        // Also query total count across all terms for the View All button badge
        const qTotalF2 = supabase.from('annex_form_2').select('id', { count: 'exact', head: true }).then(r => r).catch(() => ({ count: 0 }));
        const qTotalF3 = supabase.from('annex_form_3').select('id', { count: 'exact', head: true }).then(r => r).catch(() => ({ count: 0 }));

        const [resF2, resF3, totF2, totF3] = await Promise.all([qF2, qF3, qTotalF2, qTotalF3]);

        if (resF2.error) console.error('Error fetching annex_form_2:', resF2.error);
        if (resF3.error) console.error('Error fetching annex_form_3:', resF3.error);

        const enriched = await enrichRecordsWithMetadata(resF2.data || [], resF3.data || []);
        rawForm2Records = enriched.f2;
        rawForm3Records = enriched.f3;

        const computedTotal = (totF2?.count || 0) + (totF3?.count || 0);
        totalArchivedRecordsCount = computedTotal > 0 ? computedTotal : (rawForm2Records.length + rawForm3Records.length);

        updateProgramDropdownFromLoadedRecords();
        updateScholarshipAndBatchDropdowns();

        applyFiltersAndRender();

    } catch (err) {
        console.error('Error in fetchRecordsFromSupabase:', err);
        if (tbodyF2) {
            tbodyF2.innerHTML = `<tr><td colspan="16" style="text-align: center; padding: 36px; color: var(--error);">
                <i class="icon-alert-triangle" style="font-size: 24px; margin-bottom: 6px;"></i>
                <div>Failed to load records from Supabase: ${err.message}</div>
            </td></tr>`;
        }
        if (tbodyF3) {
            tbodyF3.innerHTML = `<tr><td colspan="12" style="text-align: center; padding: 36px; color: var(--error);">
                <i class="icon-alert-triangle" style="font-size: 24px; margin-bottom: 6px;"></i>
                <div>Failed to load records from Supabase: ${err.message}</div>
            </td></tr>`;
        }
    } finally {
        if (iconRefresh) iconRefresh.classList.remove('sync-spin');
    }
}

// ── 4. Apply Filters and Render ─────────────────────────────────────
function applyFiltersAndRender() {
    const searchInput = document.getElementById('view-search-input');
    const selSch = document.getElementById('view-filter-scholarship');
    const selBatch = document.getElementById('view-filter-batch');
    const selStatus = document.getElementById('view-filter-status');
    const selProgram = document.getElementById('view-filter-program');
    const selYear = document.getElementById('view-filter-year');
    const selSex = document.getElementById('view-filter-sex');
    const selSort = document.getElementById('view-sort-select');
    const selAY = document.getElementById('view-filter-ay');
    const selSem = document.getElementById('view-filter-sem');

    const query = (searchInput ? searchInput.value : '').trim();
    const scholarshipFilter = selSch ? selSch.value : 'All';
    const batchFilter = selBatch ? selBatch.value : 'All';
    const statusFilter = selStatus ? selStatus.value : 'All';
    const programFilter = selProgram ? selProgram.value : 'All';
    const yearFilter = selYear ? selYear.value : 'All';
    const sexFilter = selSex ? selSex.value : 'All';
    const sortBy = selSort ? selSort.value : 'default';
    const currentAY = selAY ? selAY.value : 'All';
    const currentSem = selSem ? selSem.value : 'All';

    const isSemMatch = (rowSem, targetSem) => {
        if (!targetSem || targetSem === 'All') return true;
        const s = String(rowSem || '').toLowerCase().trim();
        const t = String(targetSem || '').toLowerCase().trim();
        if (t.includes('1st')) return s.includes('1st') && !s.includes('2nd') && !s.includes('summer');
        if (t.includes('2nd')) return s.includes('2nd') && !s.includes('1st') && !s.includes('summer');
        if (t.includes('summer')) return s.includes('summer') && !s.includes('1st') && !s.includes('2nd');
        return s === t;
    };
    const isAyMatch = (rowAy, targetAy) => {
        if (!targetAy || targetAy === 'All') return true;
        const a = String(rowAy || '').toLowerCase().trim();
        const t = String(targetAy || '').toLowerCase().trim();
        const yearMatchT = t.match(/\d{4}-\d{4}/);
        const filterYear = yearMatchT ? yearMatchT[0] : t;
        return a.includes(filterYear);
    };

    // 1. Filter & Sort Form 2 Records
    const filteredF2 = sortViewRecords(
        rawForm2Records.filter(row => {
            if (!isAyMatch(row.academic_year, currentAY) || !isSemMatch(row.semester, currentSem)) return false;
            if (!isScholarshipProgramMatch(row._scholarshipProgram || 'CHED TES', scholarshipFilter)) return false;
            if (!isBatchFilterMatch(row._cleanBatch || row.tes_batch, batchFilter)) return false;
            if (!isProgramMatch(row.degree_program, programFilter)) return false;
            if (!isYearLevelMatch(row.year_level, yearFilter)) return false;
            if (!isSexMatch(row.sex_at_birth, sexFilter)) return false;
            return isMultiTokenSearchMatch(row, query);
        }),
        sortBy
    );

    // 2. Filter & Sort Form 3 Records
    const filteredF3 = sortViewRecords(
        rawForm3Records.filter(row => {
            if (!isAyMatch(row.academic_year, currentAY) || !isSemMatch(row.semester, currentSem)) return false;
            if (!isScholarshipProgramMatch(row._scholarshipProgram || 'CHED TES', scholarshipFilter)) return false;
            if (!isBatchFilterMatch(row._cleanBatch || row.tes_batch, batchFilter)) return false;
            const matchStatus = statusFilter === 'All' || String(row.status || '').toLowerCase() === statusFilter.toLowerCase();
            if (!matchStatus) return false;
            if (!isProgramMatch(row.degree_program, programFilter)) return false;
            if (!isYearLevelMatch(row.year_level, yearFilter)) return false;
            if (!isSexMatch(row.sex_at_birth, sexFilter)) return false;
            return isMultiTokenSearchMatch(row, query);
        }),
        sortBy
    );

    currentFilteredF2 = filteredF2;
    currentFilteredF3 = filteredF3;

    // Update KPIs, filter badges & control states
    updateKPIMetrics(filteredF2, filteredF3);
    updateFilterBadge(currentAY, currentSem);
    updateViewFilterControlsUI(filteredF2.length + filteredF3.length, rawForm2Records.length + rawForm3Records.length);

    // Render Tables
    renderForm2Table(filteredF2);
    renderForm3Table(filteredF3);
}

function updateViewFilterControlsUI(visibleCount = 0, loadedTotalCount = 0) {
    const selAY = document.getElementById('view-filter-ay');
    const selSem = document.getElementById('view-filter-sem');
    const selSch = document.getElementById('view-filter-scholarship');
    const selBatch = document.getElementById('view-filter-batch');
    const selProg = document.getElementById('view-filter-program');
    const selYear = document.getElementById('view-filter-year');
    const selSex = document.getElementById('view-filter-sex');
    const selStatus = document.getElementById('view-filter-status');
    const selSort = document.getElementById('view-sort-select');
    const searchInput = document.getElementById('view-search-input');

    const btnViewAll = document.getElementById('btn-view-all-records');
    const countViewAll = document.getElementById('view-all-records-count');
    const btnClearSearch = document.getElementById('btn-view-clear-search');
    const btnReset = document.getElementById('btn-view-reset-filters');
    const countPill = document.getElementById('view-filter-count-pill');

    const ayVal = selAY ? selAY.value : 'All';
    const semVal = selSem ? selSem.value : 'All';
    const schVal = selSch ? selSch.value : 'All';
    const batchVal = selBatch ? selBatch.value : 'All';
    const progVal = selProg ? selProg.value : 'All';
    const yearVal = selYear ? selYear.value : 'All';
    const sexVal = selSex ? selSex.value : 'All';
    const statusVal = selStatus ? selStatus.value : 'All';
    const sortVal = selSort ? selSort.value : 'default';
    const queryVal = searchInput ? searchInput.value.trim() : '';

    if (countViewAll) {
        countViewAll.textContent = totalArchivedRecordsCount;
    }

    const isViewingAll =
        ayVal === 'All' &&
        semVal === 'All' &&
        schVal === 'All' &&
        batchVal === 'All' &&
        progVal === 'All' &&
        yearVal === 'All' &&
        sexVal === 'All' &&
        statusVal === 'All' &&
        !queryVal;

    if (btnViewAll) {
        if (isViewingAll) {
            btnViewAll.style.background = 'linear-gradient(135deg, #0F3260, #1E88E5)';
            btnViewAll.style.color = '#ffffff';
            btnViewAll.style.borderColor = 'transparent';
            btnViewAll.style.boxShadow = '0 2px 8px rgba(15,50,96,0.25)';
            if (countViewAll) {
                countViewAll.style.background = 'rgba(255,255,255,0.22)';
                countViewAll.style.color = '#ffffff';
            }
        } else {
            btnViewAll.style.background = 'rgba(15,50,96,0.08)';
            btnViewAll.style.color = 'var(--primary-color)';
            btnViewAll.style.borderColor = 'rgba(15,50,96,0.18)';
            btnViewAll.style.boxShadow = 'none';
            if (countViewAll) {
                countViewAll.style.background = 'rgba(15,50,96,0.12)';
                countViewAll.style.color = 'var(--primary-color)';
            }
        }
    }

    if (btnClearSearch) {
        btnClearSearch.style.display = queryVal ? 'inline-flex' : 'none';
    }

    const hasSubFilters =
        schVal !== 'All' ||
        batchVal !== 'All' ||
        progVal !== 'All' ||
        yearVal !== 'All' ||
        sexVal !== 'All' ||
        statusVal !== 'All' ||
        sortVal !== 'default' ||
        Boolean(queryVal);

    if (btnReset) {
        btnReset.style.display = hasSubFilters ? 'inline-flex' : 'none';
    }

    if (countPill) {
        if (loadedTotalCount === 0) {
            countPill.textContent = totalArchivedRecordsCount > 0 ? `0 shown (${totalArchivedRecordsCount} total)` : '0 records';
        } else if (visibleCount !== loadedTotalCount) {
            countPill.textContent = `Showing ${visibleCount} of ${loadedTotalCount} records`;
        } else {
            countPill.textContent = `${visibleCount} record${visibleCount === 1 ? '' : 's'}`;
        }
    }
}

// ── 5. KPI Metrics Updater ──────────────────────────────────────────
function updateKPIMetrics(f2List, f3List) {
    const f2Count = f2List.length;
    const f3Count = f3List.length;
    const totalCount = f2Count + f3Count;
    const f2TotalAmount = f2Count * 10000;

    const elF2Count = document.getElementById('view-kpi-f2-count');
    const elF2Amt = document.getElementById('view-kpi-f2-amount');
    const elF3Count = document.getElementById('view-kpi-f3-count');
    const elTotal = document.getElementById('view-kpi-total-count');

    const badgeF2 = document.getElementById('view-badge-f2-count');
    const badgeF3 = document.getElementById('view-badge-f3-count');

    if (elF2Count) elF2Count.textContent = f2Count.toLocaleString();
    if (elF2Amt) elF2Amt.textContent = `\u20B1${f2TotalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    if (elF3Count) elF3Count.textContent = f3Count.toLocaleString();
    if (elTotal) elTotal.textContent = totalCount.toLocaleString();

    if (badgeF2) badgeF2.textContent = f2Count;
    if (badgeF3) badgeF3.textContent = f3Count;
}

function updateFilterBadge(ay, sem) {
    const badge = document.getElementById('view-active-filter-badge');
    const subtext = document.getElementById('view-kpi-term-subtext');

    const selSch = document.getElementById('view-filter-scholarship');
    const selBatch = document.getElementById('view-filter-batch');
    const selProg = document.getElementById('view-filter-program');
    const selYear = document.getElementById('view-filter-year');
    const selSex = document.getElementById('view-filter-sex');

    const schVal = selSch ? selSch.value : 'All';
    const batchVal = selBatch ? selBatch.value : 'All';
    const progVal = selProg ? selProg.value : 'All';
    const yearVal = selYear ? selYear.value : 'All';
    const sexVal = selSex ? selSex.value : 'All';

    let text = (ay === 'All' && sem === 'All')
        ? 'All Terms & Semesters'
        : (ay === 'All' ? `${sem} (All Years)` : (sem === 'All' ? `A.Y. ${ay} (All Semesters)` : `A.Y. ${ay} • ${sem}`));

    if (schVal && schVal !== 'All') text += ` • ${schVal}`;
    if (batchVal && batchVal !== 'All') text += ` • ${formatBatchDisplay(batchVal)}`;
    if (progVal && progVal !== 'All') text += ` • ${progVal}`;
    if (yearVal && yearVal !== 'All') text += ` • Year ${yearVal}`;
    if (sexVal && sexVal !== 'All') text += ` • ${sexVal === 'F' ? 'Female' : 'Male'}`;

    if (badge) {
        badge.innerHTML = `<i class="icon-calendar" style="font-size: 12px;"></i> ${text}`;
    }
    if (subtext) {
        subtext.textContent = text;
    }
}

// ── 6. Render Form 2 Table ──────────────────────────────────────────
function renderForm2Table(rows) {
    const tbody = document.getElementById('view-tbody-f2');
    if (!tbody) return;

    if (rows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="16" style="text-align: center; padding: 48px 20px; color: var(--text-secondary);">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                        <i class="icon-folder" style="font-size: 32px; color: var(--border-color);"></i>
                        <span style="font-weight: 700; font-size: 14px; color: var(--text-primary);">No Form 2 Enrolled Grantees Found</span>
                        <span style="font-size: 12px; color: var(--text-secondary); max-width: 400px;">
                            No archived Form 2 billing records match the selected school year, semester, or search filter.
                        </span>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = rows.map((row, idx) => {
        const ctrl = row.control_number || String(idx + 1).padStart(5, '0');
        const studentNo = row.student_number || 'N/A';
        const saNo = (row.tes_application_number && !/^\d{9,12}$/.test(String(row.tes_application_number).trim())) ? row.tes_application_number : 'N/A';
        const lastName = row.last_name || '';
        const givenName = row.given_name || '';
        const mi = row.middle_initial || '';
        const sex = (row.sex_at_birth || 'M').toUpperCase().startsWith('F') ? 'F' : 'M';
        const bdate = row.birthdate || 'N/A';
        const degree = row.degree_program || 'BSIT';
        const yr = row.year_level || '1';
        const email = row.email_address || 'N/A';
        const phone = row.phone_number || 'N/A';
        const batch = row.tes_batch || '1';

        const tesAmt = Number(row.tes_amount || 10000).toLocaleString('en-US', { minimumFractionDigits: 2 });
        const pwdAmt = Number(row.pwd_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
        const totalAmt = Number(row.total_amount || 10000).toLocaleString('en-US', { minimumFractionDigits: 2 });

        return `
            <tr>
                <td style="font-weight: 700; color: var(--primary-color);">${ctrl}</td>
                <td><span style="font-weight: 600;">${studentNo}</span></td>
                <td><span style="padding: 2px 8px; border-radius: 6px; background: rgba(15,50,96,0.06); font-family: monospace; font-size: 11px;">${saNo}</span></td>
                <td>${lastName}</td>
                <td>${givenName}</td>
                <td style="text-align: center;">${mi}</td>
                <td style="text-align: center;">${sex}</td>
                <td>${bdate}</td>
                <td>${degree}</td>
                <td style="text-align: center;">${yr}</td>
                <td><span style="font-size: 11px; color: var(--text-secondary);">${email}</span></td>
                <td><span style="font-size: 11px;">${phone}</span></td>
                <td style="text-align: center;"><span style="padding: 2px 8px; border-radius: 10px; background: rgba(0,0,0,0.05); font-weight: 600; font-size: 11px;">${batch}</span></td>
                <td style="font-weight: 600; color: #2E7D32; text-align: right;">\u20B1${tesAmt}</td>
                <td style="text-align: right; color: var(--text-secondary);">${pwdAmt === '0.00' ? '-' : `\u20B1${pwdAmt}`}</td>
                <td style="font-weight: 700; color: #2E7D32; text-align: right;">\u20B1${totalAmt}</td>
            </tr>
        `;
    }).join('');
}

// ── 7. Render Form 3 Table ──────────────────────────────────────────
function renderForm3Table(rows) {
    const tbody = document.getElementById('view-tbody-f3');
    if (!tbody) return;

    if (rows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="12" style="text-align: center; padding: 48px 20px; color: var(--text-secondary);">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                        <i class="icon-folder" style="font-size: 32px; color: var(--border-color);"></i>
                        <span style="font-weight: 700; font-size: 14px; color: var(--text-primary);">No Form 3 Inactive Records Found</span>
                        <span style="font-size: 12px; color: var(--text-secondary); max-width: 400px;">
                            No archived Form 3 special status records match the selected school year, semester, or search filter.
                        </span>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = rows.map((row, idx) => {
        const ctrl = row.control_number || String(idx + 1).padStart(5, '0');
        const studentNo = row.student_number || 'N/A';
        const saNo = (row.tes_application_number && !/^\d{9,12}$/.test(String(row.tes_application_number).trim())) ? row.tes_application_number : 'N/A';
        const lastName = row.last_name || '';
        const givenName = row.given_name || '';
        const mi = row.middle_initial || '';
        const sex = (row.sex_at_birth || 'M').toUpperCase().startsWith('F') ? 'F' : 'M';
        const cleanF3Val = (v) => {
            const s = String(v ?? '').trim();
            return (!s || s.toUpperCase() === 'N/A' || s === '--') ? '' : s;
        };
        const bdate = cleanF3Val(row.birthdate) || 'N/A';
        const degree = cleanF3Val(row.degree_program) || 'N/A';
        const yr = cleanF3Val(row.year_level) || 'N/A';
        const status = row.status || 'Not enrolled';
        const remarks = row.remarks || `Categorized: ${status}`;

        let badgeStyle = 'background: rgba(255,152,0,0.12); color: #E65100;';
        if (status === 'Dropped' || status === 'Waived') {
            badgeStyle = 'background: rgba(244,67,54,0.12); color: #D32F2F;';
        } else if (status === 'Graduated') {
            badgeStyle = 'background: rgba(76,175,80,0.12); color: #2E7D32;';
        } else if (status === 'On Leave of Absence (LOA)') {
            badgeStyle = 'background: rgba(142,36,170,0.12); color: #8E24AA;';
        } else if (status === 'Transferee') {
            badgeStyle = 'background: rgba(0,150,136,0.12); color: #00796B;';
        }

        return `
            <tr>
                <td style="font-weight: 700; color: #E65100;">${ctrl}</td>
                <td><span style="font-weight: 600;">${studentNo}</span></td>
                <td><span style="padding: 2px 8px; border-radius: 6px; background: rgba(255,143,0,0.08); font-family: monospace; font-size: 11px;">${saNo}</span></td>
                <td>${lastName}</td>
                <td>${givenName}</td>
                <td style="text-align: center;">${mi}</td>
                <td style="text-align: center;">${sex}</td>
                <td>${bdate}</td>
                <td>${degree}</td>
                <td style="text-align: center;">${yr}</td>
                <td>
                    <span style="padding: 4px 10px; border-radius: 12px; font-size: 11px; font-weight: 700; ${badgeStyle}">
                        ${status}
                    </span>
                </td>
                <td style="color: var(--text-secondary); font-size: 11px;">${remarks}</td>
            </tr>
        `;
    }).join('');
}

// ── 8. Excel Exports ────────────────────────────────────────────────
async function exportForm2Excel() {
    const btn = document.getElementById('btn-view-export-f2');
    try {
        const recordsToExport = (currentFilteredF2 !== undefined && currentFilteredF2 !== null) ? currentFilteredF2 : rawForm2Records;
        if (recordsToExport.length === 0) {
            alert('No Form 2 records available to export for the selected filters.');
            return;
        }

        if (btn) btn.innerHTML = '<i class="icon-loader" style="animation: spin 1s linear infinite;"></i> Generating...';

        const resp = await fetch('/assets/Annex 5-TES New Form 2.xlsx');
        if (!resp.ok) throw new Error('Could not load Annex 5 Form 2 template');
        const blob = await resp.blob();

        const selAY = document.getElementById('view-filter-ay');
        const selSem = document.getElementById('view-filter-sem');
        const selProg = document.getElementById('view-filter-program');
        const ayStr = selAY ? selAY.value.replace(/[^a-zA-Z0-9]/g, '_') : '2024_2025';
        const semStr = selSem ? selSem.value.replace(/[^a-zA-Z0-9]/g, '_') : '1st_Sem';
        const progStr = (selProg && selProg.value !== 'All') ? `_${selProg.value.replace(/[^a-zA-Z0-9]/g, '_')}` : '';

        const studentsToFill = recordsToExport.map(row => ({
            studentId: row.student_number || '',
            saNumber: (row.tes_application_number && !/^\d{9,12}$/.test(String(row.tes_application_number).trim())) ? row.tes_application_number : 'N/A',
            fullName: `${row.last_name || ''}, ${row.given_name || ''} ${row.middle_initial || ''}`.trim(),
            lastName: row.last_name || '',
            firstName: row.given_name || '',
            middleName: row.middle_initial || '',
            batch: row.tes_batch || '1',
            gender: row.sex_at_birth || 'M',
            birthdate: row.birthdate || '',
            course: row.degree_program || 'BSIT',
            year: row.year_level || '1',
            email: row.email_address || '',
            contactNumber: row.phone_number || ''
        }));

        const result = await BillingService.fillAnnex5Form2(blob, studentsToFill);
        downloadBlob(result.blob, `Archived_Annex5_Form2_${ayStr}_${semStr}${progStr}.xlsx`);
        if (window.showToast) window.showToast('Form 2 Excel downloaded successfully!', 'check-circle');
        AdminNotificationService.notifyRecordUpdate({
            title: 'Historical Annex Form 2 Exported',
            message: `Exported ${studentsToFill.length} archived Form 2 records for AY ${selAY ? selAY.value : '2024-2025'} (${selSem ? selSem.value : '1st Semester'}).`,
            type: 'info',
            metadata: { form: 'Form 2', count: studentsToFill.length }
        }).catch(() => {});
    } catch (err) {
        console.error('Export Form 2 error:', err);
        alert('Failed to export Form 2: ' + err.message);
    } finally {
        if (btn) btn.innerHTML = '<i class="icon-file-spreadsheet" style="font-size: 15px;"></i> Export Form 2 (.xlsx)';
    }
}

async function exportForm3Excel() {
    const btn = document.getElementById('btn-view-export-f3');
    try {
        const recordsToExport = (currentFilteredF3 !== undefined && currentFilteredF3 !== null) ? currentFilteredF3 : rawForm3Records;
        if (recordsToExport.length === 0) {
            alert('No Form 3 records available to export for the selected filters.');
            return;
        }

        if (btn) btn.innerHTML = '<i class="icon-loader" style="animation: spin 1s linear infinite;"></i> Generating...';

        const resp = await fetch('/assets/Annex 5-TES New Form 3.xlsx');
        if (!resp.ok) throw new Error('Could not load Annex 5 Form 3 template');
        const blob = await resp.blob();

        const selAY = document.getElementById('view-filter-ay');
        const selSem = document.getElementById('view-filter-sem');
        const selProg = document.getElementById('view-filter-program');
        const ayStr = selAY ? selAY.value.replace(/[^a-zA-Z0-9]/g, '_') : '2024_2025';
        const semStr = selSem ? selSem.value.replace(/[^a-zA-Z0-9]/g, '_') : '1st_Sem';
        const progStr = (selProg && selProg.value !== 'All') ? `_${selProg.value.replace(/[^a-zA-Z0-9]/g, '_')}` : '';

        const studentsToFill = recordsToExport.map(row => ({
            studentId: row.student_number || '',
            saNumber: (row.tes_application_number && !/^\d{9,12}$/.test(String(row.tes_application_number).trim())) ? row.tes_application_number : 'N/A',
            fullName: `${row.last_name || ''}, ${row.given_name || ''} ${row.middle_initial || ''}`.trim(),
            lastName: row.last_name || '',
            firstName: row.given_name || '',
            middleName: row.middle_initial || '',
            gender: row.sex_at_birth || 'M',
            birthdate: row.birthdate || '',
            course: row.degree_program || '',
            year: row.year_level || '',
            status: row.status || 'Not enrolled',
            remarks: row.remarks || `Categorized: ${row.status || 'Not enrolled'}`
        }));

        const result = await BillingService.fillAnnex5Form3(blob, studentsToFill);
        downloadBlob(result.blob, `Archived_Annex5_Form3_${ayStr}_${semStr}${progStr}.xlsx`);
        if (window.showToast) window.showToast('Form 3 Excel downloaded successfully!', 'check-circle');
        AdminNotificationService.notifyRecordUpdate({
            title: 'Historical Annex Form 3 Exported',
            message: `Exported ${studentsToFill.length} archived Form 3 records for AY ${selAY ? selAY.value : '2024-2025'} (${selSem ? selSem.value : '1st Semester'}).`,
            type: 'info',
            metadata: { form: 'Form 3', count: studentsToFill.length }
        }).catch(() => {});
    } catch (err) {
        console.error('Export Form 3 error:', err);
        alert('Failed to export Form 3: ' + err.message);
    } finally {
        if (btn) btn.innerHTML = '<i class="icon-file-text" style="font-size: 15px;"></i> Export Form 3 (.xlsx)';
    }
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 200);
}

// ── 9. Event Listeners Setup ────────────────────────────────────────
function setupEventListeners() {
    // Cross-tab and system default term synchronization
    AcademicYearService.onDefaultTermUpdated(async (newTerm) => {
        if (!newTerm) return;
        const selAY = document.getElementById('view-filter-ay');
        const selSem = document.getElementById('view-filter-sem');
        let shouldRefresh = false;

        if (selAY && newTerm.academicYear) {
            let hasOpt = Array.from(selAY.options).some(o => o.value === newTerm.academicYear);
            if (!hasOpt) {
                const opt = document.createElement('option');
                opt.value = newTerm.academicYear;
                opt.textContent = newTerm.academicYear;
                selAY.insertBefore(opt, selAY.firstChild);
            }
            if (selAY.value !== newTerm.academicYear) {
                selAY.value = newTerm.academicYear;
                shouldRefresh = true;
            }
        }

        if (selSem && newTerm.semester) {
            let hasSem = Array.from(selSem.options).some(o => o.value === newTerm.semester);
            if (!hasSem) {
                const opt = document.createElement('option');
                opt.value = newTerm.semester;
                opt.textContent = newTerm.semester;
                selSem.appendChild(opt);
            }
            if (selSem.value !== newTerm.semester) {
                selSem.value = newTerm.semester;
                shouldRefresh = true;
            }
        }

        if (shouldRefresh) {
            await fetchRecordsFromSupabase();
        }
    });

    // School Year change
    const selAY = document.getElementById('view-filter-ay');
    if (selAY) {
        selAY.addEventListener('change', () => {
            fetchRecordsFromSupabase();
        });
    }

    // Semester change
    const selSem = document.getElementById('view-filter-sem');
    if (selSem) {
        selSem.addEventListener('change', () => {
            fetchRecordsFromSupabase();
        });
    }

    // Search input (debounced / instantaneous filtering)
    const searchInput = document.getElementById('view-search-input');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            applyFiltersAndRender();
        });
    }

    const btnClearSearch = document.getElementById('btn-view-clear-search');
    if (btnClearSearch) {
        btnClearSearch.addEventListener('click', () => {
            if (searchInput) {
                searchInput.value = '';
                searchInput.focus();
            }
            applyFiltersAndRender();
        });
    }

    // Scholarship Program filter
    const selSch = document.getElementById('view-filter-scholarship');
    if (selSch) {
        selSch.addEventListener('change', () => {
            updateScholarshipAndBatchDropdowns();
            applyFiltersAndRender();
        });
    }

    // Batch filter
    const selBatch = document.getElementById('view-filter-batch');
    if (selBatch) {
        selBatch.addEventListener('change', () => {
            applyFiltersAndRender();
        });
    }

    // Degree Program filter
    const selProg = document.getElementById('view-filter-program');
    if (selProg) {
        selProg.addEventListener('change', () => {
            applyFiltersAndRender();
        });
    }

    // Year Level filter
    const selYear = document.getElementById('view-filter-year');
    if (selYear) {
        selYear.addEventListener('change', () => {
            applyFiltersAndRender();
        });
    }

    // Sex filter
    const selSex = document.getElementById('view-filter-sex');
    if (selSex) {
        selSex.addEventListener('change', () => {
            applyFiltersAndRender();
        });
    }

    // Sort selector
    const selSort = document.getElementById('view-sort-select');
    if (selSort) {
        selSort.addEventListener('change', () => {
            applyFiltersAndRender();
        });
    }

    // Status filter
    const selStatus = document.getElementById('view-filter-status');
    if (selStatus) {
        selStatus.addEventListener('change', () => {
            applyFiltersAndRender();
        });
    }

    // Reset Filters button
    const btnResetFilters = document.getElementById('btn-view-reset-filters');
    if (btnResetFilters) {
        btnResetFilters.addEventListener('click', () => {
            if (selSch) selSch.value = 'All';
            if (selBatch) selBatch.value = 'All';
            if (selProg) selProg.value = 'All';
            if (selYear) selYear.value = 'All';
            if (selSex) selSex.value = 'All';
            if (selStatus) selStatus.value = 'All';
            if (selSort) selSort.value = 'default';
            if (searchInput) searchInput.value = '';
            updateScholarshipAndBatchDropdowns();
            applyFiltersAndRender();
        });
    }

    // View All Records button (across all school years, semesters, programs, and batches)
    const btnViewAll = document.getElementById('btn-view-all-records');
    if (btnViewAll) {
        btnViewAll.addEventListener('click', async () => {
            if (selAY) selAY.value = 'All';
            if (selSem) selSem.value = 'All';
            if (selSch) selSch.value = 'All';
            if (selBatch) selBatch.value = 'All';
            if (selProg) selProg.value = 'All';
            if (selYear) selYear.value = 'All';
            if (selSex) selSex.value = 'All';
            if (selStatus) selStatus.value = 'All';
            if (selSort) selSort.value = 'default';
            if (searchInput) searchInput.value = '';
            await fetchRecordsFromSupabase();
            if (window.showToast) {
                const totalShown = currentFilteredF2.length + currentFilteredF3.length;
                window.showToast(`Viewing all ${totalShown} archived record${totalShown === 1 ? '' : 's'} across all terms and programs.`, 'check-circle');
            }
        });
    }

    // Refresh button
    const btnRefresh = document.getElementById('btn-view-refresh');
    if (btnRefresh) {
        btnRefresh.addEventListener('click', () => {
            fetchRecordsFromSupabase();
        });
    }

    // Export buttons
    const btnExpF2 = document.getElementById('btn-view-export-f2');
    if (btnExpF2) btnExpF2.addEventListener('click', exportForm2Excel);

    const btnExpF3 = document.getElementById('btn-view-export-f3');
    if (btnExpF3) btnExpF3.addEventListener('click', exportForm3Excel);

    // Tab switching
    const tabF2 = document.getElementById('view-tab-btn-f2');
    const tabF3 = document.getElementById('view-tab-btn-f3');
    const paneF2 = document.getElementById('view-tab-pane-f2');
    const paneF3 = document.getElementById('view-tab-pane-f3');
    const statusWrap = document.getElementById('view-f3-status-filter-wrap');

    if (tabF2 && tabF3) {
        tabF2.addEventListener('click', () => {
            activeTab = 'f2';
            tabF2.classList.add('active');
            tabF3.classList.remove('active');
            if (paneF2) paneF2.style.display = 'block';
            if (paneF3) paneF3.style.display = 'none';
            if (statusWrap) statusWrap.style.display = 'none';
        });

        tabF3.addEventListener('click', () => {
            activeTab = 'f3';
            tabF3.classList.add('active');
            tabF2.classList.remove('active');
            if (paneF3) paneF3.style.display = 'block';
            if (paneF2) paneF2.style.display = 'none';
            if (statusWrap) statusWrap.style.display = 'flex';
        });
    }
}

// Boot up
initViewAnnex();
