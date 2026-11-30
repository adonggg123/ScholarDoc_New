// js/services/academic_year_service.js
/**
 * AcademicYearService
 * Centralized service to manage, persist, query, and synchronize
 * academic years and semesters between Super Admin and Registrar interfaces.
 */

const STORAGE_KEY = 'scholardoc_custom_terms';
const DEFAULT_TERM_KEY = 'scholardoc_system_default_term';
const BROADCAST_CHANNEL = 'scholardoc_terms_sync_channel';
const CUSTOM_EVENT_NAME = 'scholardoc:terms_updated';
const DEFAULT_TERM_EVENT_NAME = 'scholardoc:default_term_updated';
const CURRENT_TERM_REGISTRY_STUDENT_ID = 'system_current_academic_term';
const CURRENT_TERM_REGISTRY_TITLE = 'current_academic_term';

const DEFAULT_ACADEMIC_YEARS = [
    '2026-2027',
    '2025-2026',
    '2024-2025',
    '2023-2024',
    '2022-2023',
    '2021-2022'
];

const DEFAULT_SEMESTERS = [
    '1st Semester',
    '2nd Semester',
    'Summer / Midyear'
];

let broadcastChannel = null;
try {
    if (typeof BroadcastChannel !== 'undefined') {
        broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL);
    }
} catch (_) { }

let realtimeTermChannel = null;
let lastRealtimeTermSignature = '';

export class AcademicYearService {
    static normalizeAcademicYear(raw) {
        if (!raw) return '';
        let clean = String(raw).trim().replace(/^A\.?Y\.?\s*/i, '');
        clean = clean.replace(/\s*[-–—]\s*/g, '-').replace(/\s+/g, '-');
        const m = clean.match(/(20\d{2})-(\d{2,4})/);
        if (m) {
            const start = m[1];
            const end = m[2].length === 2 ? `${start.slice(0, 2)}${m[2]}` : m[2];
            return `${start}-${end}`;
        }
        return clean;
    }

    static normalizeSemester(raw) {
        if (!raw) return '';
        const clean = String(raw).trim();
        const lower = clean.toLowerCase();
        if (lower === 'all' || lower === 'custom') return clean;
        if (lower.includes('1st') || lower.includes('first')) return '1st Semester';
        if (lower.includes('2nd') || lower.includes('second')) return '2nd Semester';
        if (lower.includes('summer') || lower.includes('midyear') || lower.includes('mid-year') || lower.includes('mid year')) {
            return 'Summer / Midyear';
        }
        return clean;
    }

    static formatShortSemester(semester) {
        const norm = this.normalizeSemester(semester);
        const lower = norm.toLowerCase();
        if (lower.includes('1st')) return '1st Sem';
        if (lower.includes('2nd')) return '2nd Sem';
        return norm;
    }

    static formatTermOptionValue(academicYear, semester) {
        const ay = this.normalizeAcademicYear(academicYear);
        const shortSem = this.formatShortSemester(semester);
        if (!ay || !shortSem) return '';
        return `AY ${ay}, ${shortSem}`;
    }

