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
const ACTIVE_TERM_SETTINGS_ID = 'admin_active_academic_term';
const ACTIVE_TERM_SETTINGS_TITLE = 'ACTIVE_ACADEMIC_TERM';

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

function parseTermTimestampMs(ts) {
    if (!ts) return 0;
    const ms = Date.parse(String(ts));
    return Number.isNaN(ms) ? 0 : ms;
}

export class AcademicYearService {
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
     * Gets stored default term metadata including updated_at timestamp if available
     */
    static getDefaultTermMeta() {
        try {
            const raw = localStorage.getItem(DEFAULT_TERM_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                const ay = parsed?.academicYear ? String(parsed.academicYear).trim() : null;
                const sem = parsed?.semester ? String(parsed.semester).trim() : null;
                if (ay && sem && ay !== 'All' && sem !== 'All') {
                    return {
                        academicYear: ay,
                        semester: sem,
                        updated_at: parsed?.updated_at || null
                    };
                }
            }
        } catch (_) { }
        return null;
    }

    /**
     * Persists the authoritative active academic term to Supabase so Super Admin,
     * Registrar, Backend Server, and Student Mobile App automatically stay synchronized.
     */
    static async persistTermToSupabase(academicYear, semester, updatedAtIso) {
        try {
            const supabase = window.supabaseClient;
            if (!supabase) return false;
            const tsIso = updatedAtIso || new Date().toISOString();
            const payloadStr = JSON.stringify({
                academicYear,
                semester,
                updated_at: tsIso
            });

            const { data: existingRows } = await supabase
                .from('notifications')
                .select('id')
                .eq('studentId', ACTIVE_TERM_SETTINGS_ID)
                .order('timestamp', { ascending: false })
                .limit(1);

            if (Array.isArray(existingRows) && existingRows.length > 0 && existingRows[0].id) {
                const { error: updateErr } = await supabase
                    .from('notifications')
                    .update({
                        title: ACTIVE_TERM_SETTINGS_TITLE,
                        message: payloadStr,
                        type: 'system_activity',
                        isRead: true,
                        timestamp: tsIso
                    })
                    .eq('id', existingRows[0].id);
                if (!updateErr) return true;
            }

            const { error: insertErr } = await supabase
                .from('notifications')
                .insert([{
                    studentId: ACTIVE_TERM_SETTINGS_ID,
                    title: ACTIVE_TERM_SETTINGS_TITLE,
                    message: payloadStr,
                    type: 'system_activity',
                    isRead: true,
                    timestamp: tsIso
                }]);
            return !insertErr;
        } catch (e) {
            console.warn('AcademicYearService: Supabase term persistence note:', e);
            return false;
        }
    }

    /**
     * Subscribes to Supabase Realtime updates for the shared active academic term
     * so Super Admin and Registrar stay synced across browsers and devices.
     */
    static startRealtimeSync() {
        try {
            const supabase = window.supabaseClient;
            if (!supabase || window.__scholardocActiveTermRtChannel) return;

            const channel = supabase
                .channel('scholardoc-active-academic-term-sync')
                .on(
                    'postgres_changes',
                    {
                        event: '*',
                        schema: 'public',
                        table: 'notifications',
                        filter: `studentId=eq.${ACTIVE_TERM_SETTINGS_ID}`
                    },
                    (payload) => {
                        const row = payload?.new;
                        if (!row || !row.message) return;
                        try {
                            const parsed = typeof row.message === 'string' ? JSON.parse(row.message) : row.message;
                            const ay = String(parsed?.academicYear || parsed?.academic_year || '').trim();
                            const sem = String(parsed?.semester || '').trim();
                            const remoteTs = String(parsed?.updated_at || row.timestamp || '').trim();
                            if (!ay || !sem || ay === 'All' || sem === 'All') return;

                            const localMeta = this.getDefaultTermMeta();
                            const localMs = parseTermTimestampMs(localMeta?.updated_at);
                            const remoteMs = parseTermTimestampMs(remoteTs);
                            if (localMeta && localMeta.academicYear === ay && localMeta.semester === sem) {
                                return;
                            }
                            if (!localMs || remoteMs >= localMs) {
                                this.setDefaultTerm(ay, sem, {
                                    broadcast: true,
                                    syncApi: false,
                                    updatedAt: remoteTs || new Date().toISOString()
                                });
                            }
                        } catch (_) { }
                    }
                )
                .subscribe();

            window.__scholardocActiveTermRtChannel = channel;
        } catch (_) { }
    }

    /**
     * Saves the chosen values as system defaults and synchronizes across all systems:
     * - localStorage (persists in browser)
     * - BroadcastChannel & CustomEvent (cross-tab & cross-interface sync)
     * - Backend REST API /api/academic-term/update (persists on server & mobile OCR sync)
     * - Supabase shared active term record (persists in cloud DB for Mobile App & cross-dashboard sync)
     */
    static setDefaultTerm(academicYear, semester, { broadcast = true, syncApi = true, forceBroadcast = false, updatedAt = null } = {}) {
        if (!academicYear || !semester) return null;

        let cleanAy = String(academicYear).trim().replace(/\s*-\s*/g, '-').replace(/\s+/g, '-');
        let cleanSem = String(semester).trim();

        if (cleanAy === 'All' || cleanAy === 'custom' || cleanSem === 'All' || cleanSem === 'custom') {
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

        const tsIso = updatedAt || new Date().toISOString();
        const termData = {
            academicYear: cleanAy,
            semester: cleanSem,
            updated_at: tsIso
        };

        try {
            localStorage.setItem(DEFAULT_TERM_KEY, JSON.stringify(termData));
        } catch (e) {
            console.warn('AcademicYearService: could not set default term in localStorage:', e);
        }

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
                    body: JSON.stringify({ academicYear: cleanAy, semester: cleanSem, updated_at: tsIso })
                }).catch(() => {});
            } catch (_) { }

            // Persist directly to Supabase shared active term record
            this.persistTermToSupabase(cleanAy, cleanSem, tsIso);
        }

        return termData;
    }

    /**
     * Fetches current default academic term from Supabase and backend API, picking the newest configured setting.
     */
    static async fetchSystemDefaultTerm() {
        this.startRealtimeSync();

        const candidates = [];

        // 1. Query Supabase authoritative shared active term record
        const sbPromise = (async () => {
            try {
                const supabase = window.supabaseClient;
                if (!supabase) return;
                const { data, error } = await supabase
                    .from('notifications')
                    .select('message, timestamp')
                    .eq('studentId', ACTIVE_TERM_SETTINGS_ID)
                    .order('timestamp', { ascending: false })
                    .limit(1);
                if (!error && Array.isArray(data) && data.length > 0) {
                    const row = data[0];
                    const parsed = typeof row.message === 'string' ? JSON.parse(row.message) : row.message;
                    const ay = String(parsed?.academicYear || parsed?.academic_year || '').trim();
                    const sem = String(parsed?.semester || '').trim();
                    const ts = String(parsed?.updated_at || row.timestamp || '').trim();
                    if (ay && sem && ay !== 'All' && sem !== 'All') {
                        candidates.push({ academicYear: ay, semester: sem, updated_at: ts, tsMs: parseTermTimestampMs(ts) });
                    }
                }
            } catch (_) { }
        })();

        // 2. Query Backend REST API
        const apiPromise = (async () => {
            try {
                const res = await fetch('/api/academic-term/current', { cache: 'no-store' });
                if (res.ok) {
                    const data = await res.json();
                    const ay = String(data?.academicYear || '').trim();
                    const sem = String(data?.semester || '').trim();
                    const ts = String(data?.updated_at || '').trim();
                    if (ay && sem && ay !== 'All' && sem !== 'All') {
                        candidates.push({ academicYear: ay, semester: sem, updated_at: ts, tsMs: parseTermTimestampMs(ts) });
                    }
                }
            } catch (_) { }
        })();

        await Promise.all([sbPromise, apiPromise]);

        if (candidates.length > 0) {
            candidates.sort((a, b) => b.tsMs - a.tsMs);
            const best = candidates[0];
            const localMeta = this.getDefaultTermMeta();
            const localMs = parseTermTimestampMs(localMeta?.updated_at);

            // Use the newest remote term unless local explicitly has a strictly newer timestamp
            if (!localMeta || !localMs || best.tsMs >= localMs) {
                const changed = !localMeta ||
                    localMeta.academicYear !== best.academicYear ||
                    localMeta.semester !== best.semester;
                this.setDefaultTerm(best.academicYear, best.semester, {
                    broadcast: changed,
                    syncApi: false,
                    updatedAt: best.updated_at || new Date().toISOString()
                });
                return { academicYear: best.academicYear, semester: best.semester };
            }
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
     * Cross-interface terms update listener (custom terms or term list changed)
     */
    static onTermsUpdated(callback) {
        if (typeof callback !== 'function') return;

        window.addEventListener(CUSTOM_EVENT_NAME, (e) => {
            callback(e.detail);
        });

        window.addEventListener('storage', (e) => {
            if (e.key === STORAGE_KEY) {
                callback(this.getStoredTerms());
            }
        });

        if (broadcastChannel) {
            broadcastChannel.onmessage = (event) => {
                if (event.data?.type === 'TERMS_UPDATED') {
                    callback(event.data.terms);
                } else if (event.data?.type === 'DEFAULT_TERM_UPDATED') {
                    callback(event.data.term);
                }
            };
        }
    }

    /**
     * Listener for system default term updates (selected AY and Semester changed)
     */
    static onDefaultTermUpdated(callback) {
        if (typeof callback !== 'function') return;
        this.startRealtimeSync();

        window.addEventListener(DEFAULT_TERM_EVENT_NAME, (e) => {
            callback(e.detail);
        });

        window.addEventListener('storage', (e) => {
            if (e.key === DEFAULT_TERM_KEY) {
                callback(this.getDefaultTerm());
            }
        });

        if (broadcastChannel) {
            const originalOnMessage = broadcastChannel.onmessage;
            broadcastChannel.addEventListener('message', (event) => {
                if (event.data?.type === 'DEFAULT_TERM_UPDATED') {
                    callback(event.data.term);
                }
            });
        }
    }
}