    static termsMatch(ayA, semA, ayB, semB) {
        const normAyA = this.normalizeAcademicYear(ayA);
        const normAyB = this.normalizeAcademicYear(ayB);
        const normSemA = this.normalizeSemester(semA);
        const normSemB = this.normalizeSemester(semB);
        return Boolean(normAyA && normAyB && normSemA && normSemB && normAyA === normAyB && normSemA.toLowerCase() === normSemB.toLowerCase());
    }
    /**
     * Retrieves stored custom terms from localStorage
     */
    static getStoredTerms() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return { academicYears: [], semesters: [] };
            const parsed = JSON.parse(raw);
            return {
                academicYears: Array.isArray(parsed?.academicYears) ? parsed.academicYears : [],
                semesters: Array.isArray(parsed?.semesters) ? parsed.semesters : []
            };
        } catch (_) {
            return { academicYears: [], semesters: [] };
        }
    }

    /**
     * Saves custom terms to localStorage and broadcasts update event
     */
    static saveStoredTerms(terms) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(terms));
            if (broadcastChannel) {
                broadcastChannel.postMessage({ type: 'TERMS_UPDATED', terms });
            }
            window.dispatchEvent(new CustomEvent(CUSTOM_EVENT_NAME, { detail: terms }));
        } catch (e) {
            console.warn('Error saving custom terms to localStorage:', e);
        }
    }

    /**
     * Gets the system default academic term (Academic Year & Semester)
     */
    static getDefaultTerm() {
        try {
            const raw = localStorage.getItem(DEFAULT_TERM_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                const ay = parsed?.academicYear ? String(parsed.academicYear).trim() : null;
                const sem = parsed?.semester ? String(parsed.semester).trim() : null;
                if (ay && sem && ay !== 'All' && sem !== 'All') {
                    return { academicYear: ay, semester: sem };
                }
            }
        } catch (_) { }

        // Fallback default
        return {
            academicYear: '2026-2027',
            semester: '1st Semester'
        };
    }

    /**
     * Persists the authoritative Current Academic Year & Semester to Supabase
     * (both notifications registry for guaranteed Realtime delivery & system_settings).
     */
    static async persistCurrentTermToSupabase(academicYear, semester, updatedBy = 'Registrar') {
        const supabase = window.supabaseClient;
        if (!supabase) return false;

        const cleanAy = this.normalizeAcademicYear(academicYear);
        const cleanSem = this.normalizeSemester(semester);
        if (!cleanAy || !cleanSem) return false;

        const nowIso = new Date().toISOString();
        let saved = false;

        // 1. Primary cross-app registry in notifications table (guaranteed writable + Realtime enabled)
        try {
            await supabase
                .from('notifications')
                .delete()
                .eq('studentId', CURRENT_TERM_REGISTRY_STUDENT_ID)
                .eq('title', CURRENT_TERM_REGISTRY_TITLE);
        } catch (_) { }

        try {
            const payload = JSON.stringify({
                academicYear: cleanAy,
                semester: cleanSem,
                updatedAt: nowIso,
                updatedBy: String(updatedBy || 'Registrar')
            });
            const { error } = await supabase.from('notifications').insert([{
                studentId: CURRENT_TERM_REGISTRY_STUDENT_ID,
                title: CURRENT_TERM_REGISTRY_TITLE,
                message: payload,
                type: 'system_config',
                isRead: true,
                timestamp: nowIso
            }]);
            if (!error) saved = true;
        } catch (_) { }

        // 2. Also upsert system_settings table when available
        try {
            const { error } = await supabase.from('system_settings').upsert({
                key: 'academic_term',
                value: {
                    academic_year: cleanAy,
                    semester: cleanSem,
                    updated_at: nowIso,
                    updated_by: String(updatedBy || 'Registrar')
                }
            });
            if (!error) saved = true;

            await supabase.from('system_settings').upsert([
                { key: 'current_academic_year', value: cleanAy },
                { key: 'current_semester', value: cleanSem }
            ]);
        } catch (_) { }

        return saved;
    }

    /**
     * Saves the chosen values as system defaults and synchronizes across all systems:
     * - localStorage (persists in browser)
     * - BroadcastChannel & CustomEvent (cross-tab & cross-interface sync)
     * - Backend REST API /api/academic-term/update (persists on server & mobile OCR sync)
     * - Supabase notifications registry + system_settings (cross-browser & Realtime sync)
     */
    static setDefaultTerm(academicYear, semester, { broadcast = true, syncApi = true, forceBroadcast = false, updatedBy = 'Registrar' } = {}) {
        if (!academicYear || !semester) return null;

        let cleanAy = this.normalizeAcademicYear(academicYear);
        let cleanSem = this.normalizeSemester(semester);

        if (!cleanAy || !cleanSem || cleanAy === 'All' || cleanAy === 'custom' || cleanSem === 'All' || cleanSem === 'custom') {
            return null;
        }

        const current = this.getDefaultTerm();
        const isSameTerm = current && current.academicYear === cleanAy && current.semester === cleanSem;

        // Auto-save to custom terms list if not standard
        if (!DEFAULT_ACADEMIC_YEARS.includes(cleanAy)) {
            const stored = this.getStoredTerms();
            if (!stored.academicYears.includes(cleanAy)) {
                stored.academicYears.push(cleanAy);
                this.saveStoredTerms(stored);
            }
        }
        if (!DEFAULT_SEMESTERS.includes(cleanSem)) {
            const stored = this.getStoredTerms();
            if (!stored.semesters.includes(cleanSem)) {
                stored.semesters.push(cleanSem);
                this.saveStoredTerms(stored);
            }
        }

        const termData = {
            academicYear: cleanAy,
            semester: cleanSem,
            updated_at: new Date().toISOString(),
            updatedBy: String(updatedBy || 'Registrar')
        };

        try {
            localStorage.setItem(DEFAULT_TERM_KEY, JSON.stringify(termData));
        } catch (e) {
            console.warn('AcademicYearService: could not set default term in localStorage:', e);
        }

        lastRealtimeTermSignature = `${cleanAy}|${cleanSem}`;

        if (broadcast && (!isSameTerm || forceBroadcast)) {
            if (broadcastChannel) {
                broadcastChannel.postMessage({ type: 'DEFAULT_TERM_UPDATED', term: termData });
            }
            window.dispatchEvent(new CustomEvent(DEFAULT_TERM_EVENT_NAME, { detail: termData }));
            window.dispatchEvent(new CustomEvent(CUSTOM_EVENT_NAME, { detail: termData }));
        }

        if (syncApi && (!isSameTerm || forceBroadcast)) {
            try {
                fetch('/api/academic-term/update', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ academicYear: cleanAy, semester: cleanSem, updatedBy: termData.updatedBy })
                }).catch(() => {});
            } catch (_) { }

            this.persistCurrentTermToSupabase(cleanAy, cleanSem, termData.updatedBy).catch(() => {});
        }

        return termData;
    }

    /**
     * Authoritative async save for Registrar setting Current Semester & Academic Year.
     * Awaits persistence to both Backend API and Supabase before resolving.
     */
    static async saveCurrentTerm(academicYear, semester, { updatedBy = 'Registrar' } = {}) {
        const cleanAy = this.normalizeAcademicYear(academicYear);
        const cleanSem = this.normalizeSemester(semester);
        if (!cleanAy || !cleanSem || cleanAy === 'All' || cleanAy === 'custom' || cleanSem === 'All' || cleanSem === 'custom') {
            throw new Error('Please select a valid Academic Year and Semester.');
        }

        const termData = this.setDefaultTerm(cleanAy, cleanSem, {
            broadcast: true,
            syncApi: false,
            forceBroadcast: true,
            updatedBy
        });

        let apiSaved = false;
        let supabaseSaved = false;

        const [apiRes, sbRes] = await Promise.allSettled([
            fetch('/api/academic-term/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ academicYear: cleanAy, semester: cleanSem, updatedBy })
            }).then(r => r.ok),
            this.persistCurrentTermToSupabase(cleanAy, cleanSem, updatedBy)
        ]);

        if (apiRes.status === 'fulfilled' && apiRes.value) apiSaved = true;
        if (sbRes.status === 'fulfilled' && sbRes.value) supabaseSaved = true;

        return {
            ...termData,
            persisted: { api: apiSaved, supabase: supabaseSaved }
        };
    }

    /**
     * Fetches current default academic term from Supabase registry / backend API / system_settings.
     */
    static async fetchSystemDefaultTerm() {
        const candidates = [];

        // 1. Check Backend REST API
        try {
            const res = await fetch('/api/academic-term/current', { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                if (data?.academicYear && data?.semester) {
                    candidates.push({
                        academicYear: this.normalizeAcademicYear(data.academicYear),
                        semester: this.normalizeSemester(data.semester),
                        updatedAt: data.updatedAt ? new Date(data.updatedAt).getTime() : 0,
                        priority: 2
                    });
                }
            }
        } catch (_) { }

        const supabase = window.supabaseClient;
        if (supabase) {
            // 2. Check Supabase notifications registry (authoritative cross-browser source)
            try {
                const { data } = await supabase
                    .from('notifications')
                    .select('message, timestamp')
                    .eq('studentId', CURRENT_TERM_REGISTRY_STUDENT_ID)
                    .eq('title', CURRENT_TERM_REGISTRY_TITLE)
                    .order('timestamp', { ascending: false })
                    .limit(1);

                if (Array.isArray(data) && data.length > 0 && data[0].message) {
                    const parsed = typeof data[0].message === 'string'
                        ? JSON.parse(data[0].message)
                        : data[0].message;
                    const ay = this.normalizeAcademicYear(parsed?.academicYear || parsed?.academic_year || '');
                    const sem = this.normalizeSemester(parsed?.semester || '');
                    if (ay && sem) {
                        const ts = new Date(parsed?.updatedAt || parsed?.updated_at || data[0].timestamp || 0).getTime();
                        candidates.push({
                            academicYear: ay,
                            semester: sem,
                            updatedAt: isNaN(ts) ? 0 : ts,
                            priority: 3
                        });
                    }
                }
            } catch (_) { }

            // 3. Check Supabase system_settings table
            try {
                const { data } = await supabase
                    .from('system_settings')
                    .select('key, value')
                    .in('key', ['academic_term', 'current_academic_year', 'current_semester']);

                if (Array.isArray(data) && data.length > 0) {
                    let ay = '';
                    let sem = '';
                    let ts = 0;
                    for (const row of data) {
                        if (row.key === 'academic_term' && row.value) {
                            const val = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
                            if (val && typeof val === 'object') {
                                ay = this.normalizeAcademicYear(val.academic_year || val.academicYear || '');
                                sem = this.normalizeSemester(val.semester || '');
                                const parsedTs = new Date(val.updated_at || val.updatedAt || 0).getTime();
                                if (!isNaN(parsedTs)) ts = parsedTs;
                                break;
                            }
                        } else if (row.key === 'current_academic_year') {
                            ay = this.normalizeAcademicYear(row.value || '');
                        } else if (row.key === 'current_semester') {
                            sem = this.normalizeSemester(row.value || '');
                        }
                    }
                    if (ay && sem) {
                        candidates.push({
                            academicYear: ay,
                            semester: sem,
                            updatedAt: ts,
                            priority: 1
                        });
                    }
                }
            } catch (_) { }
        }

        if (candidates.length > 0) {
            candidates.sort((a, b) => {
                if ((b.updatedAt || 0) !== (a.updatedAt || 0)) {
                    return (b.updatedAt || 0) - (a.updatedAt || 0);
                }
                return (b.priority || 0) - (a.priority || 0);
            });
            const winner = candidates[0];
            this.setDefaultTerm(winner.academicYear, winner.semester, { broadcast: false, syncApi: false });
            return { academicYear: winner.academicYear, semester: winner.semester };
        }

        return this.getDefaultTerm();
    }

    /**
     * Returns all combined, deduplicated, and sorted academic years
     * (Defaults + Custom additions + Distinct values in Supabase)
     */
    static async getAcademicYears() {
        const yearSet = new Set(DEFAULT_ACADEMIC_YEARS);

        // Include locally saved custom academic years
        const stored = this.getStoredTerms();
        stored.academicYears.forEach(y => {
            if (y && String(y).trim()) yearSet.add(String(y).trim());
        });

        // Include default term academic year
        const def = this.getDefaultTerm();
        if (def && def.academicYear) yearSet.add(def.academicYear);

        // Query distinct values from Supabase tables
        try {
            const supabase = window.supabaseClient;
            if (supabase) {
                const [resF2, resF3, resSG] = await Promise.all([
                    supabase.from('annex_form_2').select('academic_year').limit(500),
                    supabase.from('annex_form_3').select('academic_year').limit(500),
                    supabase.from('student_grantees').select('academic_year').limit(500)
                ]);

                if (Array.isArray(resF2?.data)) resF2.data.forEach(r => { if (r.academic_year) yearSet.add(String(r.academic_year).trim()); });
                if (Array.isArray(resF3?.data)) resF3.data.forEach(r => { if (r.academic_year) yearSet.add(String(r.academic_year).trim()); });
                if (Array.isArray(resSG?.data)) resSG.data.forEach(r => { if (r.academic_year) yearSet.add(String(r.academic_year).trim()); });
            }
        } catch (e) {
            console.warn('AcademicYearService: Could not query distinct academic years from database:', e);
        }

        // Clean, filter placeholders, and sort descending
        const cleaned = Array.from(yearSet).filter(y => y && y !== 'All' && y !== 'custom' && y.length >= 4);
        cleaned.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        return cleaned;
    }

    /**
     * Returns all combined, deduplicated, and sorted semesters
     * (Defaults + Custom additions + Distinct values in Supabase)
     */
    static async getSemesters() {
        const semSet = new Set(DEFAULT_SEMESTERS);

        // Include locally saved custom semesters
        const stored = this.getStoredTerms();
        stored.semesters.forEach(s => {
            if (s && String(s).trim()) semSet.add(String(s).trim());
        });

        // Include default term semester
        const def = this.getDefaultTerm();
        if (def && def.semester) semSet.add(def.semester);

        // Query distinct values from Supabase tables
        try {
            const supabase = window.supabaseClient;
            if (supabase) {
                const [resF2, resF3, resSG] = await Promise.all([
                    supabase.from('annex_form_2').select('semester').limit(500),
                    supabase.from('annex_form_3').select('semester').limit(500),
                    supabase.from('student_grantees').select('semester').limit(500)
                ]);

                if (Array.isArray(resF2?.data)) resF2.data.forEach(r => { if (r.semester) semSet.add(String(r.semester).trim()); });
                if (Array.isArray(resF3?.data)) resF3.data.forEach(r => { if (r.semester) semSet.add(String(r.semester).trim()); });
                if (Array.isArray(resSG?.data)) resSG.data.forEach(r => { if (r.semester) semSet.add(String(r.semester).trim()); });
            }
        } catch (e) {
            console.warn('AcademicYearService: Could not query distinct semesters from database:', e);
        }

        const cleaned = Array.from(semSet).filter(s => s && s !== 'All' && s !== 'custom' && s.length >= 2);
        return cleaned;
    }

    /**
     * Adds a new custom academic year (e.g. "2026-2027")
     */
    static async addCustomAcademicYear(yearStr) {
        if (!yearStr) return null;
        let clean = String(yearStr).trim();
        // Auto-format "2026 - 2027" or "2026 2027" to "2026-2027"
        clean = clean.replace(/\s*-\s*/g, '-').replace(/\s+/g, '-');

        const stored = this.getStoredTerms();
        if (!stored.academicYears.includes(clean)) {
            stored.academicYears.push(clean);
            this.saveStoredTerms(stored);
        }
        return clean;
    }

    /**
     * Adds a new custom semester (e.g. "3rd Trimester" or "Midyear Term")
     */
    static async addCustomSemester(semStr) {
        if (!semStr) return null;
        const clean = String(semStr).trim();

        const stored = this.getStoredTerms();
        if (!stored.semesters.includes(clean)) {
            stored.semesters.push(clean);
            this.saveStoredTerms(stored);
        }
        return clean;
    }

    /**
     * Subscribes to cross-browser / cross-device Supabase Realtime updates
     * for the authoritative Current Academic Year & Semester.
     */
    static subscribeRealtimeTermUpdates() {
        const supabase = window.supabaseClient;
        if (!supabase || typeof supabase.channel !== 'function') return null;
        if (realtimeTermChannel) return realtimeTermChannel;

        const applyRemoteTerm = (ayRaw, semRaw, updatedBy = 'Registrar') => {
            const cleanAy = this.normalizeAcademicYear(ayRaw);
            const cleanSem = this.normalizeSemester(semRaw);
            if (!cleanAy || !cleanSem) return;
            const sig = `${cleanAy}|${cleanSem}`;
            if (sig === lastRealtimeTermSignature) return;
            lastRealtimeTermSignature = sig;
            this.setDefaultTerm(cleanAy, cleanSem, {
                broadcast: true,
                syncApi: false,
                forceBroadcast: true,
                updatedBy
            });
        };

        try {
            realtimeTermChannel = supabase
                .channel('scholardoc_academic_term_realtime_superadmin')
                .on('postgres_changes', {
                    event: '*',
                    schema: 'public',
                    table: 'notifications',
                    filter: `studentId=eq.${CURRENT_TERM_REGISTRY_STUDENT_ID}`
                }, (payload) => {
                    const row = payload?.new;
                    if (!row || row.title !== CURRENT_TERM_REGISTRY_TITLE || !row.message) return;
                    try {
                        const parsed = typeof row.message === 'string' ? JSON.parse(row.message) : row.message;
                        applyRemoteTerm(parsed?.academicYear || parsed?.academic_year, parsed?.semester, parsed?.updatedBy);
                    } catch (_) { }
                })
                .on('postgres_changes', {
                    event: '*',
                    schema: 'public',
                    table: 'system_settings'
                }, (payload) => {
                    const row = payload?.new;
                    if (!row || row.key !== 'academic_term' || !row.value) return;
                    try {
                        const val = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
                        applyRemoteTerm(val?.academic_year || val?.academicYear, val?.semester, val?.updated_by);
                    } catch (_) { }
                })
                .subscribe();
        } catch (e) {
            console.warn('AcademicYearService: Could not subscribe to realtime term updates:', e);
        }

        return realtimeTermChannel;
    }

    /**
     * Cross-interface terms update listener (custom terms or term list changed)
     */
    static onTermsUpdated(callback) {
        if (typeof callback !== 'function') return () => {};

        const onCustom = (e) => callback(e.detail);
        const onStorage = (e) => {
            if (e.key === STORAGE_KEY) {
                callback(this.getStoredTerms());
            }
        };
        const onBroadcast = (event) => {
            if (event.data?.type === 'TERMS_UPDATED') {
                callback(event.data.terms);
            } else if (event.data?.type === 'DEFAULT_TERM_UPDATED') {
                callback(event.data.term);
            }
        };

        window.addEventListener(CUSTOM_EVENT_NAME, onCustom);
        window.addEventListener('storage', onStorage);
        if (broadcastChannel) {
            broadcastChannel.addEventListener('message', onBroadcast);
        }

        return () => {
            window.removeEventListener(CUSTOM_EVENT_NAME, onCustom);
            window.removeEventListener('storage', onStorage);
            if (broadcastChannel) {
                broadcastChannel.removeEventListener('message', onBroadcast);
            }
        };
    }

    /**
     * Listener for system default term updates (selected AY and Semester changed)
     */
    static onDefaultTermUpdated(callback) {
        if (typeof callback !== 'function') return () => {};

        this.subscribeRealtimeTermUpdates();

        const onCustom = (e) => callback(e.detail);
        const onStorage = (e) => {
            if (e.key === DEFAULT_TERM_KEY) {
                callback(this.getDefaultTerm());
            }
        };
        const onBroadcast = (event) => {
            if (event.data?.type === 'DEFAULT_TERM_UPDATED' && event.data.term) {
                const t = event.data.term;
                if (t.academicYear && t.semester) {
                    this.setDefaultTerm(t.academicYear, t.semester, { broadcast: false, syncApi: false });
                }
                callback(t);
            }
        };

        window.addEventListener(DEFAULT_TERM_EVENT_NAME, onCustom);
        window.addEventListener('storage', onStorage);
        if (broadcastChannel) {
            broadcastChannel.addEventListener('message', onBroadcast);
        }

        return () => {
            window.removeEventListener(DEFAULT_TERM_EVENT_NAME, onCustom);
            window.removeEventListener('storage', onStorage);
            if (broadcastChannel) {
                broadcastChannel.removeEventListener('message', onBroadcast);
            }
        };
    }
}
