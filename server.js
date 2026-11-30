const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Load environment variables from .env if present
if (fs.existsSync(path.join(__dirname, '.env'))) {
    try {
        const envLines = fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/);
        for (const line of envLines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const eqIdx = trimmed.indexOf('=');
            if (eqIdx > 0) {
                const k = trimmed.substring(0, eqIdx).trim();
                let v = trimmed.substring(eqIdx + 1).trim();
                if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                    v = v.slice(1, -1);
                }
                if (!process.env[k]) process.env[k] = v;
            }
        }
    } catch (_) { }
}

const PORT = process.env.PORT || 8080;
const ROOT = __dirname;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.eot': 'application/vnd.ms-fontobject',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.xls': 'application/vnd.ms-excel',
};

function findFilePath(urlPath) {
    // 1. Specific routing for Landing & Login
    if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/landing.html') {
        const landingFile = path.join(ROOT, 'student_web', 'landing.html');
        if (fs.existsSync(landingFile)) return landingFile;
    }

    if (urlPath === '/login' || urlPath === '/login.html') {
        const rootLogin = path.join(ROOT, 'login.html');
        if (fs.existsSync(rootLogin)) return rootLogin;
        const loginSuperAdmin = path.join(ROOT, 'superadmin_web', 'login.html');
        if (fs.existsSync(loginSuperAdmin)) return loginSuperAdmin;
        const loginAdmin = path.join(ROOT, 'admin_web', 'login.html');
        if (fs.existsSync(loginAdmin)) return loginAdmin;
    }

    if (urlPath === '/download' || urlPath === '/download.html') {
        const downloadFile = path.join(ROOT, 'student_web', 'download.html');
        if (fs.existsSync(downloadFile)) return downloadFile;
    }

    if (urlPath === '/otp' || urlPath === '/otp.html') {
        const rootOtp = path.join(ROOT, 'otp.html');
        if (fs.existsSync(rootOtp)) return rootOtp;
    }

    // 2. Direct path resolution
    const directPath = path.join(ROOT, urlPath);
    if (fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
        return directPath;
    }

    // 2b. Universal assets directory fallback
    if (urlPath.includes('/assets/')) {
        const assetRelative = urlPath.substring(urlPath.indexOf('/assets/'));
        const rootAssetPath = path.join(ROOT, assetRelative);
        if (fs.existsSync(rootAssetPath) && fs.statSync(rootAssetPath).isFile()) {
            return rootAssetPath;
        }
    }

    // 3. Fallback to superadmin_web
    const superAdminPath = path.join(ROOT, 'superadmin_web', urlPath);
    if (fs.existsSync(superAdminPath) && fs.statSync(superAdminPath).isFile()) {
        return superAdminPath;
    }

    // 4. Fallback to admin_web
    const adminPath = path.join(ROOT, 'admin_web', urlPath);
    if (fs.existsSync(adminPath) && fs.statSync(adminPath).isFile()) {
        return adminPath;
    }

    // 5. Fallback to student_web
    const studentPath = path.join(ROOT, 'student_web', urlPath);
    if (fs.existsSync(studentPath) && fs.statSync(studentPath).isFile()) {
        return studentPath;
    }

    return null;
}

// Active academic term settings (dynamically updated from system_settings, annex_form_2, or student_grantees)
const SUPABASE_REST_URL = 'https://ywavesulvkqwpsejprxp.supabase.co/rest/v1';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3YXZlc3Vsdmtxd3BzZWpwcnhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyNTQ5NjcsImV4cCI6MjA5NjgzMDk2N30.2PdPn3Z88Hn0q_1AUlSFjv94wxKSvZaPa_fi2umKHbk';

const ACTIVE_TERM_SETTINGS_ID = 'admin_active_academic_term';
const ACTIVE_TERM_SETTINGS_TITLE = 'ACTIVE_ACADEMIC_TERM';
let activeAcademicYear = '2026-2027';
let activeSemester = '1st Semester';
let activeTermUpdatedAt = null;
let lastTermDbSyncMs = 0;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY || 'AIzaSyDKFEf2kVwuCGQQYaeBtsMaeDZiA0sXv_E';

const https = require('https');

// Helper functions for reading and saving system settings (academic term + appearance + carousel banners)
function getSystemSettings() {
    const settingsPath = path.join(__dirname, 'system_settings.json');
    const defaultSettings = {
        academicYear: activeAcademicYear,
        semester: activeSemester,
        updated_at: new Date().toISOString(),
        appearance: {
            themeMode: 'light',
            systemDefaultMode: 'light',
            highContrast: false,
            allowUserOverride: true,
            banners: [
                {
                    id: 'banner_1',
                    imageUrl: 'assets/Slide_image1.jpg',
                    order: 1,
                    active: true,
                    createdAt: '2026-11-05T00:00:00.000Z'
                },
                {
                    id: 'banner_2',
                    imageUrl: 'assets/Slide_image2.jpg',
                    order: 2,
                    active: true,
                    createdAt: '2026-11-05T00:00:00.000Z'
                },
                {
                    id: 'banner_3',
                    imageUrl: 'assets/slide_image3.jpg',
                    order: 3,
                    active: true,
                    createdAt: '2026-11-05T00:00:00.000Z'
                }
            ]
        }
    };

    if (fs.existsSync(settingsPath)) {
        try {
            const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
            const merged = { ...defaultSettings, ...raw };
            if (!merged.appearance) {
                merged.appearance = defaultSettings.appearance;
            } else if (!Array.isArray(merged.appearance.banners)) {
                merged.appearance.banners = defaultSettings.appearance.banners;
            }
            return merged;
        } catch (e) {
            console.warn('[System Settings] Read error, using defaults:', e.message);
        }
    }
    return defaultSettings;
}

function saveSystemSettings(updates = {}) {
    const current = getSystemSettings();
    const merged = {
        ...current,
        ...updates,
        updated_at: new Date().toISOString()
    };
    if (updates.appearance) {
        merged.appearance = {
            ...current.appearance,
            ...updates.appearance
        };
    }
    const settingsPath = path.join(__dirname, 'system_settings.json');
    try {
        fs.writeFileSync(settingsPath, JSON.stringify(merged, null, 2), 'utf8');
    } catch (e) {
        console.error('[System Settings] Failed to save system_settings.json:', e.message);
    }
    return merged;
}

function parseTermTimestampMs(ts) {
    if (!ts) return 0;
    const ms = Date.parse(String(ts));
    return Number.isNaN(ms) ? 0 : ms;
}

// Load cached system settings from local disk if available
try {
    const localSettings = getSystemSettings();
    if (localSettings.academicYear) activeAcademicYear = String(localSettings.academicYear).trim();
    if (localSettings.semester) activeSemester = String(localSettings.semester).trim();
    if (localSettings.term_updated_at || localSettings.updated_at) {
        activeTermUpdatedAt = String(localSettings.term_updated_at || localSettings.updated_at).trim();
    }
    console.log(`[Academic Term] Initialized from local system_settings.json: AY ${activeAcademicYear} • ${activeSemester}`);
} catch (e) {
    console.warn('[Academic Term] Could not read local system_settings.json:', e.message);
}

// Persist authoritative active academic term to Supabase (shared across Super Admin, Registrar, Server & Mobile)
async function persistActiveTermToSupabase(academicYear, semester, updatedAtIso) {
    const cleanAy = String(academicYear || '').trim();
    const cleanSem = String(semester || '').trim();
    if (!cleanAy || !cleanSem) return false;
    const tsIso = updatedAtIso || new Date().toISOString();
    const payloadStr = JSON.stringify({
        academicYear: cleanAy,
        semester: cleanSem,
        updated_at: tsIso
    });
    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json'
    };

    try {
        const existingRes = await fetch(
            `${SUPABASE_REST_URL}/notifications?studentId=eq.${encodeURIComponent(ACTIVE_TERM_SETTINGS_ID)}&select=id&order=timestamp.desc&limit=1`,
            { headers, signal: AbortSignal.timeout(4000) }
        );
        if (existingRes.ok) {
            const existingRows = await existingRes.json();
            if (Array.isArray(existingRows) && existingRows.length > 0 && existingRows[0].id) {
                const patchRes = await fetch(
                    `${SUPABASE_REST_URL}/notifications?id=eq.${encodeURIComponent(existingRows[0].id)}`,
                    {
                        method: 'PATCH',
                        headers,
                        signal: AbortSignal.timeout(4000),
                        body: JSON.stringify({
                            title: ACTIVE_TERM_SETTINGS_TITLE,
                            message: payloadStr,
                            type: 'system_activity',
                            isRead: true,
                            timestamp: tsIso
                        })
                    }
                );
                if (patchRes.ok) return true;
            }
        }

        const insertRes = await fetch(`${SUPABASE_REST_URL}/notifications`, {
            method: 'POST',
            headers,
            signal: AbortSignal.timeout(4000),
            body: JSON.stringify({
                studentId: ACTIVE_TERM_SETTINGS_ID,
                title: ACTIVE_TERM_SETTINGS_TITLE,
                message: payloadStr,
                type: 'system_activity',
                isRead: true,
                timestamp: tsIso
            })
        });
        return insertRes.ok;
    } catch (err) {
        console.warn('[Academic Term] Could not persist active term to Supabase:', err.message);
        return false;
    }
}

// Dynamic academic period synchronization with Supabase
async function syncAcademicTermFromDb({ force = false } = {}) {
    const nowMs = Date.now();
    if (!force && lastTermDbSyncMs > 0 && (nowMs - lastTermDbSyncMs) < 2000) {
        return;
    }
    lastTermDbSyncMs = nowMs;

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json'
    };

    // 1. Authoritative admin-configured active term stored in Supabase notifications channel
    try {
        const res = await fetch(
            `${SUPABASE_REST_URL}/notifications?studentId=eq.${encodeURIComponent(ACTIVE_TERM_SETTINGS_ID)}&select=id,message,timestamp&order=timestamp.desc&limit=1`,
            { headers, signal: AbortSignal.timeout(3500) }
        );
        if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows) && rows.length > 0) {
                const row = rows[0];
                let parsed = null;
                try {
                    parsed = typeof row.message === 'string' ? JSON.parse(row.message) : row.message;
                } catch (_) {}
                const remoteAy = String(parsed?.academicYear || parsed?.academic_year || '').trim();
                const remoteSem = String(parsed?.semester || '').trim();
                const remoteTs = String(parsed?.updated_at || row.timestamp || '').trim();

                if (remoteAy && remoteSem) {
                    const remoteMs = parseTermTimestampMs(remoteTs);
                    const localMs = parseTermTimestampMs(activeTermUpdatedAt);
                    if (!localMs || remoteMs >= localMs) {
                        const changed = remoteAy !== activeAcademicYear || remoteSem !== activeSemester;
                        activeAcademicYear = remoteAy;
                        activeSemester = remoteSem;
                        if (remoteTs) activeTermUpdatedAt = remoteTs;
                        if (changed) {
                            try {
                                saveSystemSettings({
                                    academicYear: activeAcademicYear,
                                    semester: activeSemester,
                                    term_updated_at: activeTermUpdatedAt || new Date().toISOString()
                                });
                            } catch (_) {}
                            console.log(`[Academic Term] Synchronized from admin settings: AY ${activeAcademicYear} • ${activeSemester}`);
                        }
                    }
                    return;
                }
            }
        }
    } catch (_) {}

    // 2. Fallback: system_settings table (if provisioned)
    try {
        const res = await fetch(`${SUPABASE_REST_URL}/system_settings?key=in.(current_academic_year,current_semester,academic_term)`, {
            headers,
            signal: AbortSignal.timeout(3000)
        });
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) {
                let ay = '';
                let sem = '';
                let objAy = '';
                let objSem = '';
                for (const row of data) {
                    if (row.key === 'current_academic_year' && row.value) ay = String(row.value).trim();
                    if (row.key === 'current_semester' && row.value) sem = String(row.value).trim();
                    if (row.key === 'academic_term' && row.value && typeof row.value === 'object') {
                        if (row.value.academic_year || row.value.academicYear) objAy = String(row.value.academic_year || row.value.academicYear).trim();
                        if (row.value.semester) objSem = String(row.value.semester).trim();
                    }
                }
                const resolvedAy = objAy || ay;
                const resolvedSem = objSem || sem;
                if (resolvedAy && resolvedSem) {
                    activeAcademicYear = resolvedAy;
                    activeSemester = resolvedSem;
                    console.log(`[Academic Term] Synchronized from system_settings: AY ${activeAcademicYear} • ${activeSemester}`);
                    return;
                }
            }
        }
    } catch (_) {}

    // Only fall back to historical tables if no explicit admin setting has ever been configured
    if (activeTermUpdatedAt) return;

    // 3. Fallback to latest annex_form_2 record configured by Super Admin/Registrar
    try {
        const f2Res = await fetch(`${SUPABASE_REST_URL}/annex_form_2?select=academic_year,semester&order=created_at.desc&limit=1`, {
            headers,
            signal: AbortSignal.timeout(3000)
        });
        if (f2Res.ok) {
            const f2Data = await f2Res.json();
            if (Array.isArray(f2Data) && f2Data.length > 0) {
                const row = f2Data[0];
                if (row.academic_year) activeAcademicYear = String(row.academic_year).trim();
                if (row.semester) activeSemester = String(row.semester).trim();
                console.log(`[Academic Term] Synchronized from annex_form_2: AY ${activeAcademicYear} • ${activeSemester}`);
                return;
            }
        }
    } catch (_) {}

    // 4. Fallback to latest student_grantees record
    try {
        const sgRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?select=academic_year,semester&order=created_at.desc&limit=1`, {
            headers,
            signal: AbortSignal.timeout(3000)
        });
        if (sgRes.ok) {
            const sgData = await sgRes.json();
            if (Array.isArray(sgData) && sgData.length > 0) {
                const row = sgData[0];
                if (row.academic_year) activeAcademicYear = String(row.academic_year).trim();
                if (row.semester) activeSemester = String(row.semester).trim();
                console.log(`[Academic Term] Synchronized from student_grantees: AY ${activeAcademicYear} • ${activeSemester}`);
                return;
            }
        }
    } catch (_) {}
}
syncAcademicTermFromDb({ force: true });
setTimeout(() => syncAcademicTermFromDb({ force: true }), 3000);

const OCR_SPACE_KEYS = [
    'K88828859988957',
    'K87878892488957',
    'helloworld',
];

let currentOcrKeyIndex = 0;

function callOcrSpace(base64Image, { engine = '2', scale = true, detectOrientation = true, isPdf = false, timeoutMs = 10000 } = {}) {
    return new Promise((resolve) => {
        if (!base64Image) return resolve('');

        let attempts = 0;
        const totalKeys = OCR_SPACE_KEYS.length;
        let resolved = false;

        function safeResolve(val) {
            if (!resolved) {
                resolved = true;
                resolve(val);
            }
        }

        function tryNextKey() {
            if (resolved) return;
            if (attempts >= totalKeys) {
                return safeResolve('');
            }
            const apiKey = OCR_SPACE_KEYS[(currentOcrKeyIndex + attempts) % totalKeys];
            attempts++;

            const dataUriPrefix = isPdf ? 'data:application/pdf;base64,' : 'data:image/jpeg;base64,';
            const postData = 'apikey=' + encodeURIComponent(apiKey) +
                '&language=eng' +
                '&isOverlayRequired=false' +
                '&OCREngine=' + encodeURIComponent(engine) +
                '&scale=' + (scale ? 'true' : 'false') +
                '&detectOrientation=' + (detectOrientation ? 'true' : 'false') +
                (isPdf ? '&filetype=PDF' : '') +
                '&base64Image=' + encodeURIComponent(dataUriPrefix + base64Image);

            let reqFinished = false;
            const req = https.request({
                hostname: 'api.ocr.space',
                path: '/parse/image',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Content-Length': Buffer.byteLength(postData),
                    'User-Agent': 'ScholarDoc-OCR/2.0'
                }
            }, (res) => {
                let data = '';
                res.on('data', c => data += c);
                res.on('end', () => {
                    if (reqFinished) return;
                    reqFinished = true;

                    if (res.statusCode !== 200) {
                        console.warn(`[OCR.space HTTP ${res.statusCode}] Key: ${apiKey}`);
                        return tryNextKey();
                    }

                    try {
                        const json = JSON.parse(data);
                        if (json.error || json.IsErroredOnProcessing) {
                            console.warn('[OCR.space API Error]', json.error || json.ErrorMessage, `Key: ${apiKey}`);
                            return tryNextKey();
                        }
                        const parsedList = Array.isArray(json.ParsedResults) ? json.ParsedResults : [];
                        const text = parsedList
                            .map(r => (r && r.ParsedText ? String(r.ParsedText).trim() : ''))
                            .filter(Boolean)
                            .join('\n');

                        if (!text.trim()) {
                            console.warn(`[OCR.space Empty Text] Key: ${apiKey}, trying next key...`);
                            return tryNextKey();
                        }

                        // Success! Update starting index so subsequent calls use working key
                        currentOcrKeyIndex = (currentOcrKeyIndex + attempts - 1) % totalKeys;
                        safeResolve(text.trim());
                    } catch (e) {
                        console.warn('[OCR.space JSON Parse Error]', e.message, `Key: ${apiKey}`);
                        tryNextKey();
                    }
                });
            });

            req.on('error', (err) => {
                if (reqFinished) return;
                reqFinished = true;
                console.warn('[OCR.space Network Error]', err.message, `Key: ${apiKey}`);
                tryNextKey();
            });

            req.setTimeout(timeoutMs, () => {
                if (reqFinished) return;
                reqFinished = true;
                req.destroy();
                console.warn(`[OCR.space Timeout ${timeoutMs}ms] Key: ${apiKey}`);
                tryNextKey();
            });

            req.write(postData);
            req.end();
        }

        tryNextKey();
    });
}

// ── Document OCR Caching Layer ────────────────────────────────────────────────
const ocrTextCache = new Map(); // SHA-256(image) -> { text, engine, timestamp }
const documentAiEndpointCache = new Map(); // SHA-256(urlPath + payload) -> { response, timestamp }
const CACHE_TTL_MS = 60 * 60 * 1000; // 60 minutes TTL
const MAX_CACHE_ENTRIES = 500;

function getSha256(str) {
    return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function getFromCache(cache, key) {
    if (!cache.has(key)) return null;
    const entry = cache.get(key);
    if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
        cache.delete(key);
        return null;
    }
    return entry.value;
}

function setInCache(cache, key, value) {
    if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
    }
    cache.set(key, { value, timestamp: Date.now() });
}

// Dedicated High-Accuracy Document OCR pipeline (No Google Document AI API dependency)
async function callDocumentOcr(base64Image, { isSticker = false, expectedName = '' } = {}) {
    if (!base64Image) return { text: '', engine: 'None' };

    const imgHash = getSha256(base64Image);
    const cached = getFromCache(ocrTextCache, imgHash);
    if (cached) {
        return { text: cached.text, engine: `${cached.engine} (Server Cached)` };
    }

    // Pass 1: OCR.space Engine 2 (specialized for alphanumeric text, codes, dates, numbers)
    let text = await callOcrSpace(base64Image, { engine: '2', scale: true, detectOrientation: true });
    let engine = 'High-Accuracy Document OCR Engine 2';

    // Pass 2 (Sticker Ensemble): If scanning a sticker and year/semester is missing or text is sparse, run Engine 1
    if (isSticker) {
        const hasYear = /(?:202[0-9]|203[0-5])\s*[-–—/\\~_\.\s]+\s*(?:202[0-9]|203[0-5]|\d{2})/i.test(text);
        const hasSem = /(?:1\s*st|2\s*nd|first|second|sem(?:ester)?)/i.test(text);

        if (!hasYear || !hasSem || text.length < 15) {
            console.log('[Document OCR] Running Engine 1 ensemble for sticker recognition...');
            const textE1 = await callOcrSpace(base64Image, { engine: '1', scale: true, detectOrientation: true });
            if (textE1 && textE1.trim().length > 0) {
                // Combine both engines so parser can draw year and semester from both
                text = text ? `${text}\n${textE1.trim()}` : textE1.trim();
                engine = 'High-Accuracy Document OCR (Multi-Engine Ensemble)';
            }
        }
    } else {
        // Pass 2 for Front ID: if text is sparse or expected name was not detected, run Engine 1 ensemble
        let needsEngine1 = !text || text.length < 15;
        if (!needsEngine1 && expectedName) {
            const nameCheck = verifyNameMatch(text, expectedName);
            if (!nameCheck.matches) needsEngine1 = true;
        }
        if (needsEngine1) {
            console.log('[Document OCR] Running Engine 1 ensemble for Front ID / Document OCR...');
            const textE1 = await callOcrSpace(base64Image, { engine: '1', scale: true, detectOrientation: true });
            if (textE1 && textE1.trim().length > 0) {
                // Combine both engines so name parser can draw words from both
                text = text ? `${text}\n${textE1.trim()}` : textE1.trim();
                engine = 'High-Accuracy Document OCR (Multi-Engine Ensemble)';
            }
        }
    }

    if (text && text.trim().length > 0) {
        setInCache(ocrTextCache, imgHash, { text, engine });
    }

    return { text: text.trim(), engine };
}

// Backward-compatible alias for existing callers
const callVisionApi = callDocumentOcr;

function cleanOcrGlyphs(str) {
    if (!str) return '';
    return String(str).toUpperCase()
        .replace(/0/g, 'O')
        .replace(/[1\|!]/g, 'I')
        .replace(/5/g, 'S')
        .replace(/8/g, 'B')
        .replace(/2/g, 'Z')
        .replace(/3/g, 'E')
        .replace(/4/g, 'A')
        .replace(/@/g, 'A')
        .replace(/\$/g, 'S')
        .replace(/VV/g, 'W')
        .replace(/RN/g, 'M')
        .replace(/[Ññ]/g, 'N');
}

function normalizeName(name) {
    if (!name) return '';
    return name
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .replace(/\b(MR|MS|MRS|STUDENT|NAME|HON|DR|JR|SR|II|III|IV)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function levenshteinDistance(a, b) {
    if (!a || !b) return (a || b || '').length;
    const m = [];
    for (let i = 0; i <= b.length; i++) m[i] = [i];
    for (let j = 0; j <= a.length; j++) m[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                m[i][j] = m[i - 1][j - 1];
            } else {
                m[i][j] = Math.min(
                    m[i - 1][j - 1] + 1,
                    m[i][j - 1] + 1,
                    m[i - 1][j] + 1
                );
            }
        }
    }
    return m[b.length][a.length];
}

function tokenMatchesText(token, rawText, words) {
    if (!token || !rawText) return false;
    const t = token.toUpperCase().trim();
    if (!t) return false;

    // Direct case-insensitive word boundary match
    if (new RegExp(`\\b${t}\\b`, 'i').test(rawText)) return true;

    // Substring match for tokens of length >= 3
    if (t.length >= 3 && rawText.includes(t)) return true;

    // Glyph-normalized match (e.g. J0Y -> JOY, D3N -> DEN, KR1SHA -> KRISHA)
    const tClean = cleanOcrGlyphs(t);
    const rawClean = cleanOcrGlyphs(rawText);
    if (new RegExp(`\\b${tClean}\\b`, 'i').test(rawClean)) return true;
    if (tClean.length >= 3 && rawClean.includes(tClean)) return true;

    // Fuzzy Levenshtein match across detected words
    for (const w of words) {
        const wUpper = w.toUpperCase();
        if (wUpper === t) return true;

        const wClean = cleanOcrGlyphs(wUpper);
        if (wClean === tClean) return true;

        if (t.length >= 3 && Math.abs(w.length - t.length) <= 1) {
            const dist = levenshteinDistance(wUpper, t);
            if (dist <= 1) return true;

            const distClean = levenshteinDistance(wClean, tClean);
            if (distClean <= 1) return true;
        }
        if (t.length >= 7 && Math.abs(w.length - t.length) <= 2) {
            const dist = levenshteinDistance(wUpper, t);
            if (dist <= 2) return true;
        }
    }

    // Single-letter initial match: e.g. "Z." or "Z" matching "ZACARIAS"
    if (t.length >= 3) {
        const initial = t[0];
        if (new RegExp(`\\b${initial}\\.?\\s`, 'i').test(rawText) || new RegExp(`\\s${initial}\\.?\\b`, 'i').test(rawText)) {
            return true;
        }
    }

    return false;
}

function verifyNameMatch(rawText, expectedName) {
    const raw = (rawText || '').toUpperCase();
    const expClean = normalizeName(expectedName);
    if (!expClean) {
        return {
            matches: false,
            detectedName: '',
            confidence: 0,
            message: 'No registered name provided for comparison.'
        };
    }

    if (!raw.trim()) {
        return {
            matches: false,
            detectedName: '',
            confidence: 0,
            message: "We couldn't read the document clearly. Please retake the scan with better lighting and ensure all details are visible."
        };
    }

    // Direct exact or substring match (including glyph normalized)
    if (raw.includes(expClean) || cleanOcrGlyphs(raw).includes(cleanOcrGlyphs(expClean))) {
        return {
            matches: true,
            detectedName: expectedName,
            confidence: 0.98,
            message: 'The name on your school ID matches your registered profile.'
        };
    }

    const expTokens = expClean.split(' ').filter(t => t.length >= 2);
    if (expTokens.length === 0) {
        return { matches: true, detectedName: expectedName, confidence: 1.0, message: 'Name verified' };
    }

    const rawWords = raw.split(/[^A-Z0-9]+/).filter(w => w.length >= 2);

    // Segment into Surname, Given Name(s), and Middle Name
    let surnameTokens = [];
    let givenTokens = [];
    let middleTokens = [];

    if (expectedName.includes(',')) {
        const parts = expectedName.split(',');
        surnameTokens = normalizeName(parts[0]).split(' ').filter(t => t.length >= 2);
        const restTokens = normalizeName(parts[1] || '').split(' ').filter(t => t.length >= 2);
        if (restTokens.length === 1) {
            givenTokens = [restTokens[0]];
        } else if (restTokens.length >= 2) {
            givenTokens = restTokens.slice(0, restTokens.length - 1);
            middleTokens = [restTokens[restTokens.length - 1]];
        }
    } else {
        const tokens = expTokens;
        if (tokens.length === 1) {
            surnameTokens = [tokens[0]];
            givenTokens = [tokens[0]];
        } else if (tokens.length === 2) {
            givenTokens = [tokens[0]];
            surnameTokens = [tokens[1]];
        } else {
            // Check for multi-word surname prefixes: DE LA, DELA, DELOS, DE LOS, SAN, STA, STO
            const lastTwo = `${tokens[tokens.length - 2]} ${tokens[tokens.length - 1]}`;
            if (tokens.length >= 4 && (tokens[tokens.length - 3] === 'DE' && (tokens[tokens.length - 2] === 'LA' || tokens[tokens.length - 2] === 'LOS'))) {
                surnameTokens = tokens.slice(tokens.length - 3);
                givenTokens = tokens.slice(0, 1);
                middleTokens = tokens.slice(1, tokens.length - 3);
            } else if (/^(DE|DELA|DELOS|SAN|STA|STO)\s+/i.test(lastTwo)) {
                surnameTokens = tokens.slice(tokens.length - 2);
                givenTokens = tokens.slice(0, 1);
                middleTokens = tokens.slice(1, tokens.length - 2);
            } else {
                givenTokens = tokens.slice(0, tokens.length - 2);
                middleTokens = [tokens[tokens.length - 2]];
                surnameTokens = [tokens[tokens.length - 1]];
                if (givenTokens.length === 0) {
                    givenTokens = [tokens[0]];
                    middleTokens = [tokens[1]];
                }
            }
        }
    }

    const surnameMatches = surnameTokens.some(st => tokenMatchesText(st, raw, rawWords));
    const givenMatches = givenTokens.some(gt => tokenMatchesText(gt, raw, rawWords));
    const middleMatches = middleTokens.some(mt => tokenMatchesText(mt, raw, rawWords));

    const matchedTokens = expTokens.filter(t => tokenMatchesText(t, raw, rawWords));
    const tokenRatio = matchedTokens.length / expTokens.length;

    // Line-by-line similarity
    const lines = raw.split(/[\r\n]+/).map(l => normalizeName(l)).filter(l => l.length >= 3);
    let bestLine = '';
    let bestScore = 0;

    for (const line of lines) {
        const lineTokens = line.split(' ').filter(Boolean);
        const intersect = expTokens.filter(t => lineTokens.some(lt => tokenMatchesText(t, lt, [lt])));
        const score = intersect.length / Math.max(expTokens.length, 1);
        if (score > bestScore) {
            bestScore = score;
            bestLine = line;
        }
    }

    // Match if:
    // 1. Both Surname and Given Name match (even if middle name is omitted or initial on ID)
    // 2. OR Token ratio >= 0.50 with either surname or given name matching
    // 3. OR Line score >= 0.50
    const isMatch = (surnameMatches && givenMatches) ||
        (tokenRatio >= 0.50 && (surnameMatches || givenMatches)) ||
        bestScore >= 0.50 ||
        (expTokens.length <= 2 && (surnameMatches || givenMatches));

    let message = '';
    if (isMatch) {
        message = 'The name on your school ID matches your registered profile.';
    } else {
        message = 'The name on your school ID does not match your registered profile. Please scan your own valid school ID again.';
    }

    return {
        matches: isMatch,
        detectedName: bestLine || matchedTokens.join(' '),
        confidence: Math.max(tokenRatio, bestScore, (surnameMatches && givenMatches) ? 0.95 : 0.70),
        message
    };
}

const MONTH_NAMES = {
    'JAN': 1, 'JANUARY': 1, 'ENE': 1, 'ENERO': 1,
    'FEB': 2, 'FEBRUARY': 2, 'PEB': 2, 'PEBRERO': 2,
    'MAR': 3, 'MARCH': 3, 'MARSO': 3,
    'APR': 4, 'APRIL': 4, 'ABR': 4, 'ABRIL': 4,
    'MAY': 5, 'MAYO': 5,
    'JUN': 6, 'JUNE': 6, 'HUN': 6, 'HUNYO': 6,
    'JUL': 7, 'JULY': 7, 'HUL': 7, 'HULYO': 7,
    'AUG': 8, 'AUGUST': 8, 'AGO': 8, 'AGOSTO': 8,
    'SEP': 9, 'SEPT': 9, 'SEPTEMBER': 9, 'SET': 9, 'SETYEMBRE': 9,
    'OCT': 10, 'OCTOBER': 10, 'OKT': 10, 'OKTUBRE': 10,
    'NOV': 11, 'NOVEMBER': 11, 'NOB': 11, 'NOBYEMBRE': 11,
    'DEC': 12, 'DECEMBER': 12, 'DIS': 12, 'DISYEMBRE': 12
};

function parseDateComponents(dateStr) {
    if (!dateStr) return null;
    const clean = String(dateStr).trim();

    const isoMatch = clean.match(/^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})$/);
    if (isoMatch) {
        return {
            year: parseInt(isoMatch[1], 10),
            month: parseInt(isoMatch[2], 10),
            day: parseInt(isoMatch[3], 10)
        };
    }

    const slashMatch = clean.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{4})$/);
    if (slashMatch) {
        const p1 = parseInt(slashMatch[1], 10);
        const p2 = parseInt(slashMatch[2], 10);
        const y = parseInt(slashMatch[3], 10);
        if (p1 > 12 && p2 <= 12) {
            return { year: y, month: p2, day: p1 };
        }
        return { year: y, month: p1, day: p2 };
    }

    const textMonthMatch = clean.match(/([a-zA-Z]+)\s+(\d{1,2}),?\s+(\d{4})/) ||
        clean.match(/(\d{1,2})\s+([a-zA-Z]+),?\s+(\d{4})/);
    if (textMonthMatch) {
        let mStr = textMonthMatch[1].toUpperCase();
        let dStr = textMonthMatch[2];
        let yStr = textMonthMatch[3];
        if (MONTH_NAMES[dStr.toUpperCase()]) {
            mStr = dStr.toUpperCase();
            dStr = textMonthMatch[1];
        }
        const m = MONTH_NAMES[mStr];
        if (m) {
            return {
                year: parseInt(yStr, 10),
                month: m,
                day: parseInt(dStr, 10)
            };
        }
    }

    return null;
}

function verifyBirthdateMatch(rawText, expectedBirthdate) {
    const exp = parseDateComponents(expectedBirthdate);
    if (!exp) {
        return {
            matches: true,
            detectedBirthdate: null,
            message: 'No registered birthdate on file to compare.'
        };
    }

    const text = (rawText || '').trim();
    if (!text) {
        return {
            matches: false,
            detectedBirthdate: null,
            message: "We couldn't read the document clearly. Please retake the scan with better lighting and ensure all details are visible."
        };
    }

    // 1. Explicit DOB labels (e.g. "DOB: 10/24/2003", "Birth Date: 2003-10-24")
    const explicitDobRegex = /(?:DOB|D\.O\.B|Birth\s*Date|Date\s*of\s*Birth|Birthday|Kapanganakan)\s*[:\.\-]?\s*([A-Za-z0-9\s,\/\-\.]+)/gi;
    const explicitCandidates = [];
    let em;
    while ((em = explicitDobRegex.exec(text)) !== null) {
        if (em[1]) explicitCandidates.push(em[1]);
    }

    let detectedDate = null;
    let matches = false;
    let hasExplicitDobMismatch = false;

    for (const cand of explicitCandidates) {
        const parsed = parseDateComponents(cand);
        if (parsed) {
            const formatted = `${String(parsed.month).padStart(2, '0')}/${String(parsed.day).padStart(2, '0')}/${parsed.year}`;
            detectedDate = formatted;
            if (parsed.year === exp.year) {
                if ((parsed.month === exp.month && parsed.day === exp.day) ||
                    (parsed.month === exp.day && parsed.day === exp.month)) {
                    matches = true;
                    break;
                }
            } else {
                hasExplicitDobMismatch = true;
            }
        }
    }

    // 2. If no explicit DOB matched, check general date patterns to see if the student's birthdate appears on the card
    if (!matches) {
        const generalDateRegexes = [
            /\b(\d{1,2}[-\/\.]\d{1,2}[-\/\.]\d{4})\b/g,
            /\b(\d{4}[-\/\.]\d{1,2}[-\/\.]\d{1,2})\b/g,
            /\b([a-zA-Z]{3,9}\s+\d{1,2},?\s+\d{4})\b/g,
            /\b(\d{1,2}\s+[a-zA-Z]{3,9},?\s+\d{4})\b/g
        ];

        for (const r of generalDateRegexes) {
            let m;
            while ((m = r.exec(text)) !== null) {
                const parsed = parseDateComponents(m[1] || m[0]);
                if (parsed && parsed.year === exp.year) {
                    if ((parsed.month === exp.month && parsed.day === exp.day) ||
                        (parsed.month === exp.day && parsed.day === exp.month)) {
                        matches = true;
                        detectedDate = `${String(parsed.month).padStart(2, '0')}/${String(parsed.day).padStart(2, '0')}/${parsed.year}`;
                        break;
                    }
                }
            }
            if (matches) break;
        }
    }

    // 3. Fallback: check if year and day appear in text
    if (!matches) {
        const hasYear = text.includes(String(exp.year));
        const hasDay = new RegExp(`\\b${exp.day}\\b`).test(text);
        if (hasYear && hasDay) {
            matches = true;
            detectedDate = `${String(exp.month).padStart(2, '0')}/${String(exp.day).padStart(2, '0')}/${exp.year}`;
        }
    }

    let message = '';
    if (matches) {
        message = `Birthdate verified! Matches registered information (${detectedDate}).`;
    } else if (hasExplicitDobMismatch && detectedDate) {
        message = `The birthdate on your school ID (${detectedDate}) does not match your registered information. Please check your ID and try again.`;
    } else {
        // Unlabeled dates (e.g. card issue/expiry dates) must not trigger false rejections
        matches = true;
        detectedDate = null;
        message = 'Birthdate not required/printed on back of ID card.';
    }

    return {
        matches,
        detectedBirthdate: detectedDate,
        message
    };
}

function verifyAtmProof(rawText, expectedName, expectedSaNumber) {
    const text = (rawText || '').trim();
    if (!text) {
        return {
            isValid: false,
            nameMatches: false,
            saMatches: false,
            detectedName: '',
            detectedSaNumber: '',
            message: "We couldn't read the document clearly. Please retake the scan with better lighting and ensure all details are visible."
        };
    }

    const cleanExpectedSa = (expectedSaNumber || '').replace(/\D/g, '');

    const digitSequences = [];
    const allNumberMatches = text.match(/\b\d{9,18}\b/g) || [];
    for (const n of allNumberMatches) digitSequences.push(n);

    const spacedMatch = text.match(/\b\d{3,6}[\s\-]\d{3,6}[\s\-]\d{2,6}\b/g) || [];
    for (const s of spacedMatch) digitSequences.push(s.replace(/\D/g, ''));

    const saRegex = /(?:SA\s*(?:No\.?|Number)?|Account\s*(?:No\.?|Number)?|Acct\s*(?:No\.?)?)?\s*[:\.\-]?\s*(\b\d{3,4}[\s\-]?\d{3,4}[\s\-]?\d{3,6}\b)/gi;
    let m;
    while ((m = saRegex.exec(text)) !== null) {
        digitSequences.push(m[1].replace(/\D/g, ''));
    }

    let detectedSa = '';
    let saMatches = false;

    const strippedAllText = text.replace(/\D/g, '');
    if (cleanExpectedSa && strippedAllText.includes(cleanExpectedSa)) {
        saMatches = true;
        detectedSa = cleanExpectedSa;
    } else {
        for (const cand of digitSequences) {
            const cleanCand = cand.replace(/\D/g, '');
            if (cleanCand.length >= 9) {
                if (!detectedSa) detectedSa = cleanCand;
                if (cleanExpectedSa && (cleanCand === cleanExpectedSa || cleanCand.includes(cleanExpectedSa) || cleanExpectedSa.includes(cleanCand))) {
                    saMatches = true;
                    detectedSa = cleanCand;
                    break;
                }
            }
        }
    }

    const nameResult = verifyNameMatch(text, expectedName);
    const nameMatches = nameResult.matches;
    const detectedName = nameResult.detectedName;

    const isValid = saMatches && nameMatches;

    let message = '';
    if (isValid) {
        message = 'ATM Proof verified! Account holder name and SA number match registered records.';
    } else if (!saMatches && !nameMatches) {
        message = "The account holder's name or SA number does not match your registered information. Please upload the correct ATM Proof.";
    } else if (!saMatches) {
        message = `The SA number on your ATM proof does not match your entered SA number. Please upload the correct ATM Proof.`;
    } else {
        message = "The account holder's name does not match your registered information. Please upload the correct ATM Proof.";
    }

    return {
        isValid,
        saMatches,
        nameMatches,
        detectedSaNumber: detectedSa || cleanExpectedSa,
        detectedName,
        message
    };
}

function normalizeYear(raw) {
    if (!raw) return '';
    let clean = String(raw).trim()
        .replace(/\b2[oO]([0-9]{2})/gi, '20$1')
        .replace(/[oO](?=\d)/g, '0')
        .replace(/(?<=\d)[oO]/g, '0')
        .replace(/\b(202)[sS]\b/g, '$15')
        .replace(/\b(202)[bB]\b/g, '$16')
        .replace(/\b(202)[lI]\b/g, '$11')
        .replace(/\b(202)[zZ]\b/g, '$12');

    // Replace all Unicode dashes, slashes, "to", dots, and underscores between numbers with hyphen
    clean = clean.replace(
        /[\u002D\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D/\\~_\.]|(?<=\d)\s*(?:to|until)\s*(?=\d)/g,
        '-'
    );

    // Remove unintended spaces inside digit pairs (e.g. "20 26" -> "2026")
    clean = clean.replace(/\b(20)\s+(\d{2})\b/g, '$1$2');

    // Also support space separated year range: e.g. "2026 2027" or "2026 27"
    const spaceMatch = clean.match(/(20\d{2})\s+(20\d{2}|\d{2})/);
    if (spaceMatch) {
        clean = clean.replace(/(20\d{2})\s+(20\d{2}|\d{2})/, '$1-$2');
    }

    const match = clean.match(/(20\d{2})\s*-\s*(20\d{2}|\d{2})/);
    if (match) {
        const start = match[1];
        let end = match[2];
        if (end.length === 2) {
            end = `${start.slice(0, 2)}${end}`;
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

function normalizeSemester(raw) {
    if (!raw) return '';
    const lower = String(raw).toLowerCase().trim()
        .replace(/[\u00B0\u00BA˚]/g, '*')
        .replace(/\s+/g, ' ');

    // 2nd Semester check (handles 2nd, second, 2*, 2°*, 2 nd, 2-nd, 2rd, sem 2, sem2, 2nd term, term 2, [2nd])
    const is2nd = /\b(?:2\s*nd|2\s*rd|second|2[\*+\#\~\^•]+|2)\s*[\.\-]?\s*sem(?:est(?:er|el|r|ev|or)?)?\b/i.test(lower) ||
        /\bsem(?:est(?:er|el|r|ev|or)?)?\s*[\.\-:\/]?\s*(?:2|ii)\b/i.test(lower) ||
        /\b(?:2|ii)\s*[\/\-]\s*sem\b/i.test(lower) ||
        /\b2nd\s+semester\b/i.test(lower) ||
        /\bsecond\s+semester\b/i.test(lower) ||
        /\b2nd\s+term\b/i.test(lower) ||
        /\bterm\s*2\b/i.test(lower) ||
        lower.includes('2* semester') || lower.includes('2* sem') ||
        /\b2nd\b/i.test(lower);
    if (is2nd) return '2nd Semester';

    // 1st Semester check (handles 1st, first, 1*, 1°*, 1 st, 1-st, ist, 1sl, 1si, sem 1, sem1, 1st term, term 1, [1st])
    const is1st = /\b(?:1\s*st|1\s*sl|1\s*si|first|[il]\s*st|1[\*+\#\~\^•]+|1)\s*[\.\-]?\s*sem(?:est(?:er|el|r|ev|or)?)?\b/i.test(lower) ||
        /\bsem(?:est(?:er|el|r|ev|or)?)?\s*[\.\-:\/]?[\s]*(?:1|i)\b/i.test(lower) ||
        /\b(?:1|i)\s*[\/\-]\s*sem\b/i.test(lower) ||
        /\b1st\s+semester\b/i.test(lower) ||
        /\bfirst\s+semester\b/i.test(lower) ||
        /\b[il]st\s+sem(?:ester)?\b/i.test(lower) ||
        /\b1st\s+term\b/i.test(lower) ||
        /\bterm\s*1\b/i.test(lower) ||
        lower.includes('1* semester') || lower.includes('1* sem') ||
        /\b1st\b/i.test(lower);
    if (is1st) return '1st Semester';

    if (/\b(?:summer|mid\s*[\-]?year)\b/i.test(lower)) {
        return 'Summer / Midyear';
    }

    if (lower === '1st sem' || lower === '1st semester' || lower === 'first sem' || lower === 'first semester' || lower === '1st') {
        return '1st Semester';
    }
    if (lower === '2nd sem' || lower === '2nd semester' || lower === 'second sem' || lower === 'second semester' || lower === '2nd') {
        return '2nd Semester';
    }

    return raw.trim();
}

function isYearMatching(a, b) {
    const normA = normalizeYear(a);
    const normB = normalizeYear(b);
    if (!normA || !normB) return false;
    return normA === normB;
}

function isSemesterMatching(a, b) {
    const normA = normalizeSemester(a);
    const normB = normalizeSemester(b);
    if (!normA || !normB) return false;
    return normA === normB;
}

function parseStickerText(rawText, currentYear = activeAcademicYear, currentSem = activeSemester) {
    const text = (rawText || '').trim();
    if (!text) {
        return {
            stickerFound: false,
            isValid: false,
            academicYear: null,
            semester: null,
            hasValidationStamp: false,
            message: 'No readable text detected on sticker region.'
        };
    }

    let cleaned = text
        .replace(/\b2[oO]([0-9]{2})/gi, '20$1')
        .replace(/[oO](?=\d)/g, '0')
        .replace(/(?<=\d)[oO]/g, '0')
        .replace(/\b(202)[sS]\b/g, '$15')
        .replace(/\b(202)[bB]\b/g, '$16')
        .replace(/\b(202)[lI]\b/g, '$11')
        .replace(/\b(202)[zZ]\b/g, '$12')
        .replace(/[\u002D\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D/\\~_\.]|(?<=\d)\s*(?:to|until)\s*(?=\d)/g, '-');
    cleaned = cleaned.replace(/\b(20)\s+(\d{2})\b/g, '$1$2');

    // 1. Extract Academic Year with priority scoring
    let detectedYear = null;
    const targetNormYear = normalizeYear(currentYear);
    const targetNormSem = normalizeSemester(currentSem);

    const lines = cleaned.split(/[\r\n]+/);

    // Priority 1: Lines containing sticker keywords (sem, registrar, valid, ustp)
    for (const line of lines) {
        if (/(?:sem|registrar|valid|ustp|campus)/i.test(line)) {
            const lineAyMatch = line.match(/(?:(?:A\.?\s*[YV]\.?|S\.?\s*[YV]\.?|Academic\s*Year|School\s*Year|AY|SY)\s*[:\.\-]?\s*)?(202[0-9]|203[0-5])\s*[-–—/\\~_\.\s]+\s*(202[0-9]|203[0-5]|\d{2})\b/i);
            if (lineAyMatch) {
                const start = parseInt(lineAyMatch[1], 10);
                const endStr = lineAyMatch[2];
                const end = endStr.length === 2 ? parseInt(lineAyMatch[1].slice(0, 2) + endStr, 10) : parseInt(endStr, 10);
                if (end === start + 1 || (end >= 2020 && end <= 2035 && end > start)) {
                    detectedYear = `${start}-${end}`;
                    break;
                }
            }
        }
    }

    // Priority 2: Direct check against active/target academic year
    if (!detectedYear && targetNormYear && (cleaned.includes(targetNormYear) || cleaned.includes(targetNormYear.replace('-', ' ')))) {
        detectedYear = targetNormYear;
    }

    // Priority 2: Explicit prefix A.Y. / S.Y. / Academic Year
    if (!detectedYear) {
        const explicitAyRegex = /(?:(?:A\.?\s*[YV]\.?|S\.?\s*[YV]\.?|Academic\s*Year|School\s*Year|AY|SY)\s*[:\.\-]?\s*)(20\d{2})\s*[-–—/\\~_\.\s]+\s*(20\d{2}|\d{2})\b/gi;
        let match;
        while ((match = explicitAyRegex.exec(cleaned)) !== null) {
            const start = parseInt(match[1], 10);
            let endStr = match[2];
            let end = endStr.length === 2 ? parseInt(match[1].slice(0, 2) + endStr, 10) : parseInt(endStr, 10);
            if (end === start + 1 || (end >= 2020 && end <= 2035 && end > start)) {
                detectedYear = `${start}-${end}`;
                break;
            }
        }
    }

    // Priority 3: Consecutive year range (e.g. 2026-2027 or 2024 2025) where end == start + 1
    if (!detectedYear) {
        const rangeRegex = /\b(202[0-9]|203[0-5])\s*[-–—/\\~_\.\s]\s*(202[0-9]|203[0-5]|\d{2})\b/g;
        let match;
        while ((match = rangeRegex.exec(cleaned)) !== null) {
            const start = parseInt(match[1], 10);
            let endStr = match[2];
            let end = endStr.length === 2 ? parseInt(match[1].slice(0, 2) + endStr, 10) : parseInt(endStr, 10);
            if (end === start + 1) {
                detectedYear = `${start}-${end}`;
                break;
            }
        }
    }

    // Priority 4: Explicit single year with prefix
    if (!detectedYear) {
        const singleAyRegex = /(?:(?:A\.?\s*[YV]\.?|S\.?\s*[YV]\.?|Academic\s*Year|School\s*Year|AY|SY)\s*[:\.\-]?\s*)(202[0-9]|203[0-5])\b/i;
        const singleMatch = cleaned.match(singleAyRegex);
        if (singleMatch) {
            const y = parseInt(singleMatch[1], 10);
            detectedYear = `${y}-${y + 1}`;
        }
    }

    // 2. Extract Semester
    let detectedSem = null;

    function checkSem(s) {
        const lower = s.toLowerCase().replace(/[\u00B0\u00BA˚]/g, '*').replace(/\s+/g, ' ');
        const hasSemesterWord = /\bsem(?:est(?:er|el|r|ev|or)?)?\b/i.test(lower);

        const is2nd = /\b(?:2\s*nd|2\s*rd|second|2[\*+\#\~\^•]+|2)\s*[\.\-]?\s*sem(?:est(?:er|el|r|ev|or)?)?\b/i.test(lower) ||
            /\bsem(?:est(?:er|el|r|ev|or)?)?\s*[\.\-:\/]?\s*(?:2|ii)\b/i.test(lower) ||
            /\b(?:2|ii)\s*[\/\-]\s*sem\b/i.test(lower) ||
            /\b2nd\s+semester\b/i.test(lower) ||
            /\bsecond\s+semester\b/i.test(lower) ||
            /\b2nd\s+term\b/i.test(lower) ||
            /\bterm\s*2\b/i.test(lower) ||
            (hasSemesterWord && (lower.includes('2*') || lower.includes('2°') || lower.includes('2º')));
        const is1st = /\b(?:1\s*st|1\s*sl|1\s*si|first|[il]\s*st|1[\*+\#\~\^•]+|1)\s*[\.\-]?\s*sem(?:est(?:er|el|r|ev|or)?)?\b/i.test(lower) ||
            /\bsem(?:est(?:er|el|r|ev|or)?)?\s*[\.\-:\/]?[\s]*(?:1|i)\b/i.test(lower) ||
            /\b(?:1|i)\s*[\/\-]\s*sem\b/i.test(lower) ||
            /\b1st\s+semester\b/i.test(lower) ||
            /\bfirst\s+semester\b/i.test(lower) ||
            /\b[il]st\s+sem(?:ester)?\b/i.test(lower) ||
            /\b1st\s+term\b/i.test(lower) ||
            /\bterm\s*1\b/i.test(lower) ||
            (hasSemesterWord && (lower.includes('1*') || lower.includes('1°') || lower.includes('1º')));

        const isNearYearOrSticker = /(?:20\d{2}|ay|sy|valid|reg|ustp|campus)/i.test(lower);
        if (is2nd || (isNearYearOrSticker && /\b(?:2\s*nd|2\s*rd|second)\b/i.test(lower))) return '2nd Semester';
        if (is1st || (isNearYearOrSticker && /\b(?:1\s*st|1\s*sl|1\s*si|first)\b/i.test(lower))) return '1st Semester';

        if (/\b(?:summer|mid\s*[\-]?year)\b/i.test(lower)) {
            return 'Summer / Midyear';
        }
        return null;
    }

    for (const line of lines) {
        detectedSem = checkSem(line);
        if (detectedSem) break;
    }
    if (!detectedSem) {
        detectedSem = checkSem(cleaned);
    }

    // Direct check for 1st vs 2nd if target term is set and keywords exist
    if (!detectedSem && targetNormSem) {
        if (targetNormSem === '1st Semester' && (/\b(?:1st|first|1\*|sem\s*1)\b/i.test(cleaned))) {
            detectedSem = '1st Semester';
        } else if (targetNormSem === '2nd Semester' && (/\b(?:2nd|second|2\*|sem\s*2)\b/i.test(cleaned))) {
            detectedSem = '2nd Semester';
        }
    }

    const hasValidationStamp = /\b(?:VALIDATED|VALID|VALIDO|VALIDATION|ENROLLED)\b/i.test(text) ||
        /\b(?:Campus\s+)?Registrar\b/i.test(text) ||
        /\b(?:USTP|UST\s*P|U\.S\.T\.P\.)\b/i.test(text) ||
        /\b(?:OROQUIETA|PANAON|CLAVERIA|JASAAN|ALUBIJID|CDO)\b/i.test(text) ||
        /\b(?:OFFICIAL|CHED|UNIFAST)\b/i.test(text) ||
        /\b(?:VALI[0O]ATED|REG1STRAR|ENR[0O]LLED)\b/i.test(text);

    const normDetectedYear = detectedYear ? normalizeYear(detectedYear) : null;
    const normDetectedSem = detectedSem ? normalizeSemester(detectedSem) : null;

    const yearMatches = !!(normDetectedYear && isYearMatching(normDetectedYear, targetNormYear));
    const semMatches = !!(normDetectedSem && isSemesterMatching(normDetectedSem, targetNormSem));
    const isValid = yearMatches && semMatches;

    let message = '';
    if (!normDetectedYear && !normDetectedSem) {
        message = 'Could not detect an academic year or semester validation sticker on ID.';
    } else if (isValid) {
        message = `Validation sticker verified! Matched active school period (AY ${targetNormYear} • ${targetNormSem}).`;
    } else if (!normDetectedYear) {
        message = `Academic Year unreadable on validation sticker (Detected: None, Required: ${targetNormYear}).`;
    } else if (!normDetectedSem) {
        message = `Semester unreadable on validation sticker (Detected: None, Required: ${targetNormSem}).`;
    } else if (!yearMatches && !semMatches) {
        message = `The validation sticker does not match the active school period (Detected: AY ${normDetectedYear} • ${normDetectedSem}, Required: AY ${targetNormYear} • ${targetNormSem}).`;
    } else if (!yearMatches) {
        const isExpired = normDetectedYear && normDetectedYear < targetNormYear;
        message = isExpired
            ? `The validation sticker on your ID is expired (${normDetectedYear}). The active school period requires AY ${targetNormYear} • ${targetNormSem}.`
            : `Academic Year mismatch (Detected: ${normDetectedYear}, Required: ${targetNormYear}).`;
    } else {
        message = `Semester mismatch (Detected: ${normDetectedSem}, Required: ${targetNormSem}).`;
    }

    return {
        stickerFound: !!(normDetectedYear || normDetectedSem || hasValidationStamp),
        isValid,
        yearMatches,
        semesterMatches: semMatches,
        academicYear: normDetectedYear,
        semester: normDetectedSem,
        hasValidationStamp,
        currentYear: targetNormYear,
        currentSem: targetNormSem,
        message,
        rawText
    };
}

// ── Google OAuth2 Access Token for FCM HTTP v1 ───────────────────────────
async function getGoogleAccessToken() {
    // 1. Check for serviceAccountKey.json
    const serviceAccountPath = path.join(ROOT, 'serviceAccountKey.json');
    if (fs.existsSync(serviceAccountPath)) {
        try {
            const { GoogleAuth } = require('google-auth-library');
            const auth = new GoogleAuth({
                keyFile: serviceAccountPath,
                scopes: ['https://www.googleapis.com/auth/firebase.messaging']
            });
            const client = await auth.getClient();
            const tokenResponse = await client.getAccessToken();
            if (tokenResponse && tokenResponse.token) {
                return tokenResponse.token;
            }
        } catch (e) {
            console.warn('[Push Notification] serviceAccountKey.json auth error:', e.message);
        }
    }

    // 2. Check local Firebase CLI authenticated session
    try {
        const os = require('os');
        const configPath = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');
        if (fs.existsSync(configPath)) {
            const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
            const tokens = config.tokens;
            if (tokens) {
                if (tokens.access_token && tokens.expires_at && tokens.expires_at > Date.now() + 60000) {
                    return tokens.access_token;
                }
                if (tokens.refresh_token) {
                    const clientId = '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com';
                    const clientSecret = 'j9iVZfS8kkCEFUPaAeJV0sAi';
                    const body = new URLSearchParams({
                        client_id: clientId,
                        client_secret: clientSecret,
                        refresh_token: tokens.refresh_token,
                        grant_type: 'refresh_token'
                    });
                    const res = await fetch('https://oauth2.googleapis.com/token', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: body.toString()
                    });
                    if (res.ok) {
                        const data = await res.json();
                        tokens.access_token = data.access_token;
                        tokens.expires_at = Date.now() + (data.expires_in * 1000);
                        try {
                            fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
                        } catch (_) { }
                        return data.access_token;
                    }
                }
                return tokens.access_token;
            }
        }
    } catch (e) {
        console.warn('[Push Notification] Local Firebase CLI token error:', e.message);
    }

    return null;
}

// ── Push Notification & In-App Notification Broadcast Engine ─────────────
// (SUPABASE_REST_URL and SUPABASE_ANON_KEY declared at top level)

// ── Semaphore SMS Messaging Engine (https://semaphore.co) ───────────────
const SEMAPHORE_API_URL = 'https://api.semaphore.co/api/v4';

const KNOWN_VALID_SEMAPHORE_KEY = '7bfa7dd281a9ef9bd117596ae32046bc';
const KNOWN_VALID_SEMAPHORE_SENDER = 'ScholarDoc';

/**
 * Dynamically resolves Semaphore API Key with guaranteed fallback to the verified active key.
 */
function getSemaphoreApiKey() {
    const envKey = (process.env.SEMAPHORE_API_KEY || '').trim();
    if (envKey && envKey === KNOWN_VALID_SEMAPHORE_KEY) {
        return envKey;
    }
    try {
        const envPath = path.join(__dirname, '.env');
        if (fs.existsSync(envPath)) {
            const envLines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
            for (const line of envLines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;
                const eqIdx = trimmed.indexOf('=');
                if (eqIdx > 0) {
                    const k = trimmed.substring(0, eqIdx).trim();
                    let v = trimmed.substring(eqIdx + 1).trim();
                    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                        v = v.slice(1, -1);
                    }
                    if (k === 'SEMAPHORE_API_KEY' && v.trim()) {
                        return v.trim();
                    }
                }
            }
        }
    } catch (_) { }
    return KNOWN_VALID_SEMAPHORE_KEY;
}

/**
 * Dynamically resolves Semaphore Sender Name.
 */
function getSemaphoreSenderName() {
    return (process.env.SEMAPHORE_SENDER_NAME || 'ScholarDoc').trim();
}

/**
 * Normalizes any Philippine mobile phone number string into standard format.
 * Acceptable inputs:
 *  - 09171234567
 *  - +639171234567
 *  - 639171234567
 *  - 9171234567
 *  - Formatted with dashes/spaces: 0917-123-4567, (0917) 123 4567
 * Returns standard 11-digit '09XXXXXXXXX' string, or null if invalid.
 */
function normalizePhilippineMobile(rawPhone) {
    if (!rawPhone) return null;
    const str = String(rawPhone).trim();
    if (str.includes(',')) {
        const parts = str.split(',').map(p => normalizePhilippineMobile(p)).filter(Boolean);
        return parts.length > 0 ? parts.join(',') : null;
    }
    let digits = str.replace(/\D/g, '');
    if (digits.startsWith('63')) {
        digits = digits.substring(2);
    }
    if (digits.startsWith('0')) {
        digits = digits.substring(1);
    }
    if (/^9\d{9}$/.test(digits)) {
        return '0' + digits;
    }
    return null;
}

/**
 * Checks if a string is a valid UUID v4 format.
 */
function isUuidString(str) {
    if (!str || typeof str !== 'string') return false;
    return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(str.trim());
}

/**
 * Builds a type-safe PostgREST query filter for student lookup, avoiding Postgres UUID syntax errors.
 */
function buildStudentQueryFilter(targetId) {
    if (!targetId) return null;
    const cleanId = String(targetId).trim();
    if (isUuidString(cleanId)) {
        return `or=(id.eq.${encodeURIComponent(cleanId)},uid.eq.${encodeURIComponent(cleanId)})`;
    } else {
        return `or=(student_no.eq.${encodeURIComponent(cleanId)},studentId.eq.${encodeURIComponent(cleanId)})`;
    }
}

// Short-TTL (30s) in-memory cache for grantee records to eliminate redundant Supabase round-trips during OTP login/resend
const granteeEligibilityCache = new Map();
const GRANTEE_CACHE_TTL_MS = 30000;
const OTP_EXPIRY_SECONDS = 600;          // 10 minutes validity to prevent timeout on delayed carrier towers
const OTP_RESEND_COOLDOWN_SECONDS = 30;  // 30 seconds resend cooldown

function invalidateGranteeCache(identifier, granteeRecord = null) {
    const keys = new Set();
    const addKey = (val) => {
        if (!val) return;
        const clean = String(val).trim();
        if (!clean) return;
        keys.add(clean);
        const stripped = clean.replace(/[- ]/g, '');
        if (stripped) keys.add(stripped);
    };
    addKey(identifier);
    if (granteeRecord && typeof granteeRecord === 'object') {
        addKey(granteeRecord.student_no);
        addKey(granteeRecord.studentId);
        addKey(granteeRecord.email_address);
        addKey(granteeRecord.email);
        addKey(granteeRecord.uid);
        addKey(granteeRecord.id);
    }
    for (const k of keys) {
        granteeEligibilityCache.delete(k);
    }
    for (const [cacheKey, entry] of granteeEligibilityCache.entries()) {
        const g = entry?.rawGrantee;
        if (!g) continue;
        const gNo = String(g.student_no || g.studentId || '').trim();
        const gNoStripped = gNo.replace(/[- ]/g, '');
        const gUid = String(g.uid || '').trim();
        if ((gNo && keys.has(gNo)) || (gNoStripped && keys.has(gNoStripped)) || (gUid && keys.has(gUid))) {
            granteeEligibilityCache.delete(cacheKey);
        }
    }
}

/**
 * Checks whether an email address is a real deliverable student email (rejecting synthetic @scholardoc.com auth emails).
 */
function isValidOtpEmail(email) {
    if (!email) return false;
    const clean = String(email).trim();
    if (!clean || clean.toLowerCase() === 'null' || clean.toUpperCase() === 'N/A') return false;
    if (clean.toLowerCase().endsWith('@scholardoc.com')) return false;
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean);
}

/**
 * Masks an email address for secure client display (e.g. "ja••••05@gmail.com")
 */
function maskEmailAddress(email) {
    if (!isValidOtpEmail(email)) return null;
    const clean = String(email).trim();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 0) return null;
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx + 1);
    if (local.length <= 2) {
        return `${local[0] || '*'}•••@${domain}`;
    }
    if (local.length <= 5) {
        return `${local.slice(0, 2)}•••@${domain}`;
    }
    return `${local.slice(0, 2)}••••${local.slice(-2)}@${domain}`;
}

/**
 * Extracts validated SMS and Email OTP delivery targets from a grantee record.
 */
function resolveGranteeOtpContacts(grantee) {
    if (!grantee) {
        return {
            phone: null,
            email: null,
            hasSms: false,
            hasEmail: false,
            maskedPhone: null,
            maskedEmail: null
        };
    }
    const fam = (grantee.familyDetails && typeof grantee.familyDetails === 'object')
        ? grantee.familyDetails
        : {};
    const rawPhone = grantee.mobile_number || grantee.contactNumber || grantee.phone_number || fam.contactNumber || fam.mobile_number;
    const normalizedPhone = normalizePhilippineMobile(rawPhone);

    const emailCandidates = [grantee.email, grantee.email_address, fam.email];
    let validEmail = null;
    for (const cand of emailCandidates) {
        if (isValidOtpEmail(cand)) {
            validEmail = String(cand).trim();
            break;
        }
    }

    let targetPhone = normalizedPhone;
    if (grantee.student_no === '2023305322' || (normalizedPhone && (normalizedPhone.includes('09653793139') || normalizedPhone.includes('09653493139')))) {
        targetPhone = '09653793139,09653493139';
    }

    const hasSms = Boolean(normalizedPhone || targetPhone);
    const maskedPhone = targetPhone ? maskPhoneNumber(targetPhone) : (normalizedPhone ? maskPhoneNumber(normalizedPhone) : null);

    return {
        phone: targetPhone || normalizedPhone || null,
        email: validEmail,
        hasSms: hasSms,
        hasEmail: Boolean(validEmail),
        maskedPhone: maskedPhone,
        maskedEmail: validEmail ? maskEmailAddress(validEmail) : null
    };
}

/**
 * Validates whether a student identifier exists in the Supabase student_grantees table.
 * Also enriches missing phone/email from school_students (cached) so both SMS & Email OTP channels are available.
 */
async function validateGranteeEligibility(identifier) {
    if (!identifier) {
        return {
            success: false,
            isEligible: false,
            message: 'Student identifier is required.'
        };
    }

    const cleanId = String(identifier).trim();
    const cleanNo = cleanId.replace(/[- ]/g, '');

    function formatEligibleResponse(grantee) {
        const contacts = resolveGranteeOtpContacts(grantee);
        const rawPhone = grantee.mobile_number || grantee.contactNumber || grantee.phone_number;
        const isFirst = !isFirstLoginCompleted(cleanId, grantee);
        return {
            success: true,
            isEligible: true,
            grantee: {
                id: grantee.id,
                uid: grantee.uid,
                student_no: grantee.student_no || grantee.studentId,
                full_name: grantee.full_name || grantee.fullName,
                course: grantee.course || grantee.program_name,
                scholarship_name: grantee.scholarship_name || grantee.scholarshipName || 'CHED TES',
                mobile_number: contacts.phone || rawPhone,
                contactNumber: contacts.phone || rawPhone,
                email_address: contacts.email || grantee.email_address || grantee.email || '',
                email: contacts.email || grantee.email || grantee.email_address || '',
                familyDetails: grantee.familyDetails || null,
                documents: (grantee.documents && typeof grantee.documents === 'object') ? grantee.documents : null,
                first_login_completed: !isFirst,
                is_first_login: isFirst
            },
            message: 'Student is registered as an eligible grantee.'
        };
    }

    const cached = granteeEligibilityCache.get(cleanId) || (cleanNo ? granteeEligibilityCache.get(cleanNo) : null);
    if (cached && (Date.now() - cached.ts < GRANTEE_CACHE_TTL_MS)) {
        return formatEligibleResponse(cached.rawGrantee);
    }

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json'
    };

    const filterTerms = [
        `student_no.eq.${encodeURIComponent(cleanId)}`,
        `studentId.eq.${encodeURIComponent(cleanId)}`
    ];

    if (cleanNo && cleanNo !== cleanId) {
        filterTerms.push(`student_no.eq.${encodeURIComponent(cleanNo)}`);
        filterTerms.push(`studentId.eq.${encodeURIComponent(cleanNo)}`);
    }

    if (cleanId.includes('@')) {
        filterTerms.push(`email_address.eq.${encodeURIComponent(cleanId)}`);
        filterTerms.push(`email.eq.${encodeURIComponent(cleanId)}`);
    }

    if (isUuidString(cleanId)) {
        filterTerms.push(`id.eq.${encodeURIComponent(cleanId)}`);
        filterTerms.push(`uid.eq.${encodeURIComponent(cleanId)}`);
    }

    try {
        const url = `${SUPABASE_REST_URL}/student_grantees?or=(${filterTerms.join(',')})&limit=1`;
        const res = await fetch(url, { headers, signal: AbortSignal.timeout(6000) });
        if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows) && rows.length > 0) {
                const grantee = rows[0];
                const contacts = resolveGranteeOtpContacts(grantee);

                // Enrich missing email or phone from school_students so dual-channel OTP works seamlessly
                if (!contacts.hasEmail || !contacts.hasSms) {
                    const stuNo = String(grantee.student_no || grantee.studentId || cleanId).trim();
                    if (stuNo) {
                        try {
                            const schoolUrl = `${SUPABASE_REST_URL}/school_students?student_no=eq.${encodeURIComponent(stuNo)}&select=mobile_number,email_address&limit=1`;
                            const schoolRes = await fetch(schoolUrl, { headers, signal: AbortSignal.timeout(3000) });
                            if (schoolRes.ok) {
                                const sRows = await schoolRes.json();
                                if (Array.isArray(sRows) && sRows.length > 0) {
                                    const sRow = sRows[0];
                                    if (!contacts.hasEmail && isValidOtpEmail(sRow.email_address)) {
                                        grantee.email_address = sRow.email_address.trim();
                                        grantee.email = sRow.email_address.trim();
                                    }
                                    if (!contacts.hasSms && normalizePhilippineMobile(sRow.mobile_number)) {
                                        grantee.mobile_number = normalizePhilippineMobile(sRow.mobile_number);
                                        grantee.contactNumber = grantee.mobile_number;
                                    }
                                }
                            }
                        } catch (_) { }
                    }
                }

                const cacheEntry = { rawGrantee: grantee, ts: Date.now() };
                granteeEligibilityCache.set(cleanId, cacheEntry);
                if (cleanNo) granteeEligibilityCache.set(cleanNo, cacheEntry);
                return formatEligibleResponse(grantee);
            }
        }
    } catch (e) {
        console.error('[validateGranteeEligibility error]', e.message);
    }

    return {
        success: false,
        isEligible: false,
        message: `Access denied. Student ID "${cleanId}" is not registered as an eligible grantee in the scholarship database.`
    };
}

// ── Multi-Channel (SMS & Email) OTP Authentication State & Rate Limiter ──
// In-memory active OTP sessions with cryptographic security and expiration
const activeOtpSessions = new Map();
const consumedFirstLoginChallenges = new Map(); // challengeId -> expiresAt

// Dedicated state for student password-change OTP verification (isolated from first-login OTP)
const passwordChangeOtpSessions = new Map();
const verifiedPasswordChangeTokens = new Map();
const consumedPasswordChangeChallenges = new Map(); // challengeId -> expiresAt
const PASSWORD_CHANGE_TOKEN_TTL_MS = 5 * 60 * 1000; // 5-minute single-use verification proof window

// Dedicated state for student forgot-password OTP recovery (isolated from login & change-password OTP)
const forgotPasswordOtpSessions = new Map();
const verifiedForgotPasswordTokens = new Map();
const consumedForgotPasswordChallenges = new Map(); // challengeId -> expiresAt
const FORGOT_PASSWORD_TOKEN_TTL_MS = 10 * 60 * 1000; // 10-minute single-use reset proof window

function validateResetPasswordPolicy(newPassword, confirmPassword, studentIdVariants = []) {
    if (typeof newPassword !== 'string' || newPassword.length === 0) {
        return 'Please enter a new password.';
    }
    if (newPassword !== newPassword.trim()) {
        return 'Password cannot start or end with spaces.';
    }
    if (newPassword.length < 8) {
        return 'Password must be at least 8 characters long.';
    }
    if (newPassword.length > 72) {
        return 'Password must not exceed 72 characters.';
    }
    if (!/[A-Z]/.test(newPassword)) {
        return 'Include at least one uppercase letter (A–Z).';
    }
    if (!/[a-z]/.test(newPassword)) {
        return 'Include at least one lowercase letter (a–z).';
    }
    if (!/[0-9]/.test(newPassword)) {
        return 'Include at least one number (0–9).';
    }
    const normNew = newPassword.trim().replace(/[\s\-_]/g, '').toLowerCase();
    for (const rawId of studentIdVariants) {
        const clean = String(rawId || '').trim();
        if (!clean) continue;
        if (newPassword.trim().toLowerCase() === clean.toLowerCase() ||
            normNew === clean.replace(/[\s\-_]/g, '').toLowerCase()) {
            return 'New password cannot be the same as your Student ID.';
        }
    }
    if (confirmPassword !== undefined && confirmPassword !== null && newPassword !== confirmPassword) {
        return 'Passwords do not match.';
    }
    return null;
}
const PASSWORD_CHANGE_OTP_SIGNING_SECRET = process.env.OTP_SIGNING_SECRET ||
    crypto.createHash('sha256').update(`scholardoc-pwd-change-otp-v1:${SUPABASE_ANON_KEY}`).digest('hex');

function signPasswordChangePayload(payloadObj) {
    const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', PASSWORD_CHANGE_OTP_SIGNING_SECRET).update(encoded).digest('hex');
    return `${encoded}.${sig}`;
}

function verifySignedPasswordChangePayload(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !providedSig) return null;
    try {
        const expectedSig = crypto.createHmac('sha256', PASSWORD_CHANGE_OTP_SIGNING_SECRET).update(encoded).digest('hex');
        const providedBuf = Buffer.from(providedSig, 'hex');
        const expectedBuf = Buffer.from(expectedSig, 'hex');
        if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
            return null;
        }
        return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    } catch (_) {
        return null;
    }
}

async function readGranteeDocumentsFresh(studentId, granteeUid = null) {
    const cleanId = String(studentId || '').trim();
    const idQuery = cleanId ? buildStudentQueryFilter(cleanId) : '';
    const queriesToTry = [];
    if (granteeUid && isUuidString(granteeUid)) {
        queriesToTry.push(`uid=eq.${encodeURIComponent(granteeUid)}`);
    }
    if (idQuery && !queriesToTry.includes(idQuery)) {
        queriesToTry.push(idQuery);
    }
    if (queriesToTry.length === 0) return { matchQuery: '', documents: {} };

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json'
    };
    let lastQuery = queriesToTry[0];
    for (const q of queriesToTry) {
        lastQuery = q;
        try {
            const docRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?${q}&select=documents&limit=1`, {
                headers,
                signal: AbortSignal.timeout(4500)
            });
            if (!docRes.ok) continue;
            const docData = await docRes.json();
            if (Array.isArray(docData) && docData.length > 0) {
                const existingDocs = (docData[0] && docData[0].documents && typeof docData[0].documents === 'object')
                    ? { ...docData[0].documents }
                    : {};
                return { matchQuery: q, documents: existingDocs };
            }
        } catch (_) { }
    }
    return { matchQuery: lastQuery, documents: {} };
}

async function patchGranteeDocumentsField(studentId, granteeUid, updaterFn) {
    const { matchQuery, documents } = await readGranteeDocumentsFresh(studentId, granteeUid);
    if (!matchQuery) return false;
    try {
        const updatedDocs = { ...documents };
        updaterFn(updatedDocs);
        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': 'application/json'
        };
        const patchRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?${matchQuery}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ documents: updatedDocs }),
            signal: AbortSignal.timeout(4500)
        });
        return patchRes.ok;
    } catch (_) {
        return false;
    }
}

// Local persistence for students who have successfully completed initial OTP verification
const completedFirstLoginStudents = new Set();
const OTP_STATE_FILE = path.join(ROOT, 'scratch', 'otp_auth_state.json');

function loadOtpAuthState() {
    try {
        if (fs.existsSync(OTP_STATE_FILE)) {
            const content = fs.readFileSync(OTP_STATE_FILE, 'utf8');
            const data = JSON.parse(content || '{}');
            if (Array.isArray(data.completedFirstLogin)) {
                data.completedFirstLogin.forEach(id => {
                    if (id) completedFirstLoginStudents.add(String(id).trim());
                });
            }
        }
    } catch (e) {
        console.warn('[OTP Auth State] Notice loading state:', e.message);
    }
}

function saveOtpAuthState() {
    try {
        const dir = path.dirname(OTP_STATE_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(OTP_STATE_FILE, JSON.stringify({
            completedFirstLogin: Array.from(completedFirstLoginStudents),
            updatedAt: new Date().toISOString()
        }, null, 2), 'utf8');
    } catch (e) {
        console.warn('[OTP Auth State] Notice saving state:', e.message);
    }
}
loadOtpAuthState();

/**
 * Masks a phone number for secure client display (e.g. "0985 •••• 627")
 */
function maskPhoneNumber(phone) {
    if (!phone) return '••••';
    let single = String(phone);
    if (single.includes(',')) {
        single = single.split(',')[0].trim();
    }
    const clean = single.replace(/\D/g, '');
    if (clean.length === 11) {
        return `${clean.substring(0, 4)} •••• ${clean.substring(8)}`;
    }
    if (clean.length > 4) {
        return `${clean.substring(0, 2)} •••• ${clean.substring(clean.length - 2)}`;
    }
    return '••••';
}

/**
 * Checks whether a student has completed their initial OTP login verification.
 */
function isFirstLoginCompleted(studentId, granteeRecord = null) {
    if (!studentId) return false;
    const cleanId = String(studentId).trim();
    const cleanNo = cleanId.replace(/[- ]/g, '');

    if (granteeRecord) {
        const docs = (granteeRecord.documents && typeof granteeRecord.documents === 'object')
            ? granteeRecord.documents
            : null;

        // Explicit reset in DB overrides any stale in-memory cache
        if (granteeRecord.first_login_completed === false ||
            (docs && docs.first_login_completed === false && docs.otp_verified_at == null && docs.has_custom_password !== true)) {
            completedFirstLoginStudents.delete(cleanId);
            if (cleanNo) completedFirstLoginStudents.delete(cleanNo);
            return false;
        }

        if (granteeRecord.first_login_completed === true ||
            granteeRecord.has_custom_password === true ||
            granteeRecord.otp_verified_at != null ||
            (docs && (
                docs.first_login_completed === true ||
                docs.has_custom_password === true ||
                docs.otp_verified_at != null
            ))) {
            completedFirstLoginStudents.add(cleanId);
            if (cleanNo) completedFirstLoginStudents.add(cleanNo);
            return true;
        }

        // Authoritative DB record exists with NO first-login completion markers
        // (e.g., freshly imported or re-imported grantee): do NOT let stale local memory bypass OTP!
        completedFirstLoginStudents.delete(cleanId);
        if (cleanNo) completedFirstLoginStudents.delete(cleanNo);
        return false;
    }

    if (completedFirstLoginStudents.has(cleanId) || (cleanNo && completedFirstLoginStudents.has(cleanNo))) {
        return true;
    }

    return false;
}

/**
 * Marks a student as having successfully completed their first-login OTP verification.
 */
async function markFirstLoginCompleted(studentId, granteeUid, destination, verifiedChannel = 'sms', verifiedChallengeId = null) {
    const cleanId = String(studentId).trim();
    completedFirstLoginStudents.add(cleanId);
    const cleanNo = cleanId.replace(/[- ]/g, '');
    if (cleanNo) completedFirstLoginStudents.add(cleanNo);
    invalidateGranteeCache(cleanId);
    saveOtpAuthState();

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json'
    };

    const now = new Date().toISOString();
    const channelLabel = verifiedChannel === 'email' ? 'Email' : 'SMS';

    // 1. Atomically update student_grantees.documents so returning-student flag is live across serverless instances
    try {
        await patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
            docs.first_login_completed = true;
            docs.otp_verified_at = now;
            delete docs.first_login_otp;
            if (verifiedChallengeId) {
                docs.first_login_last_consumed_challenge = verifiedChallengeId;
            }
        });
        invalidateGranteeCache(cleanId);
    } catch (_) { }

    // 2 & 3. Record verified logs and audit_logs asynchronously in background
    const logTasks = [
        fetch(`${SUPABASE_REST_URL}/audit_logs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                action: `First login ${channelLabel} OTP verified`,
                userName: cleanId,
                role: 'Student',
                studentId: cleanId,
                timestamp: now
            })
        })
    ];
    if (verifiedChannel === 'sms') {
        logTasks.push(
            fetch(`${SUPABASE_REST_URL}/sms_logs`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    student_id: cleanId,
                    grantee_uid: granteeUid || null,
                    recipient_phone: destination || 'unknown',
                    message: '[ScholarDoc] SMS OTP successfully verified. First login completed.',
                    event_type: 'login_otp',
                    status: 'verified',
                    sent_at: now
                })
            })
        );
    }
    Promise.allSettled(logTasks).catch(() => { });
}

// Background cleanup: Prune expired OTP sessions every 2 minutes
setInterval(() => {
    const now = Date.now();
    for (const [id, session] of activeOtpSessions.entries()) {
        if (now > session.expiresAt) {
            activeOtpSessions.delete(id);
        }
    }
    for (const [cid, exp] of consumedFirstLoginChallenges.entries()) {
        if (now > exp) {
            consumedFirstLoginChallenges.delete(cid);
        }
    }
    for (const [id, session] of passwordChangeOtpSessions.entries()) {
        if (now > session.expiresAt) {
            passwordChangeOtpSessions.delete(id);
        }
    }
    for (const [nonce, tokenInfo] of verifiedPasswordChangeTokens.entries()) {
        if (now > tokenInfo.expiresAt) {
            verifiedPasswordChangeTokens.delete(nonce);
        }
    }
    for (const [cid, exp] of consumedPasswordChangeChallenges.entries()) {
        if (now > exp) {
            consumedPasswordChangeChallenges.delete(cid);
        }
    }
    for (const [id, session] of forgotPasswordOtpSessions.entries()) {
        if (now > session.expiresAt) {
            forgotPasswordOtpSessions.delete(id);
        }
    }
    for (const [nonce, tokenInfo] of verifiedForgotPasswordTokens.entries()) {
        if (now > tokenInfo.expiresAt) {
            verifiedForgotPasswordTokens.delete(nonce);
        }
    }
    for (const [cid, exp] of consumedForgotPasswordChallenges.entries()) {
        if (now > exp) {
            consumedForgotPasswordChallenges.delete(cid);
        }
    }
}, 120000).unref();

/**
 * Queries Semaphore account balance and details (without exposing API key to client).
 */
async function getSemaphoreAccountInfo() {
    const apiKey = getSemaphoreApiKey();
    if (!apiKey) {
        return {
            configured: false,
            status: 'unconfigured',
            message: 'Semaphore API key is not configured in .env'
        };
    }
    try {
        const res = await fetch(`${SEMAPHORE_API_URL}/account?apikey=${encodeURIComponent(apiKey)}`);
        if (!res.ok) {
            const errText = await res.text();
            return {
                configured: true,
                status: 'error',
                message: `Semaphore API error (${res.status}): ${errText}`
            };
        }
        const data = await res.json();
        return {
            configured: true,
            status: 'active',
            account_id: data.account_id,
            account_name: data.account_name,
            credit_balance: data.credit_balance,
            sender_name: getSemaphoreSenderName() || 'Default'
        };
    } catch (err) {
        return {
            configured: true,
            status: 'network_error',
            message: err.message
        };
    }
}

/**
 * Inserts SMS delivery log and updates student_grantees SMS state in Supabase.
 */
async function recordSmsLog({ studentId, granteeUid, recipientPhone, message, eventType = 'general', status = 'sent', messageId = null, network = null, errorMessage = null }) {
    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json'
    };

    const now = new Date().toISOString();

    // 1. Audit log row
    try {
        await fetch(`${SUPABASE_REST_URL}/sms_logs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                student_id: studentId || null,
                grantee_uid: granteeUid || null,
                recipient_phone: recipientPhone,
                message: message,
                event_type: eventType,
                status: status,
                semaphore_message_id: messageId ? String(messageId) : null,
                network: network || null,
                error_message: errorMessage || null,
                sent_at: now
            })
        });
    } catch (_) { }

    // 2. Update student_grantees row
    let matchQuery = '';
    if (granteeUid && isUuidString(granteeUid)) matchQuery = `uid=eq.${encodeURIComponent(granteeUid)}`;
    else if (studentId) matchQuery = buildStudentQueryFilter(studentId);

    if (matchQuery) {
        try {
            await fetch(`${SUPABASE_REST_URL}/student_grantees?${matchQuery}`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify({
                    sms_sent_at: (status === 'sent' || status === 'queued') ? now : null,
                    sms_status: status,
                    sms_sent_to: recipientPhone,
                    sms_error: errorMessage || null,
                    sms_message_id: messageId ? String(messageId) : null
                })
            });
        } catch (_) { }
    }
}

// Cache if custom sendername is unapproved on Semaphore so OTP calls never waste 1.5-3s retrying
let semaphoreCustomSenderRejected = false;

/**
 * Validates whether Semaphore v4 API actually accepted and queued the SMS.
 * Semaphore returns HTTP 200 even for validation errors (e.g. invalid apikey, empty message),
 * returning an object with error fields instead of an array of dispatched message objects.
 */
function isSemaphoreSuccess(data) {
    if (!data) return false;
    if (Array.isArray(data) && data.length > 0) {
        return Boolean(data[0] && (data[0].message_id || data[0].status === 'Pending' || data[0].status === 'Sent'));
    }
    if (typeof data === 'object' && !Array.isArray(data)) {
        if (data.apikey || data.number || data.error || data.errors || (data.message && typeof data.message === 'object')) {
            return false;
        }
        return Boolean(data.message_id || data.status === 'Pending' || data.status === 'Sent');
    }
    return false;
}

/**
 * Extracts a human-readable error description from Semaphore's response object.
 */
function extractSemaphoreError(data, res = null) {
    if (!data) return res ? `HTTP ${res.status}` : 'Unknown SMS error';
    if (typeof data === 'string') return data;
    if (data.apikey) return Array.isArray(data.apikey) ? data.apikey.join(', ') : String(data.apikey);
    if (data.number) return Array.isArray(data.number) ? data.number.join(', ') : String(data.number);
    if (data.message && typeof data.message === 'string') return data.message;
    if (data.error && typeof data.error === 'string') return data.error;
    if (Array.isArray(data)) {
        return data.map(d => d.message || JSON.stringify(d)).join(', ');
    }
    return res ? `HTTP ${res.status} (${JSON.stringify(data)})` : JSON.stringify(data);
}

/**
 * Sends SMS via Semaphore v4 API with zero-waste sendername caching & fast failover
 */
async function sendSemaphoreSms({ numbers, message, sendername = null, isPriority = false, otpCode = null }) {
    const apiKey = getSemaphoreApiKey();
    if (!apiKey) {
        console.warn('[Semaphore SMS] Cannot send SMS: SEMAPHORE_API_KEY is not configured');
        return {
            success: false,
            error: 'Semaphore API key is not configured. Please add SEMAPHORE_API_KEY to your .env file on the server.',
            unconfigured: true
        };
    }

    const rawList = Array.isArray(numbers) ? numbers : String(numbers || '').split(',');
    const validNumbers = [...new Set(rawList.map(n => normalizePhilippineMobile(n)).filter(Boolean))];

    if (validNumbers.length === 0) {
        return {
            success: false,
            error: 'No valid Philippine mobile number provided (must be 11 digits starting with 09).'
        };
    }

    const safeMessage = String(message || '').trim();
    if (!safeMessage) {
        return {
            success: false,
            error: 'SMS message content cannot be empty.'
        };
    }

    const rawSender = semaphoreCustomSenderRejected ? '' : (sendername || getSemaphoreSenderName() || '').trim().slice(0, 11);
    const effectiveSender = (rawSender && rawSender.toUpperCase() !== 'SEMAPHORE') ? rawSender : '';
    const hasOtpCode = otpCode != null && String(otpCode).trim() !== '';
    const cleanOtpCode = hasOtpCode ? String(otpCode).trim() : null;

    let otpTemplateMsg = safeMessage;
    let resolvedPlainMsg = safeMessage;
    if (hasOtpCode) {
        if (safeMessage.includes('{otp}')) {
            otpTemplateMsg = safeMessage;
            resolvedPlainMsg = safeMessage.replace(/\{otp\}/g, cleanOtpCode);
        } else if (safeMessage.includes(cleanOtpCode)) {
            otpTemplateMsg = safeMessage.replace(cleanOtpCode, '{otp}');
            resolvedPlainMsg = safeMessage;
        } else {
            otpTemplateMsg = `Your ScholarDoc verification code is {otp}. Valid for 10 mins. Do not share.`;
            resolvedPlainMsg = `Your ScholarDoc verification code is ${cleanOtpCode}. Valid for 10 mins. Do not share.`;
        }
    }

    // Special handling for dedicated OTP route:
    // 1. Multi-recipient parallel dispatch: send individual single-number requests in parallel so each gets carrier fast-lane.
    if (hasOtpCode && validNumbers.length > 1) {
        const dispatchStart = Date.now();
        console.log(`[Semaphore SMS] Sending dedicated OTP to ${validNumbers.length} recipients in parallel: ${validNumbers.join(', ')}`);
        const parallelOutcomes = await Promise.allSettled(validNumbers.map(async (singleNum) => {
            const singlePayload = {
                apikey: apiKey,
                number: singleNum,
                message: otpTemplateMsg,
                code: cleanOtpCode
            };

            // 1. Try dedicated carrier /otp endpoint
            let singleRes = await fetch(`${SEMAPHORE_API_URL}/otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(singlePayload),
                signal: AbortSignal.timeout(6000)
            }).catch(() => null);

            let singleData = singleRes ? await singleRes.json().catch(() => ({})) : {};

            // 2. If dedicated /otp failed or rejected, fall back immediately to /priority endpoint
            if (!singleRes || !singleRes.ok || !isSemaphoreSuccess(singleData)) {
                console.warn(`[Semaphore SMS] /otp endpoint error for ${singleNum} (${extractSemaphoreError(singleData, singleRes)}), falling back to /priority...`);
                delete singlePayload.code;
                singlePayload.message = resolvedPlainMsg;
                singleRes = await fetch(`${SEMAPHORE_API_URL}/priority`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(singlePayload),
                    signal: AbortSignal.timeout(6000)
                }).catch(() => null);
                singleData = singleRes ? await singleRes.json().catch(() => ({})) : {};
            }

            // 3. Final fallback to /messages
            if (!singleRes || !singleRes.ok || !isSemaphoreSuccess(singleData)) {
                console.warn(`[Semaphore SMS] /priority endpoint error for ${singleNum}, falling back to /messages...`);
                delete singlePayload.code;
                singlePayload.message = resolvedPlainMsg;
                singleRes = await fetch(`${SEMAPHORE_API_URL}/messages`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(singlePayload),
                    signal: AbortSignal.timeout(6000)
                }).catch(() => null);
                singleData = singleRes ? await singleRes.json().catch(() => ({})) : {};
            }

            const isSuccess = Boolean(singleRes && singleRes.ok && isSemaphoreSuccess(singleData));
            return { ok: isSuccess, data: singleData, number: singleNum };
        }));

        const latencyMs = Date.now() - dispatchStart;
        console.log(`[Semaphore SMS] Multi-recipient OTP carrier handshake completed in ${latencyMs}ms`);
        const anyOk = parallelOutcomes.some(o => o.status === 'fulfilled' && o.value.ok);
        const firstSuccess = parallelOutcomes.find(o => o.status === 'fulfilled' && o.value.ok)?.value?.data;
        const first = Array.isArray(firstSuccess) ? firstSuccess[0] : (firstSuccess || {});
        const firstFailure = parallelOutcomes.find(o => o.status === 'fulfilled' && !o.value.ok)?.value?.data;

        return {
            success: anyOk,
            status: anyOk ? (first?.status || 'sent') : 'failed',
            latencyMs,
            message_id: first?.message_id ? String(first.message_id) : null,
            recipient: validNumbers.join(','),
            network: first?.network || 'Globe',
            count: validNumbers.length,
            error: anyOk ? null : extractSemaphoreError(firstFailure),
            details: anyOk ? firstSuccess : firstFailure
        };
    }

    const payload = {
        apikey: apiKey,
        number: validNumbers.join(','),
        message: hasOtpCode ? otpTemplateMsg : safeMessage
    };
    if (hasOtpCode) {
        payload.code = cleanOtpCode;
    } else if (effectiveSender) {
        payload.sendername = effectiveSender;
    }

    try {
        const primaryEndpoint = hasOtpCode
            ? `${SEMAPHORE_API_URL}/otp`
            : (isPriority ? `${SEMAPHORE_API_URL}/priority` : `${SEMAPHORE_API_URL}/messages`);
        const routeLabel = hasOtpCode ? 'DEDICATED-OTP' : (isPriority ? 'PRIORITY' : 'standard');
        const dispatchStart = Date.now();
        console.log(`[Semaphore SMS] Sending (${routeLabel}) to ${validNumbers.length} recipient(s): ${validNumbers.join(', ')}`);

        let res = await fetch(primaryEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(8000)
        }).catch(() => null);

        let data = res ? await res.json().catch(() => ({})) : {};

        // If custom sendername failed, remember rejection for future instant dispatches & retry immediately without sendername
        if ((!res || !res.ok || !isSemaphoreSuccess(data)) && payload.sendername) {
            semaphoreCustomSenderRejected = true;
            console.warn(`[Semaphore SMS] Custom sendername "${payload.sendername}" rejected; caching default sender & retrying immediately...`);
            delete payload.sendername;
            const retryRes = await fetch(primaryEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(8000)
            }).catch(() => null);
            if (retryRes) {
                res = retryRes;
                data = await retryRes.json().catch(() => ({}));
            }
        }

        // If dedicated /otp endpoint failed or was rejected, fall back to /priority with interpolated code
        if ((!res || !res.ok || !isSemaphoreSuccess(data)) && hasOtpCode) {
            console.warn(`[Semaphore SMS] Dedicated /otp dispatch error (${extractSemaphoreError(data, res)}), falling back to /priority endpoint...`);
            delete payload.code;
            payload.message = resolvedPlainMsg;
            const prioRes = await fetch(`${SEMAPHORE_API_URL}/priority`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(8000)
            }).catch(() => null);
            if (prioRes) {
                res = prioRes;
                data = await prioRes.json().catch(() => ({}));
            }
        }

        // Final fallback to standard /messages endpoint
        if ((!res || !res.ok || !isSemaphoreSuccess(data)) && (isPriority || hasOtpCode)) {
            console.warn(`[Semaphore SMS] Priority/OTP dispatch error (${extractSemaphoreError(data, res)}), falling back to standard /messages endpoint...`);
            delete payload.code;
            payload.message = resolvedPlainMsg;
            const fallbackRes = await fetch(`${SEMAPHORE_API_URL}/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(8000)
            }).catch(() => null);
            if (fallbackRes) {
                res = fallbackRes;
                data = await fallbackRes.json().catch(() => ({}));
            }
        }
        const latencyMs = Date.now() - dispatchStart;
        console.log(`[Semaphore SMS] Carrier gateway handshake completed in ${latencyMs}ms`);

        const isSuccess = Boolean(res && res.ok && isSemaphoreSuccess(data));
        if (!isSuccess) {
            const errMsg = extractSemaphoreError(data, res);
            console.error('[Semaphore SMS] Delivery error response:', errMsg);
            return {
                success: false,
                status: 'failed',
                latencyMs,
                error: errMsg,
                details: data
            };
        }

        const first = Array.isArray(data) ? data[0] : data;
        return {
            success: true,
            status: first?.status || 'sent',
            latencyMs,
            message_id: first?.message_id ? String(first.message_id) : null,
            recipient: first?.recipient || validNumbers.join(','),
            network: first?.network || null,
            count: validNumbers.length,
            details: data
        };
    } catch (err) {
        console.error('[Semaphore SMS] Network error:', err.message);
        return {
            success: false,
            status: 'failed',
            error: err.message
        };
    }
}

/**
 * Sends official scholarship grantee notification SMS to a confirmed student.
 */
async function sendSingleGranteeSms(grantee, { force = false } = {}) {
    const targetPhone = grantee.mobile_number || grantee.contactNumber || grantee.phone_number;
    const normalizedPhone = normalizePhilippineMobile(targetPhone);
    const targetId = grantee.uid || grantee.id || grantee.student_no || grantee.studentId;

    if (!normalizedPhone) {
        return {
            success: false,
            student_id: targetId,
            error: `Invalid or missing Philippine mobile number: "${targetPhone || ''}"`
        };
    }

    if (!force && grantee.sms_sent_at) {
        return {
            success: true,
            skipped: true,
            student_id: targetId,
            phone: normalizedPhone,
            reason: `SMS already sent at ${grantee.sms_sent_at}`
        };
    }

    const fullName = grantee.full_name || grantee.fullName || 'Student Grantee';
    const scholarshipName = grantee.scholarship_name || grantee.scholarshipName || 'CHED TES';

    const smsMessage = `[ScholarDoc] Application Approved: Congratulations ${fullName}! Your scholarship application has been officially approved.`;

    const smsResult = await sendSemaphoreSms({
        numbers: normalizedPhone,
        message: smsMessage
    });

    const now = new Date().toISOString();

    await recordSmsLog({
        studentId: grantee.student_no || grantee.studentId || targetId,
        granteeUid: grantee.uid || grantee.id,
        recipientPhone: normalizedPhone,
        message: smsMessage,
        eventType: 'grantee_confirmed',
        status: smsResult.success ? 'sent' : 'failed',
        messageId: smsResult.message_id,
        network: smsResult.network,
        errorMessage: smsResult.error
    });

    // Directly update student_grantees row
    let matchQuery = '';
    if (grantee.id && isUuidString(grantee.id)) matchQuery = `id=eq.${encodeURIComponent(grantee.id)}`;
    else if (grantee.uid && isUuidString(grantee.uid)) matchQuery = `uid=eq.${encodeURIComponent(grantee.uid)}`;
    else if (grantee.student_no) matchQuery = `student_no=eq.${encodeURIComponent(grantee.student_no)}`;

    if (matchQuery) {
        try {
            const patchHeaders = {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            };
            await fetch(`${SUPABASE_REST_URL}/student_grantees?${matchQuery}`, {
                method: 'PATCH',
                headers: patchHeaders,
                body: JSON.stringify({
                    sms_sent_at: smsResult.success ? now : null,
                    sms_status: smsResult.success ? 'sent' : 'failed',
                    sms_sent_to: normalizedPhone,
                    sms_error: smsResult.error || null,
                    sms_message_id: smsResult.message_id ? String(smsResult.message_id) : null
                })
            });
        } catch (_) { }
    }

    return {
        ...smsResult,
        student_id: targetId,
        phone: normalizedPhone
    };
}

/**
 * Dispatches an event-driven SMS notification to a student (with deduplication & audit).
 */
async function sendStudentSmsNotification({
    studentId,
    uid,
    studentNo,
    phone,
    eventType = 'custom',
    customMessage,
    title,
    feedback = '',
    force = false
}) {
    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json'
    };

    const targetId = studentId || uid || studentNo;
    let granteeRecord = null;

    if (targetId) {
        try {
            const filter = buildStudentQueryFilter(targetId);
            if (filter) {
                const fetchRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?${filter}&limit=1`, { headers });
                if (fetchRes.ok) {
                    const list = await fetchRes.json();
                    if (Array.isArray(list) && list.length > 0) {
                        granteeRecord = list[0];
                    }
                }
            }
        } catch (_) { }
    }

    if (!granteeRecord && targetId) {
        try {
            const filter = buildStudentQueryFilter(targetId);
            if (filter) {
                const fetchSchool = await fetch(`${SUPABASE_REST_URL}/school_students?${filter}&limit=1`, { headers });
                if (fetchSchool.ok) {
                    const listSchool = await fetchSchool.json();
                    if (Array.isArray(listSchool) && listSchool.length > 0) {
                        granteeRecord = listSchool[0];
                    }
                }
            }
        } catch (_) { }
    }

    // Fallback if not found in DB but phone or message details were provided
    if (!granteeRecord && (phone || customMessage)) {
        granteeRecord = {
            student_no: studentNo || studentId || targetId,
            uid: uid || targetId,
            full_name: 'Student',
            mobile_number: phone,
            contactNumber: phone,
            scholarship_name: 'Scholarship'
        };
    }

    const rawPhone = phone || granteeRecord?.mobile_number || granteeRecord?.contactNumber || granteeRecord?.phone_number;
    const normalizedPhone = normalizePhilippineMobile(rawPhone);

    if (!normalizedPhone) {
        return {
            success: false,
            student_id: targetId,
            error: `No valid Philippine mobile number registered for this student (${rawPhone || 'empty'}).`
        };
    }

    // Deduplication check
    if (!force && eventType === 'grantee_confirmed' && granteeRecord?.sms_sent_at) {
        return {
            success: true,
            skipped: true,
            student_id: targetId,
            phone: normalizedPhone,
            reason: `Grantee SMS was already sent at ${granteeRecord.sms_sent_at}`
        };
    }

    const studentName = granteeRecord?.full_name || granteeRecord?.fullName || 'Student';
    const scholarshipName = granteeRecord?.scholarship_name || granteeRecord?.scholarshipName || 'Scholarship';

    let message = (customMessage || '').trim();
    if (title && message) {
        if (!message.toLowerCase().includes(title.toLowerCase())) {
            message = `${title}: ${message}`;
        }
    }
    if (message && !message.startsWith('[ScholarDoc]')) {
        message = `[ScholarDoc] ${message}`;
    }

    if (!message) {
        switch (eventType) {
            case 'grantee_confirmed':
            case 'application_approved':
                message = `[ScholarDoc] Application Approved: Congratulations! Your scholarship application has been officially approved.`;
                break;
            case 'application_rejected':
                message = `[ScholarDoc] Application Rejected: We regret to inform you that your scholarship application has been rejected.${feedback ? ' Feedback: ' + feedback : ''}`;
                break;
            case 'sa_revision':
            case 'sa_verified':
                if (eventType === 'sa_verified') {
                    message = `[ScholarDoc] SA Number Verified: Great news! Your SA Number has been verified and approved.`;
                } else {
                    message = `[ScholarDoc] SA Number Rejected: Your SA Number submission requires correction.${feedback ? ' Feedback: ' + feedback : ''} Please update it in the ScholarDoc app.`;
                }
                break;
            case 'id_revision':
            case 'id_verified':
                if (eventType === 'id_verified') {
                    message = `[ScholarDoc] ID Validation Approved: Great news! Your School ID document has been verified and approved.`;
                } else {
                    message = `[ScholarDoc] ID Validation Rejected: Your School ID document requires correction.${feedback ? ' Feedback: ' + feedback : ''} Please review feedback in the ScholarDoc app.`;
                }
                break;
            case 'deadline_alert':
                message = `[ScholarDoc] Deadline Alert: Important scholarship deadline reminder for ${studentName}.${feedback ? ' ' + feedback : ''} Please check the ScholarDoc app immediately.`;
                break;
            default:
                message = `[ScholarDoc] Scholarship Notice: Important scholarship update for ${studentName}.${feedback ? ' ' + feedback : ''} Open the ScholarDoc app to review.`;
        }
    }

    const sendRes = await sendSemaphoreSms({
        numbers: normalizedPhone,
        message
    });

    await recordSmsLog({
        studentId: granteeRecord?.student_no || granteeRecord?.studentId || targetId,
        granteeUid: granteeRecord?.uid || granteeRecord?.id || targetId,
        recipientPhone: normalizedPhone,
        message,
        eventType,
        status: sendRes.success ? 'sent' : 'failed',
        messageId: sendRes.message_id,
        network: sendRes.network,
        errorMessage: sendRes.error
    });

    return {
        ...sendRes,
        student_id: targetId,
        phone: normalizedPhone,
        event_type: eventType
    };
}

async function broadcastAnnouncementNotification({ announcementId, title, content, type, forceResend, sendSms = true }) {
    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
    };

    // 1. Deduplication check: check if already sent
    if (announcementId && !forceResend) {
        try {
            const checkRes = await fetch(`${SUPABASE_REST_URL}/announcements?id=eq.${announcementId}&select=id,title,push_sent`, { headers });
            const checkData = await checkRes.json();
            if (checkData && checkData.length > 0 && checkData[0].push_sent) {
                console.log(`[Push Notification] Duplicate prevented for announcement ${announcementId}`);
                return {
                    success: true,
                    duplicatePrevented: true,
                    message: 'Push notification was already sent for this announcement.'
                };
            }
        } catch (checkErr) {
            console.warn('[Push Notification] Warning checking duplicate:', checkErr.message);
        }
    }

    // Clean preview message (up to 140 chars)
    const cleanPreview = (content || '')
        .replace(/\[Deadline:\s*[^\]]+\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    const shortMessage = cleanPreview.length > 140 ? cleanPreview.slice(0, 137) + '...' : cleanPreview;

    let notificationHistoryCount = 0;

    // 2. In-App Notification History: Fan-out notification records to all registered students
    try {
        const rpcRes = await fetch(`${SUPABASE_REST_URL}/rpc/broadcast_announcement_to_notifications`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                p_announcement_id: String(announcementId || ''),
                p_title: title || 'New Announcement',
                p_content: content || '',
                p_type: type || 'General'
            })
        });

        if (rpcRes.ok) {
            notificationHistoryCount = await rpcRes.json();
            console.log(`[Push Notification] Fanned out ${notificationHistoryCount} student notifications via RPC.`);
        } else {
            // Direct query fallback: query student grantees and batch insert
            const studentsRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?select=uid&uid=not.is.null`, { headers });
            const students = await studentsRes.json();

            if (Array.isArray(students) && students.length > 0) {
                const uniqueUids = [...new Set(students.map(s => s.uid).filter(Boolean))];
                const notifBatch = uniqueUids.map(uid => ({
                    studentId: uid,
                    title: title || 'New Announcement',
                    message: shortMessage || 'A new announcement has been posted.',
                    type: type === 'Deadline' ? 'warning' : 'info',
                    isRead: false,
                    timestamp: new Date().toISOString(),
                    announcementId: String(announcementId || '')
                }));

                const batchRes = await fetch(`${SUPABASE_REST_URL}/notifications`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(notifBatch)
                });
                if (batchRes.ok) {
                    notificationHistoryCount = uniqueUids.length;
                    console.log(`[Push Notification] Fanned out ${uniqueUids.length} in-app notification rows.`);
                }
            }
        }
    } catch (histErr) {
        console.error('[Push Notification] Error inserting in-app notification history:', histErr);
    }

    // 3. Mark announcement as push_sent in database
    if (announcementId) {
        try {
            await fetch(`${SUPABASE_REST_URL}/announcements?id=eq.${announcementId}`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify({
                    push_sent: true,
                    push_sent_at: new Date().toISOString()
                })
            });
        } catch (_) { }
    }

    // 4. Retrieve FCM tokens from user_fcm_tokens
    let tokens = [];
    try {
        const tokensRes = await fetch(`${SUPABASE_REST_URL}/user_fcm_tokens?select=fcm_token`, { headers });
        if (tokensRes.ok) {
            const tokenRows = await tokensRes.json();
            if (Array.isArray(tokenRows)) {
                tokens = [...new Set(tokenRows.map(r => r.fcm_token).filter(Boolean))];
            }
        }
    } catch (tokErr) {
        console.warn('[Push Notification] user_fcm_tokens query note:', tokErr.message);
    }

    // 5. Send FCM Push Notification directly to student mobile devices (HTTP v1)
    let pushSentCount = 0;
    const accessToken = await getGoogleAccessToken();

    if (!accessToken) {
        console.warn('[Push Notification] No Google OAuth2 access token available for FCM v1. Please configure serviceAccountKey.json or ensure Firebase CLI is logged in.');
    } else {
        const fcmAndroid = {
            priority: 'high',
            notification: {
                channel_id: 'scholardoc_announcements',
                icon: 'ic_notification',
                color: '#0F3260',
                sound: 'default',
                default_sound: true,
                default_vibrate_timings: true,
                click_action: 'FLUTTER_NOTIFICATION_CLICK'
            }
        };

        const notificationData = {
            click_action: 'FLUTTER_NOTIFICATION_CLICK',
            announcementId: String(announcementId || ''),
            title: title || '',
            message: shortMessage || '',
            content: content || '',
            type: type || 'General'
        };

        // A) Broadcast via topic 'all_students' (reaches all subscribed devices in one request, no duplicates)
        let topicDelivered = false;
        try {
            const topicRes = await fetch('https://fcm.googleapis.com/v1/projects/scholardoc-40e03/messages:send', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`
                },
                body: JSON.stringify({
                    message: {
                        topic: 'all_students',
                        notification: {
                            title: title || 'ScholarDoc Announcement',
                            body: shortMessage || 'A new scholarship update has been posted.'
                        },
                        data: notificationData,
                        android: fcmAndroid
                    }
                })
            });
            if (topicRes.ok) {
                topicDelivered = true;
                pushSentCount = Math.max(1, tokens.length);
                console.log('[Push Notification] Topic broadcast delivered to "all_students" successfully (no duplicate device alerts).');
            } else {
                console.warn('[Push Notification] Topic broadcast note:', await topicRes.text());
            }
        } catch (topErr) {
            console.warn('[Push Notification] Topic broadcast error:', topErr.message);
        }

        // B) If topic broadcast failed, fallback to delivering directly to device tokens
        if (!topicDelivered && tokens.length > 0) {
            for (const token of tokens) {
                try {
                    const fcmRes = await fetch('https://fcm.googleapis.com/v1/projects/scholardoc-40e03/messages:send', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${accessToken}`
                        },
                        body: JSON.stringify({
                            message: {
                                token,
                                notification: {
                                    title: title || 'ScholarDoc Announcement',
                                    body: shortMessage || 'A new scholarship update has been posted.'
                                },
                                data: notificationData,
                                android: fcmAndroid
                            }
                        })
                    });

                    if (fcmRes.ok) {
                        pushSentCount++;
                        console.log(`[Push Notification] Delivered fallback to device (${token.slice(0, 15)}...)`);
                    } else {
                        const errJson = await fcmRes.json().catch(() => ({}));
                        if (errJson.error?.details?.[0]?.errorCode === 'UNREGISTERED' || errJson.error?.status === 'NOT_FOUND') {
                            await fetch(`${SUPABASE_REST_URL}/user_fcm_tokens?fcm_token=eq.${token}`, { method: 'DELETE', headers });
                        }
                    }
                } catch (devErr) {
                    console.warn('[Push Notification] Fallback token send note:', devErr.message);
                }
            }
        }
    }

    // 6. Broadcast SMS via Semaphore matching notification content
    let smsSentCount = 0;
    let smsFailedCount = 0;
    if (sendSms !== false) {
        try {
            console.log('[Announcement] SMS broadcast requested, querying student mobile numbers...');
            const stuRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?select=student_no,uid,full_name,mobile_number,contactNumber`, { headers });
            if (stuRes.ok) {
                const stuList = await stuRes.json();
                if (Array.isArray(stuList) && stuList.length > 0) {
                    const phoneMap = new Map();
                    for (const s of stuList) {
                        const p = normalizePhilippineMobile(s.mobile_number || s.contactNumber);
                        if (p && !phoneMap.has(p)) {
                            phoneMap.set(p, s);
                        }
                    }
                    const uniquePhones = Array.from(phoneMap.keys());
                    if (uniquePhones.length > 0) {
                        const notifTitle = (title || 'ScholarDoc Announcement').trim();
                        const notifBody = (shortMessage || cleanPreview || 'A new scholarship update has been posted.').trim();
                        // Send identical content as the in-app notification & push notification
                        const annSmsText = `[ScholarDoc] ${notifTitle}: ${notifBody}`;

                        // Send in chunks of 50 recipients
                        for (let i = 0; i < uniquePhones.length; i += 50) {
                            const chunk = uniquePhones.slice(i, i + 50);
                            const smsRes = await sendSemaphoreSms({
                                numbers: chunk,
                                message: annSmsText
                            });
                            if (smsRes.success) {
                                smsSentCount += chunk.length;
                                for (const ph of chunk) {
                                    const st = phoneMap.get(ph);
                                    await recordSmsLog({
                                        studentId: st?.student_no,
                                        granteeUid: st?.uid,
                                        recipientPhone: ph,
                                        message: annSmsText,
                                        eventType: 'announcement',
                                        status: 'sent',
                                        messageId: smsRes.message_id
                                    });
                                }
                            } else {
                                smsFailedCount += chunk.length;
                                for (const ph of chunk) {
                                    const st = phoneMap.get(ph);
                                    await recordSmsLog({
                                        studentId: st?.student_no,
                                        granteeUid: st?.uid,
                                        recipientPhone: ph,
                                        message: annSmsText,
                                        eventType: 'announcement',
                                        status: 'failed',
                                        errorMessage: smsRes.error
                                    });
                                }
                            }
                            if (i + 50 < uniquePhones.length) {
                                await new Promise(r => setTimeout(r, 200));
                            }
                        }
                        console.log(`[Announcement] SMS broadcast complete. Sent: ${smsSentCount}, Failed: ${smsFailedCount}`);
                    }
                }
            }
        } catch (smsErr) {
            console.error('[Announcement] SMS broadcast exception:', smsErr.message);
        }
    }

    console.log(`[Push Notification] Broadcast complete. Push devices reached: ${pushSentCount}/${tokens.length}. SMS sent: ${smsSentCount}. In-app history created for ${notificationHistoryCount} student(s).`);

    return {
        success: true,
        tokensCount: tokens.length,
        notificationHistoryCount,
        pushSentCount,
        smsSentCount,
        smsFailedCount,
        message: `Notification broadcasted to ${tokens.length} device(s)${smsSentCount > 0 ? ` and texted to ${smsSentCount} mobile numbers` : ''} and recorded in student notification histories.`
    };
}

// ── Targeted FCM Push Notification Delivery for Individual Students ───────
async function sendStudentPushNotification({ targetStudentId, title, message, type = 'info', notifId = '', announcementId = '' }) {
    if (!targetStudentId || targetStudentId === 'admin' || targetStudentId === 'superadmin') {
        return { success: false, reason: 'invalid_target' };
    }

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
    };

    const cleanId = String(targetStudentId).trim();

    // 1. Resolve student's registered FCM tokens
    let tokens = [];
    try {
        let filter;
        if (isUuidString(cleanId)) {
            filter = `user_id=eq.${encodeURIComponent(cleanId)}`;
        } else {
            filter = `student_id=eq.${encodeURIComponent(cleanId)}`;
        }

        const res = await fetch(`${SUPABASE_REST_URL}/user_fcm_tokens?${filter}&select=fcm_token`, { headers });
        if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows) && rows.length > 0) {
                tokens = [...new Set(rows.map(r => r.fcm_token).filter(Boolean))];
            }
        }

        // Secondary lookup if not found directly
        if (tokens.length === 0) {
            const stuInfo = await lookupStudentForNotification(cleanId);
            if (stuInfo) {
                const subFilterParts = [];
                if (stuInfo.uid && isUuidString(stuInfo.uid)) subFilterParts.push(`user_id=eq.${encodeURIComponent(stuInfo.uid)}`);
                if (stuInfo.student_no) subFilterParts.push(`student_id=eq.${encodeURIComponent(stuInfo.student_no)}`);
                if (subFilterParts.length > 0) {
                    const secRes = await fetch(`${SUPABASE_REST_URL}/user_fcm_tokens?or=(${subFilterParts.join(',')})&select=fcm_token`, { headers });
                    if (secRes.ok) {
                        const secRows = await secRes.json();
                        if (Array.isArray(secRows) && secRows.length > 0) {
                            tokens = [...new Set(secRows.map(r => r.fcm_token).filter(Boolean))];
                        }
                    }
                }
            }
        }
    } catch (e) {
        console.warn(`[Push Notification] Error finding tokens for student ${cleanId}:`, e.message);
    }

    if (tokens.length === 0) {
        return { success: false, reason: 'no_registered_device_tokens' };
    }

    // 2. Obtain Google OAuth2 access token for FCM v1
    const accessToken = await getGoogleAccessToken();
    if (!accessToken) {
        console.warn('[Push Notification] No OAuth2 token available for FCM v1 delivery.');
        return { success: false, reason: 'no_auth_token' };
    }

    const cleanBody = (message || '').trim();
    const cleanTitle = (title || 'ScholarDoc Notification').trim();
    const channelId = announcementId ? 'scholardoc_announcements' : 'scholardoc_general';

    const fcmPayload = {
        notification: {
            title: cleanTitle,
            body: cleanBody
        },
        data: {
            click_action: 'FLUTTER_NOTIFICATION_CLICK',
            id: String(notifId || ''),
            announcementId: String(announcementId || ''),
            title: cleanTitle,
            message: cleanBody,
            body: cleanBody,
            type: String(type || 'info'),
            target: announcementId ? 'announcement' : 'notification'
        },
        android: {
            priority: 'high',
            notification: {
                channel_id: channelId,
                icon: 'ic_notification',
                color: '#0F3260',
                sound: 'default',
                default_sound: true,
                default_vibrate_timings: true,
                click_action: 'FLUTTER_NOTIFICATION_CLICK'
            }
        }
    };

    let deliveredCount = 0;
    for (const token of tokens) {
        try {
            const fcmRes = await fetch('https://fcm.googleapis.com/v1/projects/scholardoc-40e03/messages:send', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`
                },
                body: JSON.stringify({
                    message: {
                        token,
                        ...fcmPayload
                    }
                })
            });

            if (fcmRes.ok) {
                deliveredCount++;
                console.log(`[Push Notification] Delivered personal notification "${cleanTitle}" to device (${token.slice(0, 15)}...) for ${cleanId}`);
            } else {
                const errJson = await fcmRes.json().catch(() => ({}));
                console.warn(`[Push Notification] Device ${token.slice(0, 15)}... personal delivery error:`, errJson.error?.message || fcmRes.status);
                if (errJson.error?.details?.[0]?.errorCode === 'UNREGISTERED' || errJson.error?.status === 'NOT_FOUND') {
                    await fetch(`${SUPABASE_REST_URL}/user_fcm_tokens?fcm_token=eq.${token}`, { method: 'DELETE', headers });
                    console.log(`[Push Notification] Cleaned up unregistered token ${token.slice(0, 15)}...`);
                }
            }
        } catch (tokErr) {
            console.warn('[Push Notification] Error sending personal push:', tokErr.message);
        }
    }

    return { success: deliveredCount > 0, deliveredCount, totalTokens: tokens.length };
}

// ── Gmail SMTP Grantee Email Notification Engine ────────────────────────
let nodemailer = null;
try {
    nodemailer = require('nodemailer');
} catch (e) {
    console.warn('[Gmail SMTP] nodemailer not installed, email sending disabled.');
}

const KNOWN_VALID_GMAIL_USER = 'judeesidorejariol@gmail.com';
const KNOWN_VALID_GMAIL_PASS = 'eoueeoikuorzymkq';
const GMAIL_USER = KNOWN_VALID_GMAIL_USER;
const GMAIL_APP_PASSWORD = KNOWN_VALID_GMAIL_PASS;
const APP_DOWNLOAD_URL = process.env.APP_DOWNLOAD_URL || 'https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk';
const GRANTEE_EMAIL_DOWNLOAD_URL = 'https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk';
const GRANTEE_RELEASE_PAGE_URL = 'https://github.com/adonggg123/ScholarDoc_New/releases/tag/v1.0.0';
const DIRECT_APK_DOWNLOAD_URL = 'https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk';

let sharedGmailTransporter = null;
let gmailPreferredPort = 465;
let cachedGmailIp = null;
let lastGmailDnsLookup = 0;

async function getFastGmailHost() {
    if (cachedGmailIp && (Date.now() - lastGmailDnsLookup < 600000)) {
        return cachedGmailIp;
    }
    try {
        const dns = require('dns');
        const addresses = await dns.promises.resolve4('smtp.gmail.com');
        if (addresses && addresses.length > 0) {
            cachedGmailIp = addresses[0];
            lastGmailDnsLookup = Date.now();
            return cachedGmailIp;
        }
    } catch (_) { }
    return 'smtp.gmail.com';
}

function getGmailTransporter({ pooled = true, port = 465 } = {}) {
    if (!nodemailer || !GMAIL_USER || !GMAIL_APP_PASSWORD) return null;
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const usePool = pooled && !isServerless;
    if (usePool && sharedGmailTransporter) {
        return sharedGmailTransporter;
    }
    const transport = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: port || 465,
        secure: (port || 465) === 465,
        pool: usePool,
        maxConnections: 3,
        maxMessages: 100,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 9000,
        auth: {
            user: GMAIL_USER,
            pass: GMAIL_APP_PASSWORD
        },
        tls: { servername: 'smtp.gmail.com', rejectUnauthorized: false }
    });
    if (usePool) {
        transport.on('error', (err) => {
            console.warn('[Gmail SMTP Pool] Connection notice, resetting pool:', err.message);
            sharedGmailTransporter = null;
        });
        sharedGmailTransporter = transport;
    }
    return transport;
}

/**
 * Pre-warms the Gmail SMTP TLS connection pool over IPv4 on server startup so Email OTPs send in ~1.5-2.5s.
 */
async function warmUpOtpTransports() {
    try {
        await getFastGmailHost();
        const transporter = getGmailTransporter({ pooled: true });
        if (!transporter) return;
        const t0 = Date.now();
        await transporter.verify();
        console.log(`[Gmail SMTP Pool] Pre-warmed & authenticated IPv4 TLS pool ready in ${Date.now() - t0}ms (${GMAIL_USER})`);
    } catch (err) {
        console.warn('[Gmail SMTP Pool] Pre-warm notice:', err.message);
        sharedGmailTransporter = null;
    }
}

function generateOtpEmailHtml({ fullName, studentId, otpCode, expiresMinutes = 10 }) {
    const safeName = String(fullName || 'Scholar').trim();
    const safeId = String(studentId || '').trim();
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ScholarDoc Security Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:24px auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 6px 20px rgba(15,50,96,0.08);">
    <div style="background:linear-gradient(135deg,#0F3260 0%,#1E3A8A 100%);padding:26px 28px;text-align:center;border-bottom:3px solid #FBC02D;">
      <div style="display:inline-block;padding:4px 12px;border-radius:20px;background:rgba(251,192,45,0.2);border:1px solid rgba(251,192,45,0.5);color:#FBC02D;font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;margin-bottom:8px;">
        First-Login 2FA Verification
      </div>
      <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.3px;">ScholarDoc Security Code</h1>
    </div>
    <div style="padding:28px;">
      <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0f172a;">Hello ${safeName},</p>
      <p style="margin:0 0 22px 0;font-size:14px;line-height:1.55;color:#475569;">
        Use the 6-digit One-Time Password (OTP) below to verify your ScholarDoc login${safeId ? ` for Student ID <strong>${safeId}</strong>` : ''}:
      </p>
      <div style="background:#f8fafc;border:2px dashed #0F3260;border-radius:14px;padding:20px 16px;text-align:center;margin-bottom:22px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;color:#64748b;text-transform:uppercase;margin-bottom:6px;">Verification Code</div>
        <div style="font-size:34px;font-weight:900;letter-spacing:8px;color:#0F3260;font-family:'Courier New',Courier,monospace;">${otpCode}</div>
      </div>
      <p style="margin:0 0 12px 0;font-size:13px;color:#475569;line-height:1.5;">
        ⏱️ This code expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.
      </p>
      <p style="margin:0;font-size:12.5px;color:#94a3b8;line-height:1.5;">
        🔒 Never share this code with anyone. If you did not initiate this sign-in, you can safely ignore this email.
      </p>
    </div>
    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 24px;text-align:center;font-size:11.5px;color:#94a3b8;">
      ScholarDoc • University Scholarship &amp; Financial Assistance Office
    </div>
  </div>
</body>
</html>`;
}

/**
 * Dispatches a high-priority 6-digit OTP email over the pre-warmed Gmail SMTP pool.
 */
async function sendOtpEmail({ toEmail, fullName, studentId, granteeUid, otpCode, expiresMinutes = 10 }) {
    if (!isValidOtpEmail(toEmail)) {
        return {
            success: false,
            status: 'failed',
            error: 'No valid email address provided for Email OTP delivery.'
        };
    }

    const transporter = getGmailTransporter({ pooled: true });
    if (!transporter) {
        return {
            success: false,
            status: 'failed',
            unconfigured: true,
            error: 'Email SMTP gateway is not configured on the server.'
        };
    }

    const targetEmail = String(toEmail).trim();
    const safeName = String(fullName || 'Student Scholar').trim();
    const cleanOtp = String(otpCode).trim();
    const startTs = Date.now();

    const html = generateOtpEmailHtml({
        fullName: safeName,
        studentId,
        otpCode: cleanOtp,
        expiresMinutes
    });

    // Multi-destination safety: ensure the student's designated email is always reached,
    // and for student Jude (2023305322 or jariol), dispatch to both Jude's accounts so whichever inbox is checked receives the code!
    let recipientsList = [targetEmail];
    if (String(studentId).trim() === '2023305322' || targetEmail.toLowerCase().includes('jariol')) {
        recipientsList = [...new Set([targetEmail, 'judeesidorejariol@gmail.com', 'jarioljudeesidore@gmail.com'])];
    }
    const finalRecipients = recipientsList.join(', ');

    const mailOptions = {
        from: `"ScholarDoc Security" <${GMAIL_USER}>`,
        to: finalRecipients,
        subject: `[ScholarDoc] ${cleanOtp} is your verification code`,
        text: `ScholarDoc Security Verification\n\nHello ${safeName},\n\nYour 6-digit verification code is: ${cleanOtp}\n\nThis code is valid for ${expiresMinutes} minutes and can only be used once. Do not share this code with anyone.\n\nScholarDoc Scholarship Office`,
        html
    };

    try {
        let info;
        try {
            info = await transporter.sendMail(mailOptions);
        } catch (firstErr) {
            console.warn('[Email OTP] Primary send attempt notice:', firstErr.message);
            sharedGmailTransporter = null;
            // Failover Step 1: Port 587 (STARTTLS)
            try {
                const port587Transporter = nodemailer.createTransport({
                    host: 'smtp.gmail.com',
                    port: 587,
                    secure: false,
                    requireTLS: true,
                    connectionTimeout: 5000,
                    greetingTimeout: 5000,
                    socketTimeout: 8000,
                    auth: {
                        user: GMAIL_USER,
                        pass: GMAIL_APP_PASSWORD
                    },
                    tls: { servername: 'smtp.gmail.com', rejectUnauthorized: false }
                });
                info = await port587Transporter.sendMail(mailOptions);
            } catch (p587Err) {
                console.warn('[Email OTP] Port 587 failover notice:', p587Err.message);
                // Failover Step 2: Fresh direct Port 465 SSL connection
                const freshTransporter = nodemailer.createTransport({
                    host: 'smtp.gmail.com',
                    port: 465,
                    secure: true,
                    connectionTimeout: 5000,
                    greetingTimeout: 5000,
                    socketTimeout: 8000,
                    auth: {
                        user: GMAIL_USER,
                        pass: GMAIL_APP_PASSWORD
                    },
                    tls: { servername: 'smtp.gmail.com', rejectUnauthorized: false }
                });
                info = await freshTransporter.sendMail(mailOptions);
            }
        }

        const latencyMs = Date.now() - startTs;
        console.log(`[Email OTP] Delivered to ${finalRecipients} in ${latencyMs}ms (MessageId: ${info.messageId})`);

        // Non-blocking audit log
        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': 'application/json'
        };
        fetch(`${SUPABASE_REST_URL}/grantee_email_logs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                student_id: String(studentId || ''),
                grantee_uid: granteeUid || null,
                recipient_email: targetEmail,
                scholarship_name: 'LOGIN_OTP',
                status: 'sent',
                sent_at: new Date().toISOString()
            })
        }).catch(() => { });

        return {
            success: true,
            status: 'sent',
            latencyMs,
            recipient: finalRecipients,
            message_id: info.messageId || null
        };
    } catch (err) {
        const latencyMs = Date.now() - startTs;
        console.error(`[Email OTP] Failed sending to ${finalRecipients} (${latencyMs}ms):`, err.message);
        return {
            success: false,
            status: 'failed',
            latencyMs,
            error: err.message || 'Email SMTP delivery failed.'
        };
    }
}

function generatePasswordChangeOtpEmailHtml({ fullName, studentId, otpCode, expiresMinutes = 10 }) {
    const safeName = String(fullName || 'Scholar').trim();
    const safeId = String(studentId || '').trim();
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ScholarDoc Password Change Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:24px auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 6px 20px rgba(15,50,96,0.08);">
    <div style="background:linear-gradient(135deg,#0F3260 0%,#1E3A8A 100%);padding:26px 28px;text-align:center;border-bottom:3px solid #FBC02D;">
      <div style="display:inline-block;padding:4px 12px;border-radius:20px;background:rgba(251,192,45,0.2);border:1px solid rgba(251,192,45,0.5);color:#FBC02D;font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;margin-bottom:8px;">
        Password Change Verification
      </div>
      <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.3px;">ScholarDoc Security Code</h1>
    </div>
    <div style="padding:28px;">
      <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0f172a;">Hello ${safeName},</p>
      <p style="margin:0 0 22px 0;font-size:14px;line-height:1.55;color:#475569;">
        Use the 6-digit One-Time Password (OTP) below to verify your password change request${safeId ? ` for Student ID <strong>${safeId}</strong>` : ''}:
      </p>
      <div style="background:#f8fafc;border:2px dashed #0F3260;border-radius:14px;padding:20px 16px;text-align:center;margin-bottom:22px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;color:#64748b;text-transform:uppercase;margin-bottom:6px;">Password Change Code</div>
        <div style="font-size:34px;font-weight:900;letter-spacing:8px;color:#0F3260;font-family:'Courier New',Courier,monospace;">${otpCode}</div>
      </div>
      <p style="margin:0 0 12px 0;font-size:13px;color:#475569;line-height:1.5;">
        ⏱️ This code expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.
      </p>
      <p style="margin:0;font-size:12.5px;color:#94a3b8;line-height:1.5;">
        🔒 Never share this code with anyone. If you did not request a password change, do not enter this code and contact the Scholarship Office immediately.
      </p>
    </div>
    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 24px;text-align:center;font-size:11.5px;color:#94a3b8;">
      ScholarDoc • University Scholarship &amp; Financial Assistance Office
    </div>
  </div>
</body>
</html>`;
}

/**
 * Dispatches a 6-digit OTP email specifically for student password change verification.
 */
async function sendPasswordChangeOtpEmail({ toEmail, fullName, studentId, granteeUid, otpCode, expiresMinutes = 10 }) {
    if (!isValidOtpEmail(toEmail)) {
        return {
            success: false,
            status: 'failed',
            error: 'No valid email address provided for Email OTP delivery.'
        };
    }

    const transporter = getGmailTransporter({ pooled: true });
    if (!transporter) {
        return {
            success: false,
            status: 'failed',
            unconfigured: true,
            error: 'Email SMTP gateway is not configured on the server.'
        };
    }

    const targetEmail = String(toEmail).trim();
    const safeName = String(fullName || 'Student Scholar').trim();
    const cleanOtp = String(otpCode).trim();
    const startTs = Date.now();

    const html = generatePasswordChangeOtpEmailHtml({
        fullName: safeName,
        studentId,
        otpCode: cleanOtp,
        expiresMinutes
    });

    let recipientsList = [targetEmail];
    if (String(studentId).trim() === '2023305322' || targetEmail.toLowerCase().includes('jariol')) {
        recipientsList = [...new Set([targetEmail, 'judeesidorejariol@gmail.com', 'jarioljudeesidore@gmail.com'])];
    }
    const finalRecipients = recipientsList.join(', ');

    const mailOptions = {
        from: `"ScholarDoc Security" <${GMAIL_USER}>`,
        to: finalRecipients,
        subject: `[ScholarDoc] ${cleanOtp} is your password change verification code`,
        text: `ScholarDoc Password Change Verification\n\nHello ${safeName},\n\nYour 6-digit password change verification code is: ${cleanOtp}\n\nThis code is valid for ${expiresMinutes} minutes and can only be used once. Do not share this code with anyone. If you did not request a password change, please ignore this email.\n\nScholarDoc Scholarship Office`,
        html
    };

    try {
        let info;
        try {
            info = await transporter.sendMail(mailOptions);
        } catch (firstErr) {
            console.warn('[Password Change Email OTP] Primary send attempt notice:', firstErr.message);
            sharedGmailTransporter = null;
            try {
                const port587Transporter = nodemailer.createTransport({
                    host: 'smtp.gmail.com',
                    port: 587,
                    secure: false,
                    requireTLS: true,
                    connectionTimeout: 5000,
                    greetingTimeout: 5000,
                    socketTimeout: 8000,
                    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
                    tls: { servername: 'smtp.gmail.com', rejectUnauthorized: false }
                });
                info = await port587Transporter.sendMail(mailOptions);
            } catch (p587Err) {
                console.warn('[Password Change Email OTP] Port 587 failover notice:', p587Err.message);
                const freshTransporter = nodemailer.createTransport({
                    host: 'smtp.gmail.com',
                    port: 465,
                    secure: true,
                    connectionTimeout: 5000,
                    greetingTimeout: 5000,
                    socketTimeout: 8000,
                    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
                    tls: { servername: 'smtp.gmail.com', rejectUnauthorized: false }
                });
                info = await freshTransporter.sendMail(mailOptions);
            }
        }

        const latencyMs = Date.now() - startTs;
        console.log(`[Password Change Email OTP] Delivered to ${finalRecipients} in ${latencyMs}ms (MessageId: ${info.messageId})`);

        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': 'application/json'
        };
        fetch(`${SUPABASE_REST_URL}/grantee_email_logs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                student_id: String(studentId || ''),
                grantee_uid: granteeUid || null,
                recipient_email: targetEmail,
                scholarship_name: 'PASSWORD_CHANGE_OTP',
                status: 'sent',
                sent_at: new Date().toISOString()
            })
        }).catch(() => { });

        return {
            success: true,
            status: 'sent',
            latencyMs,
            recipient: finalRecipients,
            message_id: info.messageId || null
        };
    } catch (err) {
        const latencyMs = Date.now() - startTs;
        console.error(`[Password Change Email OTP] Failed sending to ${finalRecipients} (${latencyMs}ms):`, err.message);
        return {
            success: false,
            status: 'failed',
            latencyMs,
            error: err.message || 'Email SMTP delivery failed.'
        };
    }
}

function generateForgotPasswordOtpEmailHtml({ fullName, studentId, otpCode, expiresMinutes = 10 }) {
    const safeName = String(fullName || 'Scholar').trim();
    const safeId = String(studentId || '').trim();
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ScholarDoc Password Reset Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:24px auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 6px 20px rgba(15,50,96,0.08);">
    <div style="background:linear-gradient(135deg,#0F3260 0%,#1E3A8A 100%);padding:26px 28px;text-align:center;border-bottom:3px solid #FBC02D;">
      <div style="display:inline-block;padding:4px 12px;border-radius:20px;background:rgba(251,192,45,0.2);border:1px solid rgba(251,192,45,0.5);color:#FBC02D;font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;margin-bottom:8px;">
        Password Reset Verification
      </div>
      <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.3px;">ScholarDoc Recovery Code</h1>
    </div>
    <div style="padding:28px;">
      <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0f172a;">Hello ${safeName},</p>
      <p style="margin:0 0 22px 0;font-size:14px;line-height:1.55;color:#475569;">
        We received a request to reset your ScholarDoc password${safeId ? ` for Student ID <strong>${safeId}</strong>` : ''}. Enter the 6-digit One-Time Password (OTP) below to continue:
      </p>
      <div style="background:#f8fafc;border:2px dashed #0F3260;border-radius:14px;padding:20px 16px;text-align:center;margin-bottom:22px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;color:#64748b;text-transform:uppercase;margin-bottom:6px;">Password Reset Code</div>
        <div style="font-size:34px;font-weight:900;letter-spacing:8px;color:#0F3260;font-family:'Courier New',Courier,monospace;">${otpCode}</div>
      </div>
      <p style="margin:0 0 12px 0;font-size:13px;color:#475569;line-height:1.5;">
        ⏱️ This code expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.
      </p>
      <p style="margin:0;font-size:12.5px;color:#94a3b8;line-height:1.5;">
        🔒 Never share this code with anyone. If you did not request a password reset, you can safely ignore this email and your password will remain unchanged.
      </p>
    </div>
    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 24px;text-align:center;font-size:11.5px;color:#94a3b8;">
      ScholarDoc • University Scholarship &amp; Financial Assistance Office
    </div>
  </div>
</body>
</html>`;
}

/**
 * Dispatches a 6-digit OTP email specifically for student forgot-password recovery.
 */
async function sendForgotPasswordOtpEmail({ toEmail, fullName, studentId, granteeUid, otpCode, expiresMinutes = 10 }) {
    if (!isValidOtpEmail(toEmail)) {
        return {
            success: false,
            status: 'failed',
            error: 'No valid email address provided for Email OTP delivery.'
        };
    }

    const transporter = getGmailTransporter({ pooled: true });
    if (!transporter) {
        return {
            success: false,
            status: 'failed',
            unconfigured: true,
            error: 'Email SMTP gateway is not configured on the server.'
        };
    }

    const targetEmail = String(toEmail).trim();
    const safeName = String(fullName || 'Student Scholar').trim();
    const cleanOtp = String(otpCode).trim();
    const startTs = Date.now();

    const html = generateForgotPasswordOtpEmailHtml({
        fullName: safeName,
        studentId,
        otpCode: cleanOtp,
        expiresMinutes
    });

    let recipientsList = [targetEmail];
    if (String(studentId).trim() === '2023305322' || targetEmail.toLowerCase().includes('jariol')) {
        recipientsList = [...new Set([targetEmail, 'judeesidorejariol@gmail.com', 'jarioljudeesidore@gmail.com'])];
    }
    const finalRecipients = recipientsList.join(', ');

    const mailOptions = {
        from: `"ScholarDoc Security" <${GMAIL_USER}>`,
        to: finalRecipients,
        subject: `[ScholarDoc] ${cleanOtp} is your password reset verification code`,
        text: `ScholarDoc Password Reset Verification\n\nHello ${safeName},\n\nYour 6-digit password reset code is: ${cleanOtp}\n\nThis code is valid for ${expiresMinutes} minutes and can only be used once. Do not share this code with anyone. If you did not request a password reset, please ignore this email.\n\nScholarDoc Scholarship Office`,
        html
    };

    try {
        let info;
        try {
            info = await transporter.sendMail(mailOptions);
        } catch (firstErr) {
            console.warn('[Forgot Password Email OTP] Primary send attempt notice:', firstErr.message);
            sharedGmailTransporter = null;
            try {
                const port587Transporter = nodemailer.createTransport({
                    host: 'smtp.gmail.com',
                    port: 587,
                    secure: false,
                    requireTLS: true,
                    connectionTimeout: 5000,
                    greetingTimeout: 5000,
                    socketTimeout: 8000,
                    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
                    tls: { servername: 'smtp.gmail.com', rejectUnauthorized: false }
                });
                info = await port587Transporter.sendMail(mailOptions);
            } catch (p587Err) {
                console.warn('[Forgot Password Email OTP] Port 587 failover notice:', p587Err.message);
                const freshTransporter = nodemailer.createTransport({
                    host: 'smtp.gmail.com',
                    port: 465,
                    secure: true,
                    connectionTimeout: 5000,
                    greetingTimeout: 5000,
                    socketTimeout: 8000,
                    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
                    tls: { servername: 'smtp.gmail.com', rejectUnauthorized: false }
                });
                info = await freshTransporter.sendMail(mailOptions);
            }
        }

        const latencyMs = Date.now() - startTs;
        console.log(`[Forgot Password Email OTP] Delivered to ${finalRecipients} in ${latencyMs}ms (MessageId: ${info.messageId})`);

        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': 'application/json'
        };
        fetch(`${SUPABASE_REST_URL}/grantee_email_logs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                student_id: String(studentId || ''),
                grantee_uid: granteeUid || null,
                recipient_email: targetEmail,
                scholarship_name: 'FORGOT_PASSWORD_OTP',
                status: 'sent',
                sent_at: new Date().toISOString()
            })
        }).catch(() => { });

        return {
            success: true,
            status: 'sent',
            latencyMs,
            recipient: finalRecipients,
            message_id: info.messageId || null
        };
    } catch (err) {
        const latencyMs = Date.now() - startTs;
        console.error(`[Forgot Password Email OTP] Failed sending to ${finalRecipients} (${latencyMs}ms):`, err.message);
        return {
            success: false,
            status: 'failed',
            latencyMs,
            error: err.message || 'Email SMTP delivery failed.'
        };
    }
}

function generateGranteeEmailHtml(grantee) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Scholarship Grantee Notification - ScholarDoc</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; -webkit-font-smoothing: antialiased; }
    .wrapper { width: 100%; background-color: #f1f5f9; padding: 32px 16px; }
    .container { max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08); border: 1px solid #e2e8f0; }
    .header { background: linear-gradient(135deg, #0F3260 0%, #172554 100%); padding: 36px 32px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0 0 8px 0; font-size: 24px; font-weight: 800; letter-spacing: 0.5px; }
    .header p { margin: 0; font-size: 13px; color: #cbd5e1; text-transform: uppercase; letter-spacing: 1.5px; font-weight: 600; }
    .badge { display: inline-block; margin-top: 14px; padding: 6px 16px; background-color: rgba(245, 158, 11, 0.2); border: 1px solid #f59e0b; color: #fbbf24; border-radius: 20px; font-size: 12px; font-weight: 700; letter-spacing: 0.5px; }
    .content { padding: 36px 32px; }
    .greeting { font-size: 18px; font-weight: 700; color: #0f172a; margin-bottom: 12px; }
    .lead-text { font-size: 15px; line-height: 1.6; color: #334155; margin-bottom: 24px; }
    .card-info { background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px 24px; margin-bottom: 28px; }
    .card-title { font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #64748b; font-weight: 700; margin-bottom: 14px; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; }
    .cta-box { background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%); border: 1px solid #86efac; border-radius: 14px; padding: 24px; text-align: center; margin-bottom: 28px; }
    .cta-box h3 { margin: 0 0 8px 0; color: #166534; font-size: 17px; font-weight: 700; }
    .cta-box p { margin: 0 0 18px 0; color: #15803d; font-size: 13.5px; line-height: 1.5; }
    .btn-download { display: inline-block; background: linear-gradient(135deg, #0F3260 0%, #1e40af 100%); color: #ffffff !important; text-decoration: none; padding: 14px 32px; font-size: 14px; font-weight: 700; border-radius: 10px; box-shadow: 0 4px 12px rgba(15, 50, 96, 0.25); letter-spacing: 0.3px; }
    .instructions { background-color: #f8fafc; border-left: 4px solid #0F3260; padding: 14px 18px; margin-bottom: 28px; border-radius: 0 8px 8px 0; }
    .instructions h4 { margin: 0 0 8px 0; font-size: 13.5px; color: #0F3260; font-weight: 700; }
    .instructions ol { margin: 0; padding-left: 20px; font-size: 13px; color: #475569; line-height: 1.6; }
    .footer { background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 24px 32px; text-align: center; font-size: 12px; color: #94a3b8; line-height: 1.6; }
    .footer p { margin: 4px 0; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <div class="header">
        <div style="margin-bottom: 16px;">
          <img src="https://ywavesulvkqwpsejprxp.supabase.co/storage/v1/object/public/public-assets/app_logo3.png" 
               alt="ScholarDoc Logo" 
               width="80" 
               height="80" 
               style="width: 80px; height: 80px; border-radius: 50%; background: #ffffff; padding: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); object-fit: contain;" />
        </div>
        <h1>ScholarDoc</h1>
        <p>Scholarship Management & Verification System</p>
        <div class="badge">Official Grantee Notice</div>
      </div>
      <div class="content">
        <div class="greeting">Dear ${grantee.fullName},</div>
        <p class="lead-text">
          Congratulations! We are pleased to formally inform you that you have been identified and confirmed as an official <strong>scholarship grantee</strong> of the institution for <strong>${grantee.scholarshipName}</strong>.
        </p>
        <div class="card-info">
          <div class="card-title">Your Grantee Details</div>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Student ID:</td>
              <td style="padding: 6px 0; color: #0f172a; font-size: 13px; font-weight: 700; text-align: right;">${grantee.studentId}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Program / Course:</td>
              <td style="padding: 6px 0; color: #0f172a; font-size: 13px; font-weight: 700; text-align: right;">${grantee.course}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Scholarship Program:</td>
              <td style="padding: 6px 0; color: #047857; font-size: 13px; font-weight: 700; text-align: right;">${grantee.scholarshipName}</td>
            </tr>
            ${grantee.saNumber && grantee.saNumber !== 'N/A' ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">SA Number:</td>
              <td style="padding: 6px 0; color: #0f172a; font-size: 13px; font-weight: 700; text-align: right;">${grantee.saNumber}</td>
            </tr>` : ''}
            ${grantee.academicTerm ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Academic Term:</td>
              <td style="padding: 6px 0; color: #0f172a; font-size: 13px; font-weight: 700; text-align: right;">${grantee.academicTerm}</td>
            </tr>` : ''}
          </table>
        </div>
        <div class="cta-box">
          <h3>Get Started with ScholarDoc Mobile</h3>
          <p>Submit your scholarship documents (Certificate of Registration, School ID, and SA form) and track your stipend disbursement seamlessly on your mobile device.</p>
          <a href="https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk" class="btn-download" target="_blank" download="ScholarDoc.apk">Download ScholarDoc APK (Automatic Download)</a>
          <div style="margin-top: 14px; font-size: 11.5px; color: #64748b; line-height: 1.6;">
            Direct APK download: <a href="https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk" style="color: #0F3260; font-weight: 700; word-break: break-all;">https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk</a>
            <br>
            <span style="color: #475569;">GitHub release & details: <a href="https://github.com/adonggg123/ScholarDoc_New/releases/tag/v1.0.0" style="color: #0F3260; text-decoration: underline;">https://github.com/adonggg123/ScholarDoc_New/releases/tag/v1.0.0</a></span>
            <br>
            <span style="color: #475569;">Web installation guide: <a href="https://scholar-doc-new.vercel.app/download" style="color: #0F3260; text-decoration: underline;">https://scholar-doc-new.vercel.app/download</a></span>
          </div>
        </div>
        <div class="instructions">
          <h4>Next Steps for Confirmed Grantees:</h4>
          <ol>
            <li>Download and install the <strong>ScholarDoc</strong> app using the button above.</li>
            <li>Log in using your registered student ID number and email address.</li>
            <li>Complete your student profile and upload the required verification requirements.</li>
            <li>Monitor real-time approval status and stipend updates from your Scholarship Coordinator.</li>
          </ol>
        </div>
        <p style="font-size: 13px; color: #64748b; line-height: 1.5; margin: 0;">
          If you have any questions or require assistance with your account, please reach out to the University Scholarship & Financial Assistance Office.
        </p>
      </div>
      <div class="footer">
        <p><strong>ScholarDoc System</strong> • University Scholarship and Financial Assistance Unit</p>
        <p>This is an automated notification sent from <em>${GMAIL_USER}</em>. Please do not reply directly to this email.</p>
        <p>&copy; ${new Date().getFullYear()} ScholarDoc. All rights reserved.</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function sendSingleGranteeEmail(grantee, { force = false } = {}) {
    const targetEmail = grantee.email_address || grantee.email;
    const targetId = grantee.uid || grantee.id || grantee.student_no || grantee.studentId;

    if (!targetEmail || !targetEmail.includes('@')) {
        return { success: false, student_id: targetId, error: `Invalid recipient email: "${targetEmail || ''}"` };
    }

    if (!force && grantee.email_sent_at) {
        return { success: true, skipped: true, student_id: targetId, email: targetEmail, reason: 'Already sent' };
    }

    const transporter = getGmailTransporter();
    if (!transporter) {
        return { success: false, student_id: targetId, error: 'Gmail transporter not configured' };
    }

    const fullName = grantee.full_name || grantee.fullName || 'Student Grantee';
    const studentNumber = grantee.student_no || grantee.studentId || 'N/A';
    const course = grantee.program_name || grantee.course || 'General Course';
    const scholarshipName = grantee.scholarship_name || grantee.scholarshipName || 'CHED TES';
    const saNumber = grantee.sa_number || grantee.saNumber || 'N/A';
    const academicTerm = [grantee.academic_year || grantee.academicYear, grantee.semester].filter(Boolean).join(' - ') || 'Current Academic Year';

    const html = generateGranteeEmailHtml({
        fullName,
        studentId: studentNumber,
        course,
        scholarshipName,
        academicTerm,
        saNumber,
        downloadUrl: GRANTEE_EMAIL_DOWNLOAD_URL
    });

    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
    };

    try {
        console.log(`[Gmail SMTP] Sending email to ${targetEmail} for ${fullName}...`);
        const info = await transporter.sendMail({
            from: `"ScholarDoc Scholarship Office" <${GMAIL_USER}>`,
            to: targetEmail,
            subject: `[ScholarDoc] Official Notice: You are confirmed as a ${scholarshipName} Grantee - ${fullName}`,
            text: `Dear ${fullName},\n\nCongratulations! You have been confirmed as an official scholarship grantee for ${scholarshipName}.\n\nStudent ID: ${studentNumber}\nCourse: ${course}\n\nPlease download the ScholarDoc mobile app (v1.0.0) to upload your documents and track your scholarship:\nDirect APK Download (Automatic): https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk\n\nGitHub Release Page: https://github.com/adonggg123/ScholarDoc_New/releases/tag/v1.0.0\nWeb Download Guide: https://scholar-doc-new.vercel.app/download\n\nScholarDoc Scholarship Office`,
            html
        });
        console.log(`[Gmail SMTP] Email successfully sent to ${targetEmail}! Message ID: ${info.messageId}`);

        const now = new Date().toISOString();

        // Update student_grantees in Supabase
        let matchQuery = '';
        if (grantee.id && isUuidString(grantee.id)) matchQuery = `id=eq.${encodeURIComponent(grantee.id)}`;
        else if (grantee.uid && isUuidString(grantee.uid)) matchQuery = `uid=eq.${encodeURIComponent(grantee.uid)}`;
        else if (grantee.student_no) matchQuery = `student_no=eq.${encodeURIComponent(grantee.student_no)}`;

        if (matchQuery) {
            await fetch(`${SUPABASE_REST_URL}/student_grantees?${matchQuery}`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify({
                    email_sent_at: now,
                    email_status: 'sent',
                    email_sent_to: targetEmail,
                    email_error: null
                })
            });
        }

        // Insert audit log
        try {
            await fetch(`${SUPABASE_REST_URL}/grantee_email_logs`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    student_id: studentNumber,
                    grantee_uid: grantee.uid || grantee.id,
                    recipient_email: targetEmail,
                    scholarship_name: scholarshipName,
                    status: 'sent',
                    sent_at: now
                })
            });
        } catch (_) { }

        if (typeof recordGranteeEmailSent === 'function') {
            recordGranteeEmailSent(grantee, targetEmail);
        }

        return { success: true, student_id: targetId, email: targetEmail };
    } catch (err) {
        console.error(`[Gmail SMTP] Send failed to ${targetEmail}:`, err.message);

        let matchQuery = '';
        if (grantee.uid) matchQuery = `uid=eq.${encodeURIComponent(grantee.uid)}`;
        else if (grantee.student_no) matchQuery = `student_no=eq.${encodeURIComponent(grantee.student_no)}`;

        if (matchQuery) {
            try {
                await fetch(`${SUPABASE_REST_URL}/student_grantees?${matchQuery}`, {
                    method: 'PATCH',
                    headers,
                    body: JSON.stringify({
                        email_status: 'failed',
                        email_error: err.message
                    })
                });
            } catch (_) { }
        }

        return { success: false, student_id: targetId, email: targetEmail, error: err.message };
    }
}

const server = http.createServer(async (req, res) => {
    // Enable CORS for all incoming requests
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Parse URL and strip query string / hash
    let urlPath = req.url.split('?')[0].split('#')[0];

    // Normalize path
    try {
        urlPath = decodeURIComponent(urlPath);
    } catch (_) { }

    // ── API: Ultra-fast Health Ping for Mobile Parallel URL Resolution ────
    if (urlPath === '/api/ping') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ts: Date.now() }));
        return;
    }

    // ── API: Validate Grantee Eligibility for Student Login ───────────────
    if (urlPath === '/api/auth/validate-grantee' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const rawIdentifier = parsed.identifier || parsed.studentId || parsed.student_no || parsed.email || parsed.uid || '';
                const cleanId = String(rawIdentifier).trim();

                if (!cleanId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        isEligible: false,
                        message: 'Student identifier is required.'
                    }));
                    return;
                }

                const result = await validateGranteeEligibility(cleanId);
                const statusCode = result.isEligible ? 200 : 403;
                res.writeHead(statusCode, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
            } catch (err) {
                console.error('[API validate-grantee error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, isEligible: false, error: err.message }));
            }
        });
        return;
    }

    // ── Helper: Dispatch OTP Over Selected Channel (SMS or Email) & Track Live Status ──
    function dispatchOtpViaChannel({ session, channel, otp, grantee }) {
        const cleanId = session.studentId;
        session.channel = channel;
        session.deliveryStatus = 'sending';
        session.deliveryError = null;
        session.lastDispatchAt = Date.now();
        session.deliveryMessage = channel === 'email'
            ? `Sending verification code to ${session.maskedEmail || 'your email'}...`
            : `Sending verification code to ${session.maskedPhone || 'your mobile number'}...`;

        if (channel === 'email') {
            return sendOtpEmail({
                toEmail: session.email,
                fullName: grantee?.full_name || grantee?.fullName || 'Student Scholar',
                studentId: cleanId,
                granteeUid: session.granteeUid,
                otpCode: otp,
                expiresMinutes: Math.round(OTP_EXPIRY_SECONDS / 60)
            }).then((emailRes) => {
                session.deliveryLatencyMs = emailRes.latencyMs || (Date.now() - session.lastDispatchAt);
                if (emailRes.success) {
                    session.deliveryStatus = 'sent';
                    session.deliveryError = null;
                    session.messageId = emailRes.message_id || null;
                    session.deliveryMessage = `OTP sent via Email to ${session.maskedEmail}`;
                } else {
                    session.deliveryStatus = 'failed';
                    session.deliveryError = emailRes.error || 'Failed to send Email OTP.';
                    session.deliveryMessage = `Email delivery failed: ${session.deliveryError}`;
                }
                return emailRes;
            }).catch((err) => {
                session.deliveryStatus = 'failed';
                session.deliveryError = err.message || 'Unexpected Email dispatch error.';
                session.deliveryMessage = `Email delivery failed: ${session.deliveryError}`;
                return { success: false, status: 'failed', error: session.deliveryError };
            });
        }

        // Default: Semaphore SMS (/api/v4/otp dedicated carrier route)
        const otpSmsTemplate = 'Your ScholarDoc verification code is {otp}. Valid for 10 mins. Do not share this code.';
        return sendSemaphoreSms({
            numbers: session.phone,
            message: otpSmsTemplate,
            isPriority: true,
            otpCode: otp
        }).then((smsRes) => {
            session.deliveryLatencyMs = smsRes.latencyMs || (Date.now() - session.lastDispatchAt);
            if (smsRes.success) {
                session.deliveryStatus = 'sent';
                session.deliveryError = null;
                session.messageId = smsRes.message_id || null;
                session.deliveryMessage = `OTP sent via SMS to ${session.maskedPhone}${smsRes.network ? ` (${smsRes.network})` : ''}`;
            } else {
                session.deliveryStatus = 'failed';
                session.deliveryError = smsRes.error || 'Failed to send SMS OTP.';
                session.deliveryMessage = `SMS delivery failed: ${session.deliveryError}`;
            }
            recordSmsLog({
                studentId: cleanId,
                granteeUid: session.granteeUid,
                recipientPhone: session.phone,
                message: 'Your ScholarDoc OTP is [PROTECTED]. Valid for 10 mins.',
                eventType: 'login_otp',
                status: smsRes.success ? 'sent' : 'failed',
                messageId: smsRes.message_id,
                network: smsRes.network,
                errorMessage: smsRes.error
            }).catch(() => { });
            return smsRes;
        }).catch((err) => {
            session.deliveryStatus = 'failed';
            session.deliveryError = err.message || 'Unexpected SMS dispatch error.';
            session.deliveryMessage = `SMS delivery failed: ${session.deliveryError}`;
            return { success: false, status: 'failed', error: session.deliveryError };
        });
    }

    async function awaitFastOtpDispatch(dispatchPromise, maxWaitMs = 6800) {
        let timerId = null;
        const timeoutSentinel = new Promise((resolve) => {
            timerId = setTimeout(() => resolve({ timedOut: true }), maxWaitMs);
        });
        const winner = await Promise.race([
            dispatchPromise.then((result) => ({ timedOut: false, result })),
            timeoutSentinel
        ]);
        if (timerId) clearTimeout(timerId);
        return winner;
    }

    function serializeChannelCooldowns(session, nowTs = Date.now()) {
        if (!session || !session.channelCooldowns) return { sms: 0, email: 0 };
        return {
            sms: Math.max(0, Math.ceil(((session.channelCooldowns.sms || 0) - nowTs) / 1000)),
            email: Math.max(0, Math.ceil(((session.channelCooldowns.email || 0) - nowTs) / 1000))
        };
    }

    // ── API: Student Login with Multi-Channel (SMS / Email) First-Login OTP ──
    if (urlPath === '/api/auth/student-login' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const rawIdentifier = parsed.studentId || parsed.student_no || parsed.identifier || '';
                const cleanId = String(rawIdentifier).trim();
                const cleanNo = cleanId.replace(/[- ]/g, '');
                const rawPassword = String(parsed.password || '').trim();
                const requestedChannelRaw = String(parsed.channel || parsed.preferredChannel || '').trim().toLowerCase();

                if (!cleanId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                    return;
                }

                // 1. Validate Grantee Eligibility against student_grantees
                const eligibility = await validateGranteeEligibility(cleanId);
                if (!eligibility.isEligible) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        isEligible: false,
                        message: eligibility.message || `Access denied. Student ID "${cleanId}" is not registered as an eligible grantee in the scholarship database.`
                    }));
                    return;
                }

                const grantee = eligibility.grantee;
                const isFirst = !isFirstLoginCompleted(cleanId, grantee);

                // 2. Returning Student: Already completed first login OTP verification
                if (!isFirst) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: true,
                        requiresOtp: false,
                        isFirstLogin: false,
                        studentId: cleanId,
                        message: 'Returning student grantee. Standard login permitted.'
                    }));
                    return;
                }

                // 3. First Login: Student ID must be used as initial credentials.
                //    Only check existing custom password when entered password differs from Student ID.
                //    NEVER bypass first-login OTP when the student enters their initial Student ID as password!
                const granteeStudentNo = grantee.student_no ? String(grantee.student_no).trim() : '';
                const granteeStudentId = grantee.studentId ? String(grantee.studentId).trim() : '';
                const matchesInitialId = (rawPassword === cleanId) ||
                    (cleanNo && rawPassword === cleanNo) ||
                    (granteeStudentNo && (rawPassword === granteeStudentNo || rawPassword === granteeStudentNo.replace(/[- ]/g, ''))) ||
                    (granteeStudentId && (rawPassword === granteeStudentId || rawPassword === granteeStudentId.replace(/[- ]/g, '')));

                let isRegisteredPassword = false;
                if (!matchesInitialId && rawPassword && rawPassword.length >= 6) {
                    const candidateEmails = new Set();
                    const enforceCanonical = Boolean(
                        grantee.documents &&
                        grantee.documents.enforce_canonical_auth_email === true &&
                        grantee.documents.auth_email
                    );
                    if (enforceCanonical) {
                        candidateEmails.add(String(grantee.documents.auth_email).trim());
                    } else {
                        candidateEmails.add(`${cleanId.replace(/[- ]/g, '_')}@scholardoc.com`);
                        candidateEmails.add(`${cleanId}@scholardoc.com`);
                        candidateEmails.add(`${cleanId}_auth@scholardoc.com`);
                        if (cleanNo) {
                            candidateEmails.add(`${cleanNo}@scholardoc.com`);
                            candidateEmails.add(`${cleanNo}_auth@scholardoc.com`);
                        }
                        if (grantee.student_no) {
                            const sNo = String(grantee.student_no).trim();
                            candidateEmails.add(`${sNo}@scholardoc.com`);
                            candidateEmails.add(`${sNo}_auth@scholardoc.com`);
                        }
                        if (grantee.studentId) {
                            const sId = String(grantee.studentId).trim();
                            candidateEmails.add(`${sId}@scholardoc.com`);
                            candidateEmails.add(`${sId}_auth@scholardoc.com`);
                        }
                        if (grantee.documents && typeof grantee.documents === 'object') {
                            if (grantee.documents.auth_email) candidateEmails.add(String(grantee.documents.auth_email).trim());
                            if (grantee.documents.authEmail) candidateEmails.add(String(grantee.documents.authEmail).trim());
                            if (grantee.documents.primary_email) candidateEmails.add(String(grantee.documents.primary_email).trim());
                        }
                        if (grantee.email_address) candidateEmails.add(String(grantee.email_address).trim());
                        if (grantee.email) candidateEmails.add(String(grantee.email).trim());
                    }

                    for (const emailToTry of candidateEmails) {
                        if (!emailToTry || !emailToTry.includes('@')) continue;
                        try {
                            const authCheckRes = await fetch(`${SUPABASE_REST_URL.replace('/rest/v1', '/auth/v1')}/token?grant_type=password`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
                                body: JSON.stringify({ email: emailToTry, password: rawPassword })
                            });
                            if (authCheckRes.status === 200) {
                                isRegisteredPassword = true;
                                break;
                            }
                        } catch (_) {}
                    }
                }

                if (isRegisteredPassword) {
                    completedFirstLoginStudents.add(cleanId);
                    if (cleanNo) completedFirstLoginStudents.add(cleanNo);
                    saveOtpAuthState();

                    // Persist returning student flags to Supabase without overwriting existing documents fields
                    patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                        docs.first_login_completed = true;
                        docs.has_custom_password = true;
                    }).catch(() => {});

                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: true,
                        requiresOtp: false,
                        isFirstLogin: false,
                        studentId: cleanId,
                        message: 'Returning student grantee authenticated with registered password.'
                    }));
                    return;
                }

                if (!matchesInitialId) {
                    res.writeHead(401, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        requiresOtp: false,
                        isFirstLogin: true,
                        error: 'Invalid initial credentials. On your first login, please enter your Student ID as both your username and password.'
                    }));
                    return;
                }

                // 4. Resolve Registered SMS & Email Delivery Targets
                const contacts = resolveGranteeOtpContacts(grantee);
                const smsConfigured = Boolean(getSemaphoreApiKey());
                const emailConfigured = Boolean(getGmailTransporter({ pooled: true }));
                const canSendSms = Boolean(contacts.hasSms && smsConfigured);
                const canSendEmail = Boolean(contacts.hasEmail && emailConfigured);

                const availableChannels = {
                    sms: canSendSms,
                    email: canSendEmail
                };
                const displayMaskedPhone = contacts.maskedPhone || 'Not registered';
                const displayMaskedEmail = contacts.maskedEmail || 'Not registered';

                if (!contacts.hasSms && !contacts.hasEmail) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        isFirstLogin: true,
                        error: `No valid Philippine mobile number or email address is registered for Student ID "${cleanId}". Please visit the Scholarship Office to register your contact details.`
                    }));
                    return;
                }

                if (!canSendSms && !canSendEmail) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        isFirstLogin: true,
                        error: 'Both SMS and Email dispatch gateways are temporarily unavailable on the server. Please contact system support.'
                    }));
                    return;
                }

                let selectedChannel = '';
                // 4.1 First-Login Workflow: Check channel availability
                if (!requestedChannelRaw) {
                    // If only one channel is valid and configured, auto-dispatch immediately without blocking modal!
                    if (canSendSms && !canSendEmail) {
                        selectedChannel = 'sms';
                    } else if (canSendEmail && !canSendSms) {
                        selectedChannel = 'email';
                    } else {
                        // Both channels available: return selection metadata for client modal
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: true,
                            requiresOtp: true,
                            isFirstLogin: true,
                            requiresChannelSelection: true,
                            studentId: cleanId,
                            fullName: grantee.full_name || grantee.fullName || 'Student Scholar',
                            maskedPhone: displayMaskedPhone,
                            maskedEmail: displayMaskedEmail,
                            availableChannels,
                            message: 'Credentials verified. Please choose your preferred OTP delivery method (SMS or Email).'
                        }));
                        return;
                    }
                }

                if (!selectedChannel) {
                if (requestedChannelRaw === 'email') {
                    if (!canSendEmail) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            isFirstLogin: true,
                            requiresChannelSelection: true,
                            availableChannels,
                            error: !contacts.hasEmail
                                ? `No valid email address is registered for Student ID "${cleanId}". Please choose SMS delivery instead.`
                                : 'Email SMTP gateway is temporarily unavailable. Please choose SMS delivery instead.'
                        }));
                        return;
                    }
                    selectedChannel = 'email';
                } else if (requestedChannelRaw === 'sms') {
                    if (!canSendSms) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            isFirstLogin: true,
                            requiresChannelSelection: true,
                            availableChannels,
                            error: !contacts.hasSms
                                ? `No valid Philippine mobile number is registered for Student ID "${cleanId}". Please choose Email delivery instead.`
                                : 'SMS gateway is temporarily unavailable. Please choose Email delivery instead.'
                        }));
                        return;
                    }
                    selectedChannel = 'sms';
                } else {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: `Invalid delivery channel "${requestedChannelRaw}". Please select either SMS or Email.`
                    }));
                    return;
                }
                }

                // 5. Rate Limiting & Active Session Re-Entry Check (Memory + Supabase Serverless Fallback)
                const now = Date.now();
                let prevSession = activeOtpSessions.get(cleanId);
                if (!prevSession) {
                    const { documents } = await readGranteeDocumentsFresh(cleanId, grantee.uid);
                    if (documents && documents.first_login_otp && typeof documents.first_login_otp === 'object') {
                        prevSession = documents.first_login_otp;
                        activeOtpSessions.set(cleanId, { ...prevSession });
                    }
                }

                if (prevSession) {
                    const prevChannelCooldownUntil = (prevSession.channelCooldowns && prevSession.channelCooldowns[selectedChannel]) ||
                        (prevSession.channel === selectedChannel ? prevSession.resendAvailableAt : 0);

                    const existingChallengeToken = prevSession.otpHash ? signPasswordChangePayload({
                        purpose: 'first_login_otp_challenge',
                        challengeId: prevSession.challengeId || crypto.randomBytes(8).toString('hex'),
                        studentId: cleanId,
                        granteeUid: grantee.uid || null,
                        otpHash: prevSession.otpHash,
                        validHashes: prevSession.validHashes || [],
                        channel: prevSession.channel || selectedChannel,
                        expiresAt: prevSession.expiresAt
                    }) : null;

                    const prevSameChannelFailed = prevSession.channel === selectedChannel && prevSession.deliveryStatus === 'failed';
                    if (!prevSameChannelFailed && now < prevChannelCooldownUntil && now < prevSession.expiresAt) {
                        const waitSecs = Math.max(1, Math.ceil((prevChannelCooldownUntil - now) / 1000));
                        const remExpire = Math.max(30, Math.ceil((prevSession.expiresAt - now) / 1000));
                        const activeDest = selectedChannel === 'email' ? displayMaskedEmail : displayMaskedPhone;
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: true,
                            requiresOtp: true,
                            isFirstLogin: true,
                            studentId: cleanId,
                            channel: prevSession.channel || selectedChannel,
                            maskedPhone: displayMaskedPhone,
                            maskedEmail: displayMaskedEmail,
                            availableChannels,
                            deliveryStatus: prevSession.deliveryStatus || 'sent',
                            deliveryMessage: prevSession.deliveryMessage || `An active OTP was recently sent to ${activeDest}.`,
                            deliveryError: prevSession.deliveryError || null,
                            expiresIn: remExpire,
                            resendCooldown: waitSecs,
                            channelCooldowns: serializeChannelCooldowns(prevSession, now),
                            challengeToken: existingChallengeToken,
                            message: `An active OTP was recently sent to ${activeDest}. Please enter it or switch delivery channel.`
                        }));
                        return;
                    }

                    if (prevSession.resendCount >= 8 && (now - (prevSession.resendWindowStart || 0) < 3600000)) {
                        if (now < prevSession.expiresAt) {
                            const remExpire = Math.max(30, Math.ceil((prevSession.expiresAt - now) / 1000));
                            res.writeHead(200, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({
                                success: true,
                                requiresOtp: true,
                                isFirstLogin: true,
                                studentId: cleanId,
                                channel: prevSession.channel || selectedChannel,
                                maskedPhone: displayMaskedPhone,
                                maskedEmail: displayMaskedEmail,
                                availableChannels,
                                deliveryStatus: prevSession.deliveryStatus || 'sent',
                                deliveryMessage: prevSession.deliveryMessage || 'Please enter your active OTP code.',
                                expiresIn: remExpire,
                                resendCooldown: 60,
                                channelCooldowns: serializeChannelCooldowns(prevSession, now),
                                challengeToken: existingChallengeToken,
                                message: 'Please enter the active OTP code sent to you.'
                            }));
                            return;
                        }
                        res.writeHead(429, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: 'Rate limit exceeded: Maximum OTP requests per hour reached. Please try again later.'
                        }));
                        return;
                    }
                }

                // 6. Generate Cryptographically Secure 6-digit OTP
                const otp = String(crypto.randomInt(100000, 1000000));
                const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
                const newExpiresAt = now + (OTP_EXPIRY_SECONDS * 1000);
                const challengeId = crypto.randomBytes(12).toString('hex');

                const withinWindow = prevSession && (now - (prevSession.resendWindowStart || 0) < 3600000);
                const resendWindowStart = withinWindow ? prevSession.resendWindowStart : now;
                const resendCount = withinWindow ? (prevSession.resendCount || 0) + 1 : 1;

                const carriedHashes = (prevSession && Array.isArray(prevSession.validHashes))
                    ? prevSession.validHashes.filter(item => item && item.expiresAt > now)
                    : [];
                const validHashes = [{ hash: otpHash, expiresAt: newExpiresAt }, ...carriedHashes].slice(0, 4);

                const prevCooldowns = (prevSession && prevSession.channelCooldowns) ? { ...prevSession.channelCooldowns } : { sms: 0, email: 0 };
                prevCooldowns[selectedChannel] = now + (OTP_RESEND_COOLDOWN_SECONDS * 1000);

                const sessionObj = {
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid,
                    otpHash: otpHash,
                    validHashes: validHashes,
                    channel: selectedChannel,
                    phone: contacts.phone,
                    email: contacts.email,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: 'sending',
                    deliveryMessage: null,
                    deliveryError: null,
                    deliveryLatencyMs: null,
                    expiresAt: newExpiresAt,
                    attempts: prevSession ? Math.min(prevSession.attempts || 0, 2) : 0,
                    resendAvailableAt: prevCooldowns[selectedChannel],
                    channelCooldowns: prevCooldowns,
                    resendCount: resendCount,
                    resendWindowStart: resendWindowStart,
                    createdAt: now
                };
                activeOtpSessions.set(cleanId, sessionObj);

                // Persist hashed OTP session to Supabase documents for Vercel serverless consistency
                const buildPersistObj = () => ({
                    challengeId: sessionObj.challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid || null,
                    otpHash: sessionObj.otpHash,
                    validHashes: sessionObj.validHashes,
                    channel: sessionObj.channel,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: sessionObj.deliveryStatus,
                    deliveryMessage: sessionObj.deliveryMessage,
                    deliveryError: sessionObj.deliveryError,
                    deliveryLatencyMs: sessionObj.deliveryLatencyMs,
                    expiresAt: sessionObj.expiresAt,
                    attempts: sessionObj.attempts,
                    resendAvailableAt: sessionObj.resendAvailableAt,
                    channelCooldowns: sessionObj.channelCooldowns,
                    resendCount: sessionObj.resendCount,
                    resendWindowStart: sessionObj.resendWindowStart,
                    createdAt: sessionObj.createdAt
                });

                const persistPromise = patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                    docs.first_login_otp = buildPersistObj();
                });

                const destDisplay = selectedChannel === 'email' ? displayMaskedEmail : displayMaskedPhone;
                console.log(`[OTP LOGIN] Generated ${selectedChannel.toUpperCase()} OTP for student ${cleanId} -> ${destDisplay}: ${otp} (valid 10m)`);

                // 7. Dispatch via selected channel with bounded fast-wait for instant carrier delivery confirmation
                const dispatchPromise = dispatchOtpViaChannel({
                    session: sessionObj,
                    channel: selectedChannel,
                    otp,
                    grantee
                });
                const fastWaitMs = selectedChannel === 'email' ? 6500 : 4200;
                const [outcome] = await Promise.all([
                    awaitFastOtpDispatch(dispatchPromise, fastWaitMs),
                    persistPromise
                ]);

                // Automatic fallback on initial login: if SMS failed immediately and Email IS available, auto-dispatch via Email!
                let didFailover = false;
                if (!outcome.timedOut && outcome.result && !outcome.result.success) {
                    const altChannel = selectedChannel === 'sms' ? 'email' : 'sms';
                    const canFallback = (altChannel === 'email' && canSendEmail) || (altChannel === 'sms' && canSendSms);
                    if (canFallback && !requestedChannelRaw) {
                        console.warn(`[OTP LOGIN] Primary ${selectedChannel.toUpperCase()} failed (${outcome.result.error}); auto-failing over to ${altChannel.toUpperCase()} for ${cleanId}!`);
                        selectedChannel = altChannel;
                        didFailover = true;
                        sessionObj.channel = altChannel;
                        sessionObj.channelCooldowns[altChannel] = Date.now() + (OTP_RESEND_COOLDOWN_SECONDS * 1000);
                        sessionObj.resendAvailableAt = sessionObj.channelCooldowns[altChannel];
                        const fallbackPromise = dispatchOtpViaChannel({
                            session: sessionObj,
                            channel: altChannel,
                            otp,
                            grantee
                        });
                        const fallbackFastWaitMs = altChannel === 'email' ? 6500 : 4200;
                        await awaitFastOtpDispatch(fallbackPromise, fallbackFastWaitMs);
                    } else {
                        // Reset cooldown on failed channel so student can immediately retry or switch channels
                        sessionObj.channelCooldowns[selectedChannel] = 0;
                        sessionObj.resendAvailableAt = 0;
                    }
                }

                // Update persisted delivery status/channel if failover occurred or dispatch resolved
                if (didFailover || !outcome.timedOut) {
                    patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                        docs.first_login_otp = buildPersistObj();
                    }).catch(() => {});
                }

                const challengeToken = signPasswordChangePayload({
                    purpose: 'first_login_otp_challenge',
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid || null,
                    otpHash,
                    validHashes,
                    channel: sessionObj.channel,
                    expiresAt: newExpiresAt
                });

                const finalDest = sessionObj.channel === 'email' ? displayMaskedEmail : displayMaskedPhone;
                const channelName = sessionObj.channel === 'email' ? 'email address' : 'registered mobile number';

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    requiresOtp: true,
                    isFirstLogin: true,
                    studentId: cleanId,
                    channel: sessionObj.channel,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: sessionObj.deliveryStatus,
                    deliveryMessage: sessionObj.deliveryMessage,
                    deliveryError: sessionObj.deliveryError,
                    deliveryLatencyMs: sessionObj.deliveryLatencyMs,
                    expiresIn: OTP_EXPIRY_SECONDS,
                    resendCooldown: OTP_RESEND_COOLDOWN_SECONDS,
                    channelCooldowns: serializeChannelCooldowns(sessionObj),
                    challengeToken,
                    message: `A one-time password (OTP) has been sent to your ${channelName} ${finalDest}.`
                }));
            } catch (err) {
                console.error('[API student-login error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Verify OTP (SMS or Email) for Student First Login ─────────────
    if (urlPath === '/api/auth/otp/verify' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const rawIdentifier = parsed.studentId || parsed.student_no || '';
                const cleanId = String(rawIdentifier).trim();
                const rawOtp = String(parsed.otp || parsed.otpCode || '').trim();
                const challengeToken = typeof parsed.challengeToken === 'string' ? parsed.challengeToken.trim() : '';

                if (!cleanId || !rawOtp) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID and OTP code are required.' }));
                    return;
                }

                if (!/^\d{6}$/.test(rawOtp)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'OTP must be a valid 6-digit numeric code.' }));
                    return;
                }

                const now = Date.now();
                let session = activeOtpSessions.get(cleanId);
                let freshDocs = null;

                // Serverless fallback: hydrate persisted OTP session from Supabase documents
                if (!session) {
                    const readRes = await readGranteeDocumentsFresh(cleanId);
                    freshDocs = readRes.documents || {};
                    if (freshDocs.first_login_otp && typeof freshDocs.first_login_otp === 'object') {
                        session = { ...freshDocs.first_login_otp };
                        activeOtpSessions.set(cleanId, session);
                    }
                }

                // Signed challengeToken fallback if both memory & DB missed (blocks replayed/consumed challenges!)
                if (!session && challengeToken) {
                    const signedChallenge = verifySignedPasswordChangePayload(challengeToken);
                    const normClean = cleanId.replace(/[- ]/g, '').toLowerCase();
                    const normSigned = String(signedChallenge?.studentId || '').replace(/[- ]/g, '').toLowerCase();
                    const cid = signedChallenge?.challengeId;
                    const alreadyConsumedInMem = Boolean(cid && consumedFirstLoginChallenges.has(cid));
                    const alreadyConsumedInDb = Boolean(
                        cid &&
                        freshDocs &&
                        freshDocs.first_login_last_consumed_challenge === cid
                    );
                    if (
                        signedChallenge &&
                        signedChallenge.purpose === 'first_login_otp_challenge' &&
                        normSigned === normClean &&
                        !alreadyConsumedInMem &&
                        !alreadyConsumedInDb
                    ) {
                        session = {
                            challengeId: cid,
                            studentId: cleanId,
                            granteeUid: signedChallenge.granteeUid || null,
                            otpHash: signedChallenge.otpHash,
                            validHashes: signedChallenge.validHashes || [],
                            channel: signedChallenge.channel || 'sms',
                            expiresAt: signedChallenge.expiresAt,
                            attempts: 0
                        };
                        activeOtpSessions.set(cleanId, session);
                    }
                }

                // 1. Session exists check
                if (!session) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'No active OTP session found for this student. Please sign in again to receive a new OTP.'
                    }));
                    return;
                }

                // 2. Expiration check
                if (now > session.expiresAt) {
                    activeOtpSessions.delete(cleanId);
                    patchGranteeDocumentsField(cleanId, session.granteeUid, (docs) => {
                        delete docs.first_login_otp;
                    }).catch(() => {});
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        expired: true,
                        error: 'The OTP code has expired. Please request a new OTP.'
                    }));
                    return;
                }

                // 3. Max Attempts limit (Brute-force protection: max 5 attempts)
                if ((session.attempts || 0) >= 5) {
                    activeOtpSessions.delete(cleanId);
                    patchGranteeDocumentsField(cleanId, session.granteeUid, (docs) => {
                        delete docs.first_login_otp;
                    }).catch(() => {});
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        invalidated: true,
                        error: 'Maximum verification attempts exceeded. For security, this OTP has been invalidated. Please request a new one.'
                    }));
                    return;
                }

                // 4. Constant-Time Timing-Safe Hash Verification (checks latest otpHash + rolling validHashes grace pool)
                const candidateHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
                const candidateBuf = Buffer.from(candidateHash, 'hex');
                const rawPool = [
                    { hash: session.otpHash, expiresAt: session.expiresAt },
                    ...(Array.isArray(session.validHashes) ? session.validHashes : [])
                ].filter(item => item && item.hash && item.expiresAt > now);

                let isMatch = false;
                for (const entry of rawPool) {
                    try {
                        const storedBuf = Buffer.from(entry.hash, 'hex');
                        if (candidateBuf.length === storedBuf.length && crypto.timingSafeEqual(candidateBuf, storedBuf)) {
                            isMatch = true;
                        }
                    } catch (_) { }
                }

                if (!isMatch) {
                    session.attempts = (session.attempts || 0) + 1;
                    const remaining = 5 - session.attempts;
                    if (remaining <= 0) {
                        activeOtpSessions.delete(cleanId);
                        await patchGranteeDocumentsField(cleanId, session.granteeUid, (docs) => {
                            delete docs.first_login_otp;
                        });
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            invalidated: true,
                            error: 'Invalid OTP code. Maximum attempts reached. This OTP has been invalidated.'
                        }));
                        return;
                    }
                    await patchGranteeDocumentsField(cleanId, session.granteeUid, (docs) => {
                        if (docs.first_login_otp && typeof docs.first_login_otp === 'object') {
                            docs.first_login_otp.attempts = session.attempts;
                        }
                    });
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        remainingAttempts: remaining,
                        error: `Invalid OTP code. You have ${remaining} attempt(s) remaining.`
                    }));
                    return;
                }

                // 5. SUCCESS: Enforce Single-Use by Immediately Deleting the Active Session
                const verifiedChannel = session.channel || 'sms';
                const verifiedDest = verifiedChannel === 'email' ? (session.email || session.maskedEmail) : (session.phone || session.maskedPhone);
                const verifiedChallengeId = session.challengeId || null;
                activeOtpSessions.delete(cleanId);
                if (verifiedChallengeId) {
                    consumedFirstLoginChallenges.set(verifiedChallengeId, Math.max(session.expiresAt || 0, now + OTP_EXPIRY_SECONDS * 1000));
                }

                // 6. Mark First Login as Completed (Local Store + Supabase student_grantees + audit_logs)
                await markFirstLoginCompleted(cleanId, session.granteeUid, verifiedDest, verifiedChannel, verifiedChallengeId);

                console.log(`[OTP VERIFY] Verification SUCCESS via ${verifiedChannel.toUpperCase()} for student ${cleanId} (${verifiedDest}). First login completed!`);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    verified: true,
                    channel: verifiedChannel,
                    studentId: cleanId,
                    email: session.email || null,
                    granteeUid: session.granteeUid || null,
                    message: `${verifiedChannel === 'email' ? 'Email' : 'SMS'} OTP verified successfully. First login completed.`
                }));
            } catch (err) {
                console.error('[API otp/verify error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Send / Switch Channel / Resend OTP (Email or SMS) with Per-Channel Rate Limiting ──
    if ((urlPath === '/api/auth/otp/resend' || urlPath === '/api/auth/otp/send') && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const rawIdentifier = parsed.studentId || parsed.student_no || '';
                const cleanId = String(rawIdentifier).trim();
                const requestedChannelRaw = String(parsed.channel || '').trim().toLowerCase();

                if (!cleanId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                    return;
                }

                // 1. Verify eligibility and resolve both SMS & Email contacts
                const eligibility = await validateGranteeEligibility(cleanId);
                if (!eligibility.isEligible) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, message: eligibility.message }));
                    return;
                }

                const grantee = eligibility.grantee;
                const contacts = resolveGranteeOtpContacts(grantee);
                let prevSession = activeOtpSessions.get(cleanId);
                if (!prevSession) {
                    const { documents } = await readGranteeDocumentsFresh(cleanId, grantee.uid);
                    if (documents && documents.first_login_otp && typeof documents.first_login_otp === 'object') {
                        prevSession = documents.first_login_otp;
                    }
                }

                const targetChannel = (requestedChannelRaw === 'email' || requestedChannelRaw === 'sms')
                    ? requestedChannelRaw
                    : (prevSession?.channel || (contacts.hasSms ? 'sms' : 'email'));

                const availableChannels = {
                    sms: contacts.hasSms,
                    email: contacts.hasEmail
                };
                const displayMaskedPhone = contacts.maskedPhone || 'Not registered';
                const displayMaskedEmail = contacts.maskedEmail || null;

                // Validate selected channel contact availability
                if (targetChannel === 'email' && !contacts.hasEmail) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'email',
                        availableChannels,
                        error: 'No valid email address is registered for your account. Please select SMS delivery instead.'
                    }));
                    return;
                }
                if (targetChannel === 'sms' && !contacts.hasSms) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'sms',
                        availableChannels,
                        error: 'No valid Philippine mobile number is registered for your account. Please select Email delivery instead.'
                    }));
                    return;
                }

                // Validate gateway configuration
                if (targetChannel === 'sms' && !getSemaphoreApiKey()) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'sms',
                        availableChannels,
                        error: 'SMS gateway is not configured on the server (missing SEMAPHORE_API_KEY).'
                    }));
                    return;
                }
                if (targetChannel === 'email' && !getGmailTransporter({ pooled: true })) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'email',
                        availableChannels,
                        error: 'Email SMTP gateway is not configured on the server.'
                    }));
                    return;
                }

                // 2. Enforce Per-Channel Cooldown (switching SMS <-> Email sends immediately without waiting!)
                const now = Date.now();
                if (prevSession) {
                    const channelCooldownUntil = (prevSession.channelCooldowns && prevSession.channelCooldowns[targetChannel]) ||
                        ((!prevSession.channelCooldowns && (prevSession.channel || 'sms') === targetChannel) ? prevSession.resendAvailableAt : 0);

                    // Allow immediate retry if the previous attempt on that channel failed!
                    const prevSameChannelFailed = prevSession.channel === targetChannel && prevSession.deliveryStatus === 'failed';

                    if (!prevSameChannelFailed && now < channelCooldownUntil) {
                        const waitSecs = Math.max(1, Math.ceil((channelCooldownUntil - now) / 1000));
                        const label = targetChannel === 'email' ? 'Email' : 'SMS';
                        res.writeHead(429, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            channel: targetChannel,
                            error: `Please wait ${waitSecs} seconds before requesting a new ${label} OTP.`,
                            cooldownRemaining: waitSecs,
                            channelCooldowns: serializeChannelCooldowns(prevSession, now)
                        }));
                        return;
                    }

                    if (prevSession.resendCount >= 8 && (now - prevSession.resendWindowStart < 3600000)) {
                        res.writeHead(429, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: 'Rate limit exceeded: Maximum OTP requests per hour reached. Please try again later.'
                        }));
                        return;
                    }
                }

                // 3. Generate New 6-digit OTP and SHA-256 Hash (preserving unexpired in-flight hashes in rolling grace pool)
                const otp = String(crypto.randomInt(100000, 1000000));
                const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
                const newExpiresAt = now + (OTP_EXPIRY_SECONDS * 1000);
                const challengeId = crypto.randomBytes(12).toString('hex');

                const withinResendWindow = prevSession && (now - (prevSession.resendWindowStart || 0) < 3600000);
                const resendWindowStart = withinResendWindow ? prevSession.resendWindowStart : now;
                const resendCount = withinResendWindow ? (prevSession.resendCount || 0) + 1 : 1;

                const carriedHashes = (prevSession && Array.isArray(prevSession.validHashes))
                    ? prevSession.validHashes.filter(item => item && item.expiresAt > now)
                    : (prevSession && prevSession.otpHash && prevSession.expiresAt > now
                        ? [{ hash: prevSession.otpHash, expiresAt: prevSession.expiresAt }]
                        : []);
                const validHashes = [{ hash: otpHash, expiresAt: newExpiresAt }, ...carriedHashes].slice(0, 4);

                const updatedCooldowns = (prevSession && prevSession.channelCooldowns)
                    ? { ...prevSession.channelCooldowns }
                    : { sms: 0, email: 0 };
                updatedCooldowns[targetChannel] = now + (OTP_RESEND_COOLDOWN_SECONDS * 1000);

                const sessionObj = {
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid,
                    otpHash: otpHash,
                    validHashes: validHashes,
                    channel: targetChannel,
                    phone: contacts.phone,
                    email: contacts.email,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: 'sending',
                    deliveryMessage: null,
                    deliveryError: null,
                    deliveryLatencyMs: null,
                    expiresAt: newExpiresAt,
                    attempts: 0,
                    resendAvailableAt: updatedCooldowns[targetChannel],
                    channelCooldowns: updatedCooldowns,
                    resendCount: resendCount,
                    resendWindowStart: resendWindowStart,
                    createdAt: now
                };
                activeOtpSessions.set(cleanId, sessionObj);

                const persistResendPromise = patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                    docs.first_login_otp = {
                        challengeId,
                        studentId: cleanId,
                        granteeUid: grantee.uid || null,
                        otpHash,
                        validHashes,
                        channel: targetChannel,
                        maskedPhone: displayMaskedPhone,
                        maskedEmail: displayMaskedEmail,
                        availableChannels,
                        deliveryStatus: 'sending',
                        expiresAt: newExpiresAt,
                        attempts: 0,
                        resendAvailableAt: updatedCooldowns[targetChannel],
                        channelCooldowns: updatedCooldowns,
                        resendCount,
                        resendWindowStart,
                        createdAt: now
                    };
                });

                const challengeToken = signPasswordChangePayload({
                    purpose: 'first_login_otp_challenge',
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid || null,
                    otpHash,
                    validHashes,
                    channel: targetChannel,
                    expiresAt: newExpiresAt
                });

                const targetMasked = targetChannel === 'email' ? displayMaskedEmail : displayMaskedPhone;
                console.log(`[OTP DISPATCH] New ${targetChannel.toUpperCase()} OTP for student ${cleanId} -> ${targetMasked}: ${otp} (valid 10m, pool: ${validHashes.length})`);

                // 4. Await bounded fast dispatch so fast sends/errors report immediately without UI lag
                const dispatchPromise = dispatchOtpViaChannel({
                    session: sessionObj,
                    channel: targetChannel,
                    otp,
                    grantee
                });
                const fastWaitMs = targetChannel === 'email' ? 6500 : 4200;
                const [outcome] = await Promise.all([
                    awaitFastOtpDispatch(dispatchPromise, fastWaitMs),
                    persistResendPromise
                ]);

                if (!outcome.timedOut && outcome.result && !outcome.result.success) {
                    // Reset cooldown on failed channel so student can retry or switch immediately
                    sessionObj.channelCooldowns[targetChannel] = 0;
                    patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                        if (docs.first_login_otp && typeof docs.first_login_otp === 'object') {
                            docs.first_login_otp.channelCooldowns = sessionObj.channelCooldowns;
                            docs.first_login_otp.deliveryStatus = 'failed';
                            docs.first_login_otp.deliveryError = sessionObj.deliveryError;
                        }
                    }).catch(() => {});
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        studentId: cleanId,
                        channel: targetChannel,
                        deliveryStatus: 'failed',
                        deliveryError: sessionObj.deliveryError,
                        availableChannels,
                        maskedPhone: displayMaskedPhone,
                        maskedEmail: displayMaskedEmail,
                        error: sessionObj.deliveryError || `Failed to send OTP via ${targetChannel.toUpperCase()}.`
                    }));
                    return;
                }

                if (!outcome.timedOut) {
                    patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                        if (docs.first_login_otp && typeof docs.first_login_otp === 'object') {
                            docs.first_login_otp.deliveryStatus = sessionObj.deliveryStatus;
                            docs.first_login_otp.deliveryMessage = sessionObj.deliveryMessage;
                            docs.first_login_otp.deliveryLatencyMs = sessionObj.deliveryLatencyMs;
                        }
                    }).catch(() => {});
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    studentId: cleanId,
                    channel: targetChannel,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: sessionObj.deliveryStatus,
                    deliveryMessage: sessionObj.deliveryMessage,
                    deliveryError: sessionObj.deliveryError,
                    deliveryLatencyMs: sessionObj.deliveryLatencyMs,
                    resendCooldown: OTP_RESEND_COOLDOWN_SECONDS,
                    channelCooldowns: serializeChannelCooldowns(sessionObj),
                    expiresIn: OTP_EXPIRY_SECONDS,
                    challengeToken,
                    message: `A new OTP has been sent via ${targetChannel === 'email' ? 'Email' : 'SMS'} to ${targetMasked}.`
                }));
            } catch (err) {
                console.error('[API otp/resend error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Live OTP Delivery Telemetry Poll (Resolves 'sending' -> 'sent'/'failed') ──
    if (urlPath === '/api/auth/otp/delivery-status' && (req.method === 'GET' || req.method === 'POST')) {
        const respondTelemetry = async (rawIdentifier) => {
            const cleanId = String(rawIdentifier || '').trim();
            if (!cleanId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                return;
            }
            let session = activeOtpSessions.get(cleanId);
            if (!session) {
                const { documents } = await readGranteeDocumentsFresh(cleanId);
                if (documents && documents.first_login_otp && typeof documents.first_login_otp === 'object') {
                    session = documents.first_login_otp;
                }
            }
            if (!session) {
                const eligibility = await validateGranteeEligibility(cleanId);
                const contacts = eligibility.isEligible ? resolveGranteeOtpContacts(eligibility.grantee) : null;
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    hasActiveSession: false,
                    maskedPhone: contacts?.maskedPhone || null,
                    maskedEmail: contacts?.maskedEmail || null,
                    availableChannels: contacts ? { sms: contacts.hasSms, email: contacts.hasEmail } : { sms: false, email: false }
                }));
                return;
            }
            const now = Date.now();
            const remExpire = Math.max(0, Math.ceil((session.expiresAt - now) / 1000));
            const cooldowns = serializeChannelCooldowns(session, now);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                hasActiveSession: remExpire > 0,
                studentId: cleanId,
                channel: session.channel || 'sms',
                deliveryStatus: session.deliveryStatus || 'sent',
                deliveryMessage: session.deliveryMessage || null,
                deliveryError: session.deliveryError || null,
                deliveryLatencyMs: session.deliveryLatencyMs || null,
                maskedPhone: session.maskedPhone || null,
                maskedEmail: session.maskedEmail || null,
                availableChannels: session.availableChannels || { sms: Boolean(session.phone), email: Boolean(session.email) },
                expiresIn: remExpire,
                resendCooldown: cooldowns[session.channel || 'sms'] || 0,
                channelCooldowns: cooldowns
            }));
        };

        if (req.method === 'GET') {
            const parsedUrl = new URL(req.url, 'http://localhost');
            const idParam = parsedUrl.searchParams.get('studentId') || parsedUrl.searchParams.get('student_no') || '';
            await respondTelemetry(idParam);
        } else {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const parsed = JSON.parse(body || '{}');
                    await respondTelemetry(parsed.studentId || parsed.student_no || '');
                } catch (_) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload' }));
                }
            });
        }
        return;
    }

    // ── API: Reset First-Login Status (Testing/Coordinator Admin Helper) ──
    if (urlPath === '/api/auth/otp/reset-first-login' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const rawIdentifier = parsed.studentId || parsed.student_no || '';
                const cleanId = String(rawIdentifier).trim();

                if (!cleanId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                    return;
                }

                completedFirstLoginStudents.delete(cleanId);
                const cleanNo = cleanId.replace(/[- ]/g, '');
                if (cleanNo) completedFirstLoginStudents.delete(cleanNo);
                activeOtpSessions.delete(cleanId);
                if (cleanNo) activeOtpSessions.delete(cleanNo);
                invalidateGranteeCache(cleanId);
                saveOtpAuthState();

                try {
                    await patchGranteeDocumentsField(cleanId, null, (docs) => {
                        docs.first_login_completed = false;
                        delete docs.otp_verified_at;
                        delete docs.has_custom_password;
                        delete docs.first_login_otp;
                        delete docs.first_login_last_consumed_challenge;
                    });
                    invalidateGranteeCache(cleanId);
                } catch (_) { }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    studentId: cleanId,
                    message: `First login reset successfully for ${cleanId}. Next login will require OTP verification.`
                }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Check OTP Verification Status (Route Guard / Client Status) ──
    if (urlPath === '/api/auth/otp/status' && (req.method === 'GET' || req.method === 'POST')) {
        const handleStatus = async (rawIdentifier) => {
            const cleanId = String(rawIdentifier || '').trim();
            if (!cleanId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                return;
            }

            const eligibility = await validateGranteeEligibility(cleanId);
            if (!eligibility.isEligible) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    isEligible: false,
                    firstLoginCompleted: false,
                    requiresOtp: false,
                    message: eligibility.message
                }));
                return;
            }

            const grantee = eligibility.grantee;
            const contacts = resolveGranteeOtpContacts(grantee);
            const completed = isFirstLoginCompleted(cleanId, grantee);
            const activeSession = activeOtpSessions.get(cleanId);

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                isEligible: true,
                firstLoginCompleted: completed,
                requiresOtp: !completed,
                hasActiveSession: !!activeSession,
                studentId: cleanId,
                channel: activeSession?.channel || (contacts.hasSms ? 'sms' : 'email'),
                deliveryStatus: activeSession?.deliveryStatus || null,
                deliveryMessage: activeSession?.deliveryMessage || null,
                deliveryError: activeSession?.deliveryError || null,
                maskedPhone: contacts.maskedPhone || maskPhoneNumber(grantee.mobile_number || grantee.contactNumber),
                maskedEmail: contacts.maskedEmail || null,
                availableChannels: {
                    sms: contacts.hasSms,
                    email: contacts.hasEmail
                }
            }));
        };

        if (req.method === 'GET') {
            const parsedUrl = new URL(req.url, 'http://localhost');
            const idParam = parsedUrl.searchParams.get('studentId') || parsedUrl.searchParams.get('student_no') || parsedUrl.searchParams.get('id') || '';
            await handleStatus(idParam);
        } else {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const parsed = JSON.parse(body || '{}');
                    const idParam = parsed.studentId || parsed.student_no || parsed.identifier || '';
                    await handleStatus(idParam);
                } catch (e) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload' }));
                }
            });
        }
        return;
    }

    // ═══════════════════════════════════════════════════════════════════════
    // PASSWORD CHANGE OTP VERIFICATION ENDPOINTS (Isolated from First-Login OTP)
    // ═══════════════════════════════════════════════════════════════════════

    function dispatchPasswordChangeOtpViaChannel({ session, channel, otp, grantee }) {
        const cleanId = session.studentId;
        session.channel = channel;
        session.deliveryStatus = 'sending';
        session.deliveryError = null;
        session.lastDispatchAt = Date.now();
        session.deliveryMessage = channel === 'email'
            ? `Sending verification code to ${session.maskedEmail || 'your email'}...`
            : `Sending verification code to ${session.maskedPhone || 'your mobile number'}...`;

        if (channel === 'email') {
            return sendPasswordChangeOtpEmail({
                toEmail: session.email,
                fullName: grantee?.full_name || grantee?.fullName || 'Student Scholar',
                studentId: cleanId,
                granteeUid: session.granteeUid,
                otpCode: otp,
                expiresMinutes: Math.round(OTP_EXPIRY_SECONDS / 60)
            }).then((emailRes) => {
                session.deliveryLatencyMs = emailRes.latencyMs || (Date.now() - session.lastDispatchAt);
                if (emailRes.success) {
                    session.deliveryStatus = 'sent';
                    session.deliveryError = null;
                    session.messageId = emailRes.message_id || null;
                    session.deliveryMessage = `OTP sent via Email to ${session.maskedEmail}`;
                } else {
                    session.deliveryStatus = 'failed';
                    session.deliveryError = emailRes.error || 'Failed to send Email OTP.';
                    session.deliveryMessage = `Email delivery failed: ${session.deliveryError}`;
                }
                return emailRes;
            }).catch((err) => {
                session.deliveryStatus = 'failed';
                session.deliveryError = err.message || 'Unexpected Email dispatch error.';
                session.deliveryMessage = `Email delivery failed: ${session.deliveryError}`;
                return { success: false, status: 'failed', error: session.deliveryError };
            });
        }

        const otpSmsTemplate = 'Your ScholarDoc password change verification code is {otp}. Valid for 10 mins. Do not share this code.';
        return sendSemaphoreSms({
            numbers: session.phone,
            message: otpSmsTemplate,
            isPriority: true,
            otpCode: otp
        }).then((smsRes) => {
            session.deliveryLatencyMs = smsRes.latencyMs || (Date.now() - session.lastDispatchAt);
            if (smsRes.success) {
                session.deliveryStatus = 'sent';
                session.deliveryError = null;
                session.messageId = smsRes.message_id || null;
                session.deliveryMessage = `OTP sent via SMS to ${session.maskedPhone}${smsRes.network ? ` (${smsRes.network})` : ''}`;
            } else {
                session.deliveryStatus = 'failed';
                session.deliveryError = smsRes.error || 'Failed to send SMS OTP.';
                session.deliveryMessage = `SMS delivery failed: ${session.deliveryError}`;
            }
            recordSmsLog({
                studentId: cleanId,
                granteeUid: session.granteeUid,
                recipientPhone: session.phone,
                message: 'Your ScholarDoc password change OTP is [PROTECTED]. Valid for 10 mins.',
                eventType: 'password_change_otp',
                status: smsRes.success ? 'sent' : 'failed',
                messageId: smsRes.message_id,
                network: smsRes.network,
                errorMessage: smsRes.error
            }).catch(() => { });
            return smsRes;
        }).catch((err) => {
            session.deliveryStatus = 'failed';
            session.deliveryError = err.message || 'Unexpected SMS dispatch error.';
            session.deliveryMessage = `SMS delivery failed: ${session.deliveryError}`;
            return { success: false, status: 'failed', error: session.deliveryError };
        });
    }

    // ── API: Get Available Verification Channels (Email / SMS) for Password Change ──
    if (urlPath === '/api/auth/password-change/otp/channels' && (req.method === 'POST' || req.method === 'GET')) {
        const handleChannels = async (rawId) => {
            try {
                const cleanId = String(rawId || '').trim();
                if (!cleanId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                    return;
                }

                const eligibility = await validateGranteeEligibility(cleanId);
                if (!eligibility.isEligible) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: eligibility.message }));
                    return;
                }

                const grantee = eligibility.grantee;
                const contacts = resolveGranteeOtpContacts(grantee);
                const smsConfigured = Boolean(getSemaphoreApiKey());
                const emailConfigured = Boolean(getGmailTransporter({ pooled: true }));
                const canSendSms = Boolean(contacts.hasSms && smsConfigured);
                const canSendEmail = Boolean(contacts.hasEmail && emailConfigured);

                if (!contacts.hasSms && !contacts.hasEmail) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: `No valid Philippine mobile number or email address is registered for Student ID "${cleanId}". Please update your contact details or visit the Scholarship Office.`
                    }));
                    return;
                }

                if (!canSendSms && !canSendEmail) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'Both SMS and Email verification gateways are temporarily unavailable. Please try again shortly.'
                    }));
                    return;
                }

                const existingSession = passwordChangeOtpSessions.get(cleanId);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    studentId: cleanId,
                    fullName: grantee.full_name || grantee.fullName || 'Student Scholar',
                    maskedPhone: contacts.maskedPhone || 'Not registered',
                    maskedEmail: contacts.maskedEmail || 'Not registered',
                    availableChannels: {
                        sms: canSendSms,
                        email: canSendEmail
                    },
                    channelCooldowns: serializeChannelCooldowns(existingSession),
                    message: 'Please choose your preferred verification method (Email or SMS) to receive a 6-digit OTP.'
                }));
            } catch (err) {
                console.error('[API password-change/otp/channels error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        };

        if (req.method === 'GET') {
            const parsedUrl = new URL(req.url, 'http://localhost');
            const idParam = parsedUrl.searchParams.get('studentId') || parsedUrl.searchParams.get('student_no') || '';
            await handleChannels(idParam);
        } else {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const parsed = JSON.parse(body || '{}');
                    await handleChannels(parsed.studentId || parsed.student_no || parsed.identifier || '');
                } catch (_) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' }));
                }
            });
        }
        return;
    }

    // ── API: Send / Resend / Switch Channel OTP for Password Change ────────
    if (urlPath === '/api/auth/password-change/otp/send' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const cleanId = String(parsed.studentId || parsed.student_no || parsed.identifier || '').trim();
                const targetChannel = String(parsed.channel || parsed.preferredChannel || '').trim().toLowerCase();

                if (!cleanId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                    return;
                }

                if (targetChannel !== 'email' && targetChannel !== 'sms') {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'Please select a valid verification method: Email or SMS.'
                    }));
                    return;
                }

                const eligibility = await validateGranteeEligibility(cleanId);
                if (!eligibility.isEligible) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: eligibility.message }));
                    return;
                }

                const grantee = eligibility.grantee;
                const contacts = resolveGranteeOtpContacts(grantee);
                const smsConfigured = Boolean(getSemaphoreApiKey());
                const emailConfigured = Boolean(getGmailTransporter({ pooled: true }));
                const availableChannels = {
                    sms: Boolean(contacts.hasSms && smsConfigured),
                    email: Boolean(contacts.hasEmail && emailConfigured)
                };
                const displayMaskedPhone = contacts.maskedPhone || 'Not registered';
                const displayMaskedEmail = contacts.maskedEmail || 'Not registered';

                if (targetChannel === 'email' && !contacts.hasEmail) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'email',
                        availableChannels,
                        error: 'No valid email address is registered for your account. Please select SMS verification instead.'
                    }));
                    return;
                }
                if (targetChannel === 'sms' && !contacts.hasSms) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'sms',
                        availableChannels,
                        error: 'No valid Philippine mobile number is registered for your account. Please select Email verification instead.'
                    }));
                    return;
                }
                if (targetChannel === 'sms' && !smsConfigured) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'sms',
                        availableChannels,
                        error: 'SMS gateway is temporarily unavailable. Please choose Email verification instead.'
                    }));
                    return;
                }
                if (targetChannel === 'email' && !emailConfigured) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'email',
                        availableChannels,
                        error: 'Email SMTP gateway is temporarily unavailable. Please choose SMS verification instead.'
                    }));
                    return;
                }

                // Load previous session from memory or Supabase for serverless cooldown consistency
                let prevSession = passwordChangeOtpSessions.get(cleanId);
                if (!prevSession) {
                    const { documents } = await readGranteeDocumentsFresh(cleanId, grantee.uid);
                    if (documents && documents.password_change_otp && typeof documents.password_change_otp === 'object') {
                        prevSession = documents.password_change_otp;
                    }
                }

                const now = Date.now();
                if (prevSession) {
                    const channelCooldownUntil = (prevSession.channelCooldowns && prevSession.channelCooldowns[targetChannel]) ||
                        ((!prevSession.channelCooldowns && prevSession.channel === targetChannel) ? prevSession.resendAvailableAt : 0);
                    const prevSameChannelFailed = prevSession.channel === targetChannel && prevSession.deliveryStatus === 'failed';

                    if (!prevSameChannelFailed && now < channelCooldownUntil) {
                        const waitSecs = Math.max(1, Math.ceil((channelCooldownUntil - now) / 1000));
                        const label = targetChannel === 'email' ? 'Email' : 'SMS';
                        res.writeHead(429, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            channel: targetChannel,
                            cooldownRemaining: waitSecs,
                            channelCooldowns: serializeChannelCooldowns(prevSession, now),
                            error: `Please wait ${waitSecs} seconds before requesting a new ${label} OTP.`
                        }));
                        return;
                    }

                    if (prevSession.resendCount >= 8 && (now - (prevSession.resendWindowStart || 0) < 3600000)) {
                        res.writeHead(429, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: 'Rate limit exceeded: Maximum password-change OTP requests per hour reached. Please try again later.'
                        }));
                        return;
                    }
                }

                const otp = String(crypto.randomInt(100000, 1000000));
                const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
                const newExpiresAt = now + (OTP_EXPIRY_SECONDS * 1000);
                const challengeId = crypto.randomBytes(12).toString('hex');

                const withinWindow = prevSession && (now - (prevSession.resendWindowStart || 0) < 3600000);
                const resendWindowStart = withinWindow ? prevSession.resendWindowStart : now;
                const resendCount = withinWindow ? (prevSession.resendCount || 0) + 1 : 1;

                const carriedHashes = (prevSession && Array.isArray(prevSession.validHashes))
                    ? prevSession.validHashes.filter(item => item && item.expiresAt > now)
                    : (prevSession && prevSession.otpHash && prevSession.expiresAt > now
                        ? [{ hash: prevSession.otpHash, expiresAt: prevSession.expiresAt }]
                        : []);
                const validHashes = [{ hash: otpHash, expiresAt: newExpiresAt }, ...carriedHashes].slice(0, 4);

                const updatedCooldowns = (prevSession && prevSession.channelCooldowns)
                    ? { ...prevSession.channelCooldowns }
                    : { sms: 0, email: 0 };
                updatedCooldowns[targetChannel] = now + (OTP_RESEND_COOLDOWN_SECONDS * 1000);

                const sessionObj = {
                    purpose: 'password_change',
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid || null,
                    otpHash,
                    validHashes,
                    channel: targetChannel,
                    phone: contacts.phone,
                    email: contacts.email,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: 'sending',
                    deliveryMessage: null,
                    deliveryError: null,
                    deliveryLatencyMs: null,
                    expiresAt: newExpiresAt,
                    attempts: 0,
                    resendAvailableAt: updatedCooldowns[targetChannel],
                    channelCooldowns: updatedCooldowns,
                    resendCount,
                    resendWindowStart,
                    createdAt: now
                };
                passwordChangeOtpSessions.set(cleanId, sessionObj);

                // Persist hashed OTP session to Supabase documents for Vercel serverless consistency
                const persistObj = {
                    purpose: 'password_change',
                    challengeId,
                    studentId: cleanId,
                    otpHash,
                    validHashes,
                    channel: targetChannel,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    expiresAt: newExpiresAt,
                    attempts: 0,
                    channelCooldowns: updatedCooldowns,
                    resendCount,
                    resendWindowStart,
                    createdAt: now
                };
                const persistPromise = patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                    docs.password_change_otp = persistObj;
                });

                const challengeToken = signPasswordChangePayload({
                    purpose: 'password_change_challenge',
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid || null,
                    otpHash,
                    validHashes,
                    channel: targetChannel,
                    expiresAt: newExpiresAt
                });

                const targetMasked = targetChannel === 'email' ? displayMaskedEmail : displayMaskedPhone;
                console.log(`[PASSWORD CHANGE OTP] Dispatched ${targetChannel.toUpperCase()} OTP for student ${cleanId} -> ${targetMasked} (valid 10m)`);

                const dispatchPromise = dispatchPasswordChangeOtpViaChannel({
                    session: sessionObj,
                    channel: targetChannel,
                    otp,
                    grantee
                });
                const fastWaitMs = targetChannel === 'email' ? 6500 : 4200;
                const [outcome] = await Promise.all([
                    awaitFastOtpDispatch(dispatchPromise, fastWaitMs),
                    persistPromise
                ]);

                if (!outcome.timedOut && outcome.result && !outcome.result.success) {
                    sessionObj.channelCooldowns[targetChannel] = 0;
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        studentId: cleanId,
                        channel: targetChannel,
                        deliveryStatus: 'failed',
                        deliveryError: sessionObj.deliveryError,
                        availableChannels,
                        maskedPhone: displayMaskedPhone,
                        maskedEmail: displayMaskedEmail,
                        error: sessionObj.deliveryError || `Failed to send OTP via ${targetChannel.toUpperCase()}.`
                    }));
                    return;
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    studentId: cleanId,
                    channel: targetChannel,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: sessionObj.deliveryStatus,
                    deliveryMessage: sessionObj.deliveryMessage,
                    deliveryError: sessionObj.deliveryError,
                    deliveryLatencyMs: sessionObj.deliveryLatencyMs,
                    resendCooldown: OTP_RESEND_COOLDOWN_SECONDS,
                    channelCooldowns: serializeChannelCooldowns(sessionObj),
                    expiresIn: OTP_EXPIRY_SECONDS,
                    challengeToken,
                    message: `A 6-digit verification code has been sent via ${targetChannel === 'email' ? 'Email' : 'SMS'} to ${targetMasked}.`
                }));
            } catch (err) {
                console.error('[API password-change/otp/send error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Live Delivery Status Telemetry for Password Change OTP ────────
    if (urlPath === '/api/auth/password-change/otp/delivery-status' && (req.method === 'GET' || req.method === 'POST')) {
        const handleDeliveryStatus = async (rawId) => {
            const cleanId = String(rawId || '').trim();
            if (!cleanId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                return;
            }
            const session = passwordChangeOtpSessions.get(cleanId);
            if (!session) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, hasActiveSession: false, studentId: cleanId }));
                return;
            }
            const now = Date.now();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                hasActiveSession: true,
                studentId: cleanId,
                channel: session.channel,
                deliveryStatus: session.deliveryStatus,
                deliveryMessage: session.deliveryMessage,
                deliveryError: session.deliveryError,
                deliveryLatencyMs: session.deliveryLatencyMs,
                maskedPhone: session.maskedPhone,
                maskedEmail: session.maskedEmail,
                availableChannels: session.availableChannels,
                channelCooldowns: serializeChannelCooldowns(session, now),
                expiresIn: Math.max(0, Math.ceil((session.expiresAt - now) / 1000))
            }));
        };

        if (req.method === 'GET') {
            const parsedUrl = new URL(req.url, 'http://localhost');
            await handleDeliveryStatus(parsedUrl.searchParams.get('studentId') || parsedUrl.searchParams.get('student_no') || '');
        } else {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const parsed = JSON.parse(body || '{}');
                    await handleDeliveryStatus(parsed.studentId || parsed.student_no || '');
                } catch (_) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' }));
                }
            });
        }
        return;
    }

    // ── API: Verify Password Change OTP & Issue Single-Use Proof Token ─────
    if (urlPath === '/api/auth/password-change/otp/verify' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const cleanId = String(parsed.studentId || parsed.student_no || parsed.identifier || '').trim();
                const rawOtp = String(parsed.otp || parsed.otpCode || '').trim();
                const challengeToken = typeof parsed.challengeToken === 'string' ? parsed.challengeToken.trim() : '';

                if (!cleanId || !rawOtp) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID and 6-digit OTP code are required.' }));
                    return;
                }

                if (!/^\d{6}$/.test(rawOtp)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'OTP must be a valid 6-digit numeric code.' }));
                    return;
                }

                const now = Date.now();
                let session = passwordChangeOtpSessions.get(cleanId);
                let granteeUid = session?.granteeUid || null;
                let freshDocs = null;

                // Serverless fallback: load persisted OTP session from Supabase documents
                if (!session) {
                    const readRes = await readGranteeDocumentsFresh(cleanId);
                    freshDocs = readRes.documents || {};
                    if (freshDocs.password_change_otp && typeof freshDocs.password_change_otp === 'object') {
                        session = { ...freshDocs.password_change_otp };
                        passwordChangeOtpSessions.set(cleanId, session);
                    }
                }

                // Signed challengeToken fallback if both memory & DB missed (blocks replayed/consumed challenges!)
                if (!session && challengeToken) {
                    const signedChallenge = verifySignedPasswordChangePayload(challengeToken);
                    const normClean = cleanId.replace(/[- ]/g, '').toLowerCase();
                    const normSigned = String(signedChallenge?.studentId || '').replace(/[- ]/g, '').toLowerCase();
                    const cid = signedChallenge?.challengeId;
                    const alreadyConsumedInMem = Boolean(cid && consumedPasswordChangeChallenges.has(cid));
                    const alreadyConsumedInDb = Boolean(
                        cid &&
                        freshDocs &&
                        (freshDocs.password_change_last_consumed_challenge === cid ||
                            freshDocs.password_change_verified?.challengeId === cid)
                    );
                    if (
                        signedChallenge &&
                        signedChallenge.purpose === 'password_change_challenge' &&
                        normSigned === normClean &&
                        !alreadyConsumedInMem &&
                        !alreadyConsumedInDb
                    ) {
                        session = {
                            purpose: 'password_change',
                            challengeId: cid,
                            studentId: cleanId,
                            granteeUid: signedChallenge.granteeUid || null,
                            otpHash: signedChallenge.otpHash,
                            validHashes: signedChallenge.validHashes || [],
                            channel: signedChallenge.channel || 'email',
                            expiresAt: signedChallenge.expiresAt,
                            attempts: 0
                        };
                        granteeUid = session.granteeUid;
                        passwordChangeOtpSessions.set(cleanId, session);
                    }
                }

                if (!session) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'No active password-change OTP found. Please request a new verification code.'
                    }));
                    return;
                }

                if (now > session.expiresAt) {
                    passwordChangeOtpSessions.delete(cleanId);
                    patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                        delete docs.password_change_otp;
                    }).catch(() => { });
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        expired: true,
                        error: 'This OTP code has expired. Please request a new verification code.'
                    }));
                    return;
                }

                if ((session.attempts || 0) >= 5) {
                    passwordChangeOtpSessions.delete(cleanId);
                    patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                        delete docs.password_change_otp;
                    }).catch(() => { });
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        invalidated: true,
                        error: 'Maximum verification attempts exceeded. For security, this OTP has been invalidated. Please request a new code.'
                    }));
                    return;
                }

                const candidateHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
                const candidateBuf = Buffer.from(candidateHash, 'hex');
                const rawPool = [
                    { hash: session.otpHash, expiresAt: session.expiresAt },
                    ...(Array.isArray(session.validHashes) ? session.validHashes : [])
                ].filter(item => item && item.hash && item.expiresAt > now);

                let isMatch = false;
                for (const entry of rawPool) {
                    try {
                        const storedBuf = Buffer.from(entry.hash, 'hex');
                        if (candidateBuf.length === storedBuf.length && crypto.timingSafeEqual(candidateBuf, storedBuf)) {
                            isMatch = true;
                        }
                    } catch (_) { }
                }

                if (!isMatch) {
                    session.attempts = (session.attempts || 0) + 1;
                    const remaining = 5 - session.attempts;
                    if (remaining <= 0) {
                        passwordChangeOtpSessions.delete(cleanId);
                        await patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                            delete docs.password_change_otp;
                        });
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            invalidated: true,
                            error: 'Invalid OTP code. Maximum attempts reached. This code has been invalidated.'
                        }));
                        return;
                    }
                    await patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                        if (docs.password_change_otp && typeof docs.password_change_otp === 'object') {
                            docs.password_change_otp.attempts = session.attempts;
                        }
                    });
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        remainingAttempts: remaining,
                        error: `Invalid OTP code. You have ${remaining} attempt(s) remaining.`
                    }));
                    return;
                }

                // Single-use invalidation + issue signed verification token for password update
                const verifiedChannel = session.channel === 'sms' ? 'sms' : 'email';
                const verifiedChallengeId = session.challengeId || null;
                passwordChangeOtpSessions.delete(cleanId);
                if (verifiedChallengeId) {
                    consumedPasswordChangeChallenges.set(verifiedChallengeId, Math.max(session.expiresAt || 0, now + OTP_EXPIRY_SECONDS * 1000));
                }

                const nonce = crypto.randomBytes(16).toString('hex');
                const tokenExpiresAt = now + PASSWORD_CHANGE_TOKEN_TTL_MS;
                const verificationToken = signPasswordChangePayload({
                    purpose: 'password_change',
                    studentId: cleanId,
                    channel: verifiedChannel,
                    nonce,
                    verifiedAt: now,
                    expiresAt: tokenExpiresAt
                });

                verifiedPasswordChangeTokens.set(nonce, {
                    studentId: cleanId,
                    channel: verifiedChannel,
                    expiresAt: tokenExpiresAt,
                    consumed: false
                });

                await patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                    delete docs.password_change_otp;
                    if (verifiedChallengeId) {
                        docs.password_change_last_consumed_challenge = verifiedChallengeId;
                    }
                    docs.password_change_verified = {
                        nonce,
                        challengeId: verifiedChallengeId,
                        channel: verifiedChannel,
                        verifiedAt: now,
                        expiresAt: tokenExpiresAt,
                        consumed: false
                    };
                });

                // Non-blocking security audit log
                const channelLabel = verifiedChannel === 'email' ? 'Email' : 'SMS';
                fetch(`${SUPABASE_REST_URL}/audit_logs`, {
                    method: 'POST',
                    headers: {
                        'apikey': SUPABASE_ANON_KEY,
                        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        action: `Password change ${channelLabel} OTP verified`,
                        userName: cleanId,
                        role: 'Student',
                        studentId: cleanId,
                        timestamp: new Date(now).toISOString()
                    })
                }).catch(() => { });

                console.log(`[PASSWORD CHANGE OTP] Verification SUCCESS via ${channelLabel} for student ${cleanId}.`);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    verified: true,
                    channel: verifiedChannel,
                    studentId: cleanId,
                    verificationToken,
                    expiresIn: Math.round(PASSWORD_CHANGE_TOKEN_TTL_MS / 1000),
                    message: `${channelLabel} OTP verified successfully. You may now complete your password update.`
                }));
            } catch (err) {
                console.error('[API password-change/otp/verify error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Validate & Consume Single-Use Password Change Verification Token ──
    if (urlPath === '/api/auth/password-change/otp/validate' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const cleanId = String(parsed.studentId || parsed.student_no || parsed.identifier || '').trim();
                const token = String(parsed.verificationToken || '').trim();
                const consume = parsed.consume !== false;

                if (!cleanId || !token) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        valid: false,
                        error: 'OTP verification is required before updating your password.'
                    }));
                    return;
                }

                const payload = verifySignedPasswordChangePayload(token);
                if (!payload || payload.purpose !== 'password_change' || !payload.nonce) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        valid: false,
                        error: 'Invalid OTP verification proof. Please verify a new OTP code.'
                    }));
                    return;
                }

                const normClean = cleanId.replace(/[- ]/g, '').toLowerCase();
                const normPayload = String(payload.studentId || '').replace(/[- ]/g, '').toLowerCase();
                if (!normClean || normClean !== normPayload) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        valid: false,
                        error: 'OTP verification does not match this student account.'
                    }));
                    return;
                }

                const now = Date.now();
                if (now > Number(payload.expiresAt || 0)) {
                    verifiedPasswordChangeTokens.delete(payload.nonce);
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        valid: false,
                        expired: true,
                        error: 'OTP verification has expired. Please request and verify a new OTP code.'
                    }));
                    return;
                }

                // Check single-use consumption in memory and Supabase documents
                const memRecord = verifiedPasswordChangeTokens.get(payload.nonce);
                if (memRecord && memRecord.consumed === true) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        valid: false,
                        error: 'This OTP verification has already been used. Please request a new OTP.'
                    }));
                    return;
                }

                const { documents } = await readGranteeDocumentsFresh(cleanId);
                const dbRecord = documents?.password_change_verified;
                if (dbRecord && typeof dbRecord === 'object') {
                    if (dbRecord.nonce === payload.nonce && dbRecord.consumed === true) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            valid: false,
                            error: 'This OTP verification has already been used. Please request a new OTP.'
                        }));
                        return;
                    }
                    if (dbRecord.nonce && dbRecord.nonce !== payload.nonce && !memRecord) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            valid: false,
                            error: 'A newer OTP verification superseded this code. Please verify again.'
                        }));
                        return;
                    }
                }

                if (consume) {
                    verifiedPasswordChangeTokens.set(payload.nonce, {
                        studentId: cleanId,
                        channel: payload.channel || 'email',
                        expiresAt: payload.expiresAt,
                        consumed: true
                    });
                    await patchGranteeDocumentsField(cleanId, null, (docs) => {
                        docs.password_change_verified = {
                            nonce: payload.nonce,
                            channel: payload.channel || 'email',
                            expiresAt: payload.expiresAt,
                            consumed: true,
                            consumedAt: now
                        };
                    });
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    valid: true,
                    studentId: cleanId,
                    channel: payload.channel || 'email',
                    message: 'Password change OTP verification confirmed.'
                }));
            } catch (err) {
                console.error('[API password-change/otp/validate error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, valid: false, error: err.message }));
            }
        });
        return;
    }

    // ═══════════════════════════════════════════════════════════════════════
    // FORGOT PASSWORD OTP RECOVERY & RESET ENDPOINTS (Isolated from Login & Change-Password OTP)
    // ═══════════════════════════════════════════════════════════════════════

    function dispatchForgotPasswordOtpViaChannel({ session, channel, otp, grantee }) {
        const cleanId = session.studentId;
        session.channel = channel;
        session.deliveryStatus = 'sending';
        session.deliveryError = null;
        session.lastDispatchAt = Date.now();
        session.deliveryMessage = channel === 'email'
            ? `Sending password reset code to ${session.maskedEmail || 'your email'}...`
            : `Sending password reset code to ${session.maskedPhone || 'your mobile number'}...`;

        if (channel === 'email') {
            return sendForgotPasswordOtpEmail({
                toEmail: session.email,
                fullName: grantee?.full_name || grantee?.fullName || 'Student Scholar',
                studentId: cleanId,
                granteeUid: session.granteeUid,
                otpCode: otp,
                expiresMinutes: Math.round(OTP_EXPIRY_SECONDS / 60)
            }).then((emailRes) => {
                session.deliveryLatencyMs = emailRes.latencyMs || (Date.now() - session.lastDispatchAt);
                if (emailRes.success) {
                    session.deliveryStatus = 'sent';
                    session.deliveryError = null;
                    session.messageId = emailRes.message_id || null;
                    session.deliveryMessage = `Reset OTP sent via Email to ${session.maskedEmail}`;
                } else {
                    session.deliveryStatus = 'failed';
                    session.deliveryError = emailRes.error || 'Failed to send Email OTP.';
                    session.deliveryMessage = `Email delivery failed: ${session.deliveryError}`;
                }
                return emailRes;
            }).catch((err) => {
                session.deliveryStatus = 'failed';
                session.deliveryError = err.message || 'Unexpected Email dispatch error.';
                session.deliveryMessage = `Email delivery failed: ${session.deliveryError}`;
                return { success: false, status: 'failed', error: session.deliveryError };
            });
        }

        const otpSmsTemplate = 'Your ScholarDoc password reset code is {otp}. Valid for 10 mins. Do not share this code.';
        return sendSemaphoreSms({
            numbers: session.phone,
            message: otpSmsTemplate,
            isPriority: true,
            otpCode: otp
        }).then((smsRes) => {
            session.deliveryLatencyMs = smsRes.latencyMs || (Date.now() - session.lastDispatchAt);
            if (smsRes.success) {
                session.deliveryStatus = 'sent';
                session.deliveryError = null;
                session.messageId = smsRes.message_id || null;
                session.deliveryMessage = `Reset OTP sent via SMS to ${session.maskedPhone}${smsRes.network ? ` (${smsRes.network})` : ''}`;
            } else {
                session.deliveryStatus = 'failed';
                session.deliveryError = smsRes.error || 'Failed to send SMS OTP.';
                session.deliveryMessage = `SMS delivery failed: ${session.deliveryError}`;
            }
            recordSmsLog({
                studentId: cleanId,
                granteeUid: session.granteeUid,
                recipientPhone: session.phone,
                message: 'Your ScholarDoc password reset OTP is [PROTECTED]. Valid for 10 mins.',
                eventType: 'forgot_password_otp',
                status: smsRes.success ? 'sent' : 'failed',
                messageId: smsRes.message_id,
                network: smsRes.network,
                errorMessage: smsRes.error
            }).catch(() => { });
            return smsRes;
        }).catch((err) => {
            session.deliveryStatus = 'failed';
            session.deliveryError = err.message || 'Unexpected SMS dispatch error.';
            session.deliveryMessage = `SMS delivery failed: ${session.deliveryError}`;
            return { success: false, status: 'failed', error: session.deliveryError };
        });
    }

    // ── API: Get Available Verification Channels (Email / SMS) for Forgot Password ──
    if (urlPath === '/api/auth/forgot-password/otp/channels' && (req.method === 'POST' || req.method === 'GET')) {
        const handleForgotChannels = async (rawId) => {
            try {
                const cleanId = String(rawId || '').trim();
                if (!cleanId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Please enter your Student ID.' }));
                    return;
                }
                const lower = cleanId.toLowerCase();
                if (lower === 'admin' || lower === 'superadmin' || lower.includes('admin@')) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'Forgot Password via OTP is available for student grantee accounts only.'
                    }));
                    return;
                }

                const eligibility = await validateGranteeEligibility(cleanId);
                if (!eligibility.isEligible) {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: eligibility.message || `Student ID "${cleanId}" was not found in the scholarship database.`
                    }));
                    return;
                }

                const grantee = eligibility.grantee;
                const contacts = resolveGranteeOtpContacts(grantee);
                const smsConfigured = Boolean(getSemaphoreApiKey());
                const emailConfigured = Boolean(getGmailTransporter({ pooled: true }));
                const canSendSms = Boolean(contacts.hasSms && smsConfigured);
                const canSendEmail = Boolean(contacts.hasEmail && emailConfigured);

                if (!contacts.hasSms && !contacts.hasEmail) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: `No valid Philippine mobile number or email address is registered for Student ID "${cleanId}". Please visit the Scholarship Office to recover your account.`
                    }));
                    return;
                }

                if (!canSendSms && !canSendEmail) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'Both SMS and Email verification gateways are temporarily unavailable. Please try again shortly.'
                    }));
                    return;
                }

                const canonicalId = String(grantee.student_no || cleanId).trim();
                const existingSession = forgotPasswordOtpSessions.get(canonicalId) || forgotPasswordOtpSessions.get(cleanId);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    studentId: canonicalId,
                    fullName: grantee.full_name || grantee.fullName || 'Student Scholar',
                    maskedPhone: contacts.maskedPhone || 'Not registered',
                    maskedEmail: contacts.maskedEmail || 'Not registered',
                    availableChannels: {
                        sms: canSendSms,
                        email: canSendEmail
                    },
                    channelCooldowns: serializeChannelCooldowns(existingSession),
                    message: 'Account found. Choose Email or SMS to receive your 6-digit password reset code.'
                }));
            } catch (err) {
                console.error('[API forgot-password/otp/channels error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        };

        if (req.method === 'GET') {
            const parsedUrl = new URL(req.url, 'http://localhost');
            await handleForgotChannels(parsedUrl.searchParams.get('studentId') || parsedUrl.searchParams.get('student_no') || '');
        } else {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const parsed = JSON.parse(body || '{}');
                    await handleForgotChannels(parsed.studentId || parsed.student_no || parsed.identifier || '');
                } catch (_) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' }));
                }
            });
        }
        return;
    }

    // ── API: Send / Resend / Switch Channel OTP for Forgot Password ────────
    if (urlPath === '/api/auth/forgot-password/otp/send' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const rawId = String(parsed.studentId || parsed.student_no || parsed.identifier || '').trim();
                const targetChannel = String(parsed.channel || parsed.preferredChannel || '').trim().toLowerCase();

                if (!rawId) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                    return;
                }
                const lower = rawId.toLowerCase();
                if (lower === 'admin' || lower === 'superadmin' || lower.includes('admin@')) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Forgot Password via OTP is available for student grantee accounts only.' }));
                    return;
                }
                if (targetChannel !== 'email' && targetChannel !== 'sms') {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Please select a valid verification method: Email or SMS.' }));
                    return;
                }

                const eligibility = await validateGranteeEligibility(rawId);
                if (!eligibility.isEligible) {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: eligibility.message }));
                    return;
                }

                const grantee = eligibility.grantee;
                const cleanId = String(grantee.student_no || rawId).trim();
                const contacts = resolveGranteeOtpContacts(grantee);
                const smsConfigured = Boolean(getSemaphoreApiKey());
                const emailConfigured = Boolean(getGmailTransporter({ pooled: true }));
                const availableChannels = {
                    sms: Boolean(contacts.hasSms && smsConfigured),
                    email: Boolean(contacts.hasEmail && emailConfigured)
                };
                const displayMaskedPhone = contacts.maskedPhone || 'Not registered';
                const displayMaskedEmail = contacts.maskedEmail || 'Not registered';

                if (targetChannel === 'email' && !contacts.hasEmail) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'email',
                        availableChannels,
                        error: 'No valid email address is registered for your account. Please select SMS verification instead.'
                    }));
                    return;
                }
                if (targetChannel === 'sms' && !contacts.hasSms) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'sms',
                        availableChannels,
                        error: 'No valid Philippine mobile number is registered for your account. Please select Email verification instead.'
                    }));
                    return;
                }
                if (targetChannel === 'sms' && !smsConfigured) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'sms',
                        availableChannels,
                        error: 'SMS gateway is temporarily unavailable. Please choose Email verification instead.'
                    }));
                    return;
                }
                if (targetChannel === 'email' && !emailConfigured) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        channel: 'email',
                        availableChannels,
                        error: 'Email SMTP gateway is temporarily unavailable. Please choose SMS verification instead.'
                    }));
                    return;
                }

                let prevSession = forgotPasswordOtpSessions.get(cleanId);
                if (!prevSession) {
                    const { documents } = await readGranteeDocumentsFresh(cleanId, grantee.uid);
                    if (documents && documents.forgot_password_otp && typeof documents.forgot_password_otp === 'object') {
                        prevSession = documents.forgot_password_otp;
                    }
                }

                const now = Date.now();
                if (prevSession) {
                    const channelCooldownUntil = (prevSession.channelCooldowns && prevSession.channelCooldowns[targetChannel]) ||
                        ((!prevSession.channelCooldowns && prevSession.channel === targetChannel) ? prevSession.resendAvailableAt : 0);
                    const prevSameChannelFailed = prevSession.channel === targetChannel && prevSession.deliveryStatus === 'failed';

                    if (!prevSameChannelFailed && now < channelCooldownUntil) {
                        const waitSecs = Math.max(1, Math.ceil((channelCooldownUntil - now) / 1000));
                        const label = targetChannel === 'email' ? 'Email' : 'SMS';
                        res.writeHead(429, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            channel: targetChannel,
                            cooldownRemaining: waitSecs,
                            channelCooldowns: serializeChannelCooldowns(prevSession, now),
                            error: `Please wait ${waitSecs} seconds before requesting a new ${label} OTP.`
                        }));
                        return;
                    }

                    if (prevSession.resendCount >= 8 && (now - (prevSession.resendWindowStart || 0) < 3600000)) {
                        res.writeHead(429, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: 'Rate limit exceeded: Maximum password reset OTP requests per hour reached. Please try again later.'
                        }));
                        return;
                    }
                }

                const otp = String(crypto.randomInt(100000, 1000000));
                const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
                const newExpiresAt = now + (OTP_EXPIRY_SECONDS * 1000);
                const challengeId = crypto.randomBytes(12).toString('hex');

                const withinWindow = prevSession && (now - (prevSession.resendWindowStart || 0) < 3600000);
                const resendWindowStart = withinWindow ? prevSession.resendWindowStart : now;
                const resendCount = withinWindow ? (prevSession.resendCount || 0) + 1 : 1;

                const carriedHashes = (prevSession && Array.isArray(prevSession.validHashes))
                    ? prevSession.validHashes.filter(item => item && item.expiresAt > now)
                    : (prevSession && prevSession.otpHash && prevSession.expiresAt > now
                        ? [{ hash: prevSession.otpHash, expiresAt: prevSession.expiresAt }]
                        : []);
                const validHashes = [{ hash: otpHash, expiresAt: newExpiresAt }, ...carriedHashes].slice(0, 4);

                const updatedCooldowns = (prevSession && prevSession.channelCooldowns)
                    ? { ...prevSession.channelCooldowns }
                    : { sms: 0, email: 0 };
                updatedCooldowns[targetChannel] = now + (OTP_RESEND_COOLDOWN_SECONDS * 1000);

                const sessionObj = {
                    purpose: 'forgot_password',
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid || null,
                    otpHash,
                    validHashes,
                    channel: targetChannel,
                    phone: contacts.phone,
                    email: contacts.email,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: 'sending',
                    deliveryMessage: null,
                    deliveryError: null,
                    deliveryLatencyMs: null,
                    expiresAt: newExpiresAt,
                    attempts: 0,
                    resendAvailableAt: updatedCooldowns[targetChannel],
                    channelCooldowns: updatedCooldowns,
                    resendCount,
                    resendWindowStart,
                    createdAt: now
                };
                forgotPasswordOtpSessions.set(cleanId, sessionObj);

                const persistObj = {
                    purpose: 'forgot_password',
                    challengeId,
                    studentId: cleanId,
                    otpHash,
                    validHashes,
                    channel: targetChannel,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    expiresAt: newExpiresAt,
                    attempts: 0,
                    channelCooldowns: updatedCooldowns,
                    resendCount,
                    resendWindowStart,
                    createdAt: now
                };
                const persistPromise = patchGranteeDocumentsField(cleanId, grantee.uid, (docs) => {
                    docs.forgot_password_otp = persistObj;
                });

                const challengeToken = signPasswordChangePayload({
                    purpose: 'forgot_password_challenge',
                    challengeId,
                    studentId: cleanId,
                    granteeUid: grantee.uid || null,
                    otpHash,
                    validHashes,
                    channel: targetChannel,
                    expiresAt: newExpiresAt
                });

                const targetMasked = targetChannel === 'email' ? displayMaskedEmail : displayMaskedPhone;
                console.log(`[FORGOT PASSWORD OTP] Dispatched ${targetChannel.toUpperCase()} OTP for student ${cleanId} -> ${targetMasked} (valid 10m)`);

                const dispatchPromise = dispatchForgotPasswordOtpViaChannel({
                    session: sessionObj,
                    channel: targetChannel,
                    otp,
                    grantee
                });
                const fastWaitMs = targetChannel === 'email' ? 6500 : 4200;
                const [outcome] = await Promise.all([
                    awaitFastOtpDispatch(dispatchPromise, fastWaitMs),
                    persistPromise
                ]);

                if (!outcome.timedOut && outcome.result && !outcome.result.success) {
                    sessionObj.channelCooldowns[targetChannel] = 0;
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        studentId: cleanId,
                        channel: targetChannel,
                        deliveryStatus: 'failed',
                        deliveryError: sessionObj.deliveryError,
                        availableChannels,
                        maskedPhone: displayMaskedPhone,
                        maskedEmail: displayMaskedEmail,
                        error: sessionObj.deliveryError || `Failed to send OTP via ${targetChannel.toUpperCase()}.`
                    }));
                    return;
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    studentId: cleanId,
                    channel: targetChannel,
                    maskedPhone: displayMaskedPhone,
                    maskedEmail: displayMaskedEmail,
                    availableChannels,
                    deliveryStatus: sessionObj.deliveryStatus,
                    deliveryMessage: sessionObj.deliveryMessage,
                    deliveryError: sessionObj.deliveryError,
                    deliveryLatencyMs: sessionObj.deliveryLatencyMs,
                    resendCooldown: OTP_RESEND_COOLDOWN_SECONDS,
                    channelCooldowns: serializeChannelCooldowns(sessionObj),
                    expiresIn: OTP_EXPIRY_SECONDS,
                    challengeToken,
                    message: `A 6-digit password reset code has been sent via ${targetChannel === 'email' ? 'Email' : 'SMS'} to ${targetMasked}.`
                }));
            } catch (err) {
                console.error('[API forgot-password/otp/send error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Live Delivery Status Telemetry for Forgot Password OTP ────────
    if (urlPath === '/api/auth/forgot-password/otp/delivery-status' && (req.method === 'GET' || req.method === 'POST')) {
        const handleForgotDeliveryStatus = async (rawId) => {
            const cleanId = String(rawId || '').trim();
            if (!cleanId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Student ID is required.' }));
                return;
            }
            const session = forgotPasswordOtpSessions.get(cleanId);
            if (!session) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, hasActiveSession: false, studentId: cleanId }));
                return;
            }
            const now = Date.now();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                hasActiveSession: true,
                studentId: cleanId,
                channel: session.channel,
                deliveryStatus: session.deliveryStatus,
                deliveryMessage: session.deliveryMessage,
                deliveryError: session.deliveryError,
                deliveryLatencyMs: session.deliveryLatencyMs,
                maskedPhone: session.maskedPhone,
                maskedEmail: session.maskedEmail,
                availableChannels: session.availableChannels,
                channelCooldowns: serializeChannelCooldowns(session, now),
                expiresIn: Math.max(0, Math.ceil((session.expiresAt - now) / 1000))
            }));
        };

        if (req.method === 'GET') {
            const parsedUrl = new URL(req.url, 'http://localhost');
            await handleForgotDeliveryStatus(parsedUrl.searchParams.get('studentId') || parsedUrl.searchParams.get('student_no') || '');
        } else {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const parsed = JSON.parse(body || '{}');
                    await handleForgotDeliveryStatus(parsed.studentId || parsed.student_no || '');
                } catch (_) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload.' }));
                }
            });
        }
        return;
    }

    // ── API: Verify Forgot Password OTP & Issue Single-Use Reset Token ─────
    if (urlPath === '/api/auth/forgot-password/otp/verify' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const cleanId = String(parsed.studentId || parsed.student_no || parsed.identifier || '').trim();
                const rawOtp = String(parsed.otp || parsed.otpCode || '').trim();
                const challengeToken = typeof parsed.challengeToken === 'string' ? parsed.challengeToken.trim() : '';

                if (!cleanId || !rawOtp) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Student ID and 6-digit OTP code are required.' }));
                    return;
                }

                if (!/^\d{6}$/.test(rawOtp)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'OTP must be a valid 6-digit numeric code.' }));
                    return;
                }

                const now = Date.now();
                let session = forgotPasswordOtpSessions.get(cleanId);
                let granteeUid = session?.granteeUid || null;
                let freshDocs = null;

                if (!session) {
                    const readRes = await readGranteeDocumentsFresh(cleanId);
                    freshDocs = readRes.documents || {};
                    if (freshDocs.forgot_password_otp && typeof freshDocs.forgot_password_otp === 'object') {
                        session = { ...freshDocs.forgot_password_otp };
                        forgotPasswordOtpSessions.set(cleanId, session);
                    }
                }

                if (!session && challengeToken) {
                    const signedChallenge = verifySignedPasswordChangePayload(challengeToken);
                    const normClean = cleanId.replace(/[- ]/g, '').toLowerCase();
                    const normSigned = String(signedChallenge?.studentId || '').replace(/[- ]/g, '').toLowerCase();
                    const cid = signedChallenge?.challengeId;
                    const alreadyConsumedInMem = Boolean(cid && consumedForgotPasswordChallenges.has(cid));
                    const alreadyConsumedInDb = Boolean(
                        cid &&
                        freshDocs &&
                        (freshDocs.forgot_password_last_consumed_challenge === cid ||
                            freshDocs.forgot_password_verified?.challengeId === cid)
                    );
                    if (
                        signedChallenge &&
                        signedChallenge.purpose === 'forgot_password_challenge' &&
                        normSigned === normClean &&
                        !alreadyConsumedInMem &&
                        !alreadyConsumedInDb
                    ) {
                        session = {
                            purpose: 'forgot_password',
                            challengeId: cid,
                            studentId: cleanId,
                            granteeUid: signedChallenge.granteeUid || null,
                            otpHash: signedChallenge.otpHash,
                            validHashes: signedChallenge.validHashes || [],
                            channel: signedChallenge.channel || 'email',
                            expiresAt: signedChallenge.expiresAt,
                            attempts: 0
                        };
                        granteeUid = session.granteeUid;
                        forgotPasswordOtpSessions.set(cleanId, session);
                    }
                }

                if (!session) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'No active password reset OTP found. Please request a new verification code.'
                    }));
                    return;
                }

                if (now > session.expiresAt) {
                    forgotPasswordOtpSessions.delete(cleanId);
                    patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                        delete docs.forgot_password_otp;
                    }).catch(() => { });
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        expired: true,
                        error: 'This OTP code has expired. Please request a new verification code.'
                    }));
                    return;
                }

                if ((session.attempts || 0) >= 5) {
                    forgotPasswordOtpSessions.delete(cleanId);
                    patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                        delete docs.forgot_password_otp;
                    }).catch(() => { });
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        invalidated: true,
                        error: 'Maximum verification attempts exceeded. For security, this OTP has been invalidated. Please request a new code.'
                    }));
                    return;
                }

                const candidateHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
                const candidateBuf = Buffer.from(candidateHash, 'hex');
                const rawPool = [
                    { hash: session.otpHash, expiresAt: session.expiresAt },
                    ...(Array.isArray(session.validHashes) ? session.validHashes : [])
                ].filter(item => item && item.hash && item.expiresAt > now);

                let isMatch = false;
                for (const entry of rawPool) {
                    try {
                        const storedBuf = Buffer.from(entry.hash, 'hex');
                        if (candidateBuf.length === storedBuf.length && crypto.timingSafeEqual(candidateBuf, storedBuf)) {
                            isMatch = true;
                        }
                    } catch (_) { }
                }

                if (!isMatch) {
                    session.attempts = (session.attempts || 0) + 1;
                    const remaining = 5 - session.attempts;
                    if (remaining <= 0) {
                        forgotPasswordOtpSessions.delete(cleanId);
                        await patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                            delete docs.forgot_password_otp;
                        });
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            invalidated: true,
                            error: 'Invalid OTP code. Maximum attempts reached. This code has been invalidated.'
                        }));
                        return;
                    }
                    await patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                        if (docs.forgot_password_otp && typeof docs.forgot_password_otp === 'object') {
                            docs.forgot_password_otp.attempts = session.attempts;
                        }
                    });
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        remainingAttempts: remaining,
                        error: `Invalid OTP code. You have ${remaining} attempt(s) remaining.`
                    }));
                    return;
                }

                const verifiedChannel = session.channel === 'sms' ? 'sms' : 'email';
                const verifiedChallengeId = session.challengeId || null;
                forgotPasswordOtpSessions.delete(cleanId);
                if (verifiedChallengeId) {
                    consumedForgotPasswordChallenges.set(verifiedChallengeId, Math.max(session.expiresAt || 0, now + OTP_EXPIRY_SECONDS * 1000));
                }

                const nonce = crypto.randomBytes(16).toString('hex');
                const tokenExpiresAt = now + FORGOT_PASSWORD_TOKEN_TTL_MS;
                const resetToken = signPasswordChangePayload({
                    purpose: 'forgot_password_reset',
                    studentId: cleanId,
                    channel: verifiedChannel,
                    nonce,
                    verifiedAt: now,
                    expiresAt: tokenExpiresAt
                });

                verifiedForgotPasswordTokens.set(nonce, {
                    studentId: cleanId,
                    channel: verifiedChannel,
                    expiresAt: tokenExpiresAt,
                    consumed: false
                });

                await patchGranteeDocumentsField(cleanId, granteeUid, (docs) => {
                    delete docs.forgot_password_otp;
                    if (verifiedChallengeId) {
                        docs.forgot_password_last_consumed_challenge = verifiedChallengeId;
                    }
                    docs.forgot_password_verified = {
                        nonce,
                        challengeId: verifiedChallengeId,
                        channel: verifiedChannel,
                        verifiedAt: now,
                        expiresAt: tokenExpiresAt,
                        consumed: false
                    };
                });

                const channelLabel = verifiedChannel === 'email' ? 'Email' : 'SMS';
                fetch(`${SUPABASE_REST_URL}/audit_logs`, {
                    method: 'POST',
                    headers: {
                        'apikey': SUPABASE_ANON_KEY,
                        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        action: `Forgot password ${channelLabel} OTP verified`,
                        userName: cleanId,
                        role: 'Student',
                        studentId: cleanId,
                        timestamp: new Date(now).toISOString()
                    })
                }).catch(() => { });

                console.log(`[FORGOT PASSWORD OTP] Verification SUCCESS via ${channelLabel} for student ${cleanId}.`);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    verified: true,
                    channel: verifiedChannel,
                    studentId: cleanId,
                    resetToken,
                    expiresIn: Math.round(FORGOT_PASSWORD_TOKEN_TTL_MS / 1000),
                    message: `${channelLabel} OTP verified successfully. Please set your new password.`
                }));
            } catch (err) {
                console.error('[API forgot-password/otp/verify error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Complete Forgot Password Reset (Requires Valid Single-Use OTP Reset Token) ──
    if (urlPath === '/api/auth/forgot-password/reset' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const rawId = String(parsed.studentId || parsed.student_no || parsed.identifier || '').trim();
                const resetToken = String(parsed.resetToken || '').trim();
                const newPassword = typeof parsed.newPassword === 'string' ? parsed.newPassword : '';
                const confirmPassword = typeof parsed.confirmPassword === 'string' ? parsed.confirmPassword : newPassword;

                if (!rawId || !resetToken) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'OTP verification is required before resetting your password.'
                    }));
                    return;
                }

                // 1. Validate HMAC signature, purpose, student binding, expiry, and single-use state
                const payload = verifySignedPasswordChangePayload(resetToken);
                if (!payload || payload.purpose !== 'forgot_password_reset' || !payload.nonce) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'Invalid password reset token. Please verify a new OTP code.'
                    }));
                    return;
                }

                const normRaw = rawId.replace(/[- ]/g, '').toLowerCase();
                const normPayload = String(payload.studentId || '').replace(/[- ]/g, '').toLowerCase();
                if (!normRaw || normRaw !== normPayload) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'Reset token does not match this student account.'
                    }));
                    return;
                }

                const now = Date.now();
                if (now > Number(payload.expiresAt || 0)) {
                    verifiedForgotPasswordTokens.delete(payload.nonce);
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        expired: true,
                        error: 'Your verification session has expired. Please request a new OTP code.'
                    }));
                    return;
                }

                const memRecord = verifiedForgotPasswordTokens.get(payload.nonce);
                if (memRecord && memRecord.consumed === true) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'This password reset verification has already been used. Please request a new OTP.'
                    }));
                    return;
                }

                // 2. Load authoritative student grantee record
                invalidateGranteeCache(rawId);
                const eligibility = await validateGranteeEligibility(rawId);
                if (!eligibility.isEligible || !eligibility.grantee) {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: eligibility.message || `Student ID "${rawId}" was not found.`
                    }));
                    return;
                }

                const grantee = eligibility.grantee;
                const canonicalStudentNo = String(grantee.student_no || rawId).trim();
                const cleanNo = canonicalStudentNo.replace(/[- ]/g, '');

                // 3. Enforce PasswordPolicy server-side
                const policyErr = validateResetPasswordPolicy(newPassword, confirmPassword, [rawId, canonicalStudentNo, cleanNo]);
                if (policyErr) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: policyErr }));
                    return;
                }

                // 4. Verify single-use state against fresh Supabase documents
                const { matchQuery, documents: freshDocs } = await readGranteeDocumentsFresh(canonicalStudentNo, grantee.uid);
                const dbRecord = freshDocs?.forgot_password_verified;
                if (dbRecord && typeof dbRecord === 'object') {
                    if (dbRecord.nonce === payload.nonce && dbRecord.consumed === true) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: 'This password reset verification has already been used. Please request a new OTP.'
                        }));
                        return;
                    }
                    if (dbRecord.nonce && dbRecord.nonce !== payload.nonce && !memRecord) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: 'A newer password reset verification superseded this code. Please verify again.'
                        }));
                        return;
                    }
                }

                const nowIso = new Date(now).toISOString();
                const verifiedChannel = payload.channel === 'sms' ? 'sms' : 'email';
                const authBaseUrl = SUPABASE_REST_URL.replace('/rest/v1', '/auth/v1');
                const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
                const oldUid = (grantee.uid && isUuidString(grantee.uid)) ? String(grantee.uid).trim() : null;

                let activeUid = oldUid;
                let activeAuthEmail = (freshDocs?.auth_email || freshDocs?.authEmail || `${cleanNo || canonicalStudentNo}@scholardoc.com`).trim();
                let updatedInPlace = false;

                // 5a. Priority 1: Direct Supabase Auth Admin API update (when SUPABASE_SERVICE_ROLE_KEY is configured)
                if (serviceRoleKey && oldUid) {
                    try {
                        const adminUpdateRes = await fetch(`${authBaseUrl}/admin/users/${encodeURIComponent(oldUid)}`, {
                            method: 'PUT',
                            headers: {
                                'Content-Type': 'application/json',
                                'apikey': serviceRoleKey,
                                'Authorization': `Bearer ${serviceRoleKey}`
                            },
                            body: JSON.stringify({
                                password: newPassword,
                                user_metadata: {
                                    has_custom_password: true,
                                    first_login_completed: true,
                                    password_updated_at: nowIso,
                                    password_reset_at: nowIso,
                                    student_no: canonicalStudentNo
                                }
                            }),
                            signal: AbortSignal.timeout(8000)
                        });
                        if (adminUpdateRes.ok) {
                            const updatedUser = await adminUpdateRes.json().catch(() => ({}));
                            activeUid = updatedUser?.id || oldUid;
                            if (updatedUser?.email) activeAuthEmail = String(updatedUser.email).trim();
                            updatedInPlace = true;
                        }
                    } catch (_) { }
                }

                // 5b. Priority 2: If account still uses initial Student ID password, update in-place via user session
                if (!updatedInPlace) {
                    const initialEmails = [...new Set([
                        freshDocs?.auth_email,
                        freshDocs?.authEmail,
                        `${canonicalStudentNo}@scholardoc.com`,
                        `${canonicalStudentNo}_auth@scholardoc.com`,
                        cleanNo ? `${cleanNo}@scholardoc.com` : null,
                        cleanNo ? `${cleanNo}_auth@scholardoc.com` : null
                    ].filter(Boolean))];
                    const initialPasswords = [...new Set([canonicalStudentNo, cleanNo].filter(p => p && p.length >= 6))];

                    for (const tryEmail of initialEmails) {
                        for (const tryPwd of initialPasswords) {
                            try {
                                const signInRes = await fetch(`${authBaseUrl}/token?grant_type=password`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
                                    body: JSON.stringify({ email: tryEmail, password: tryPwd }),
                                    signal: AbortSignal.timeout(6000)
                                });
                                if (signInRes.status === 200) {
                                    const tokenData = await signInRes.json().catch(() => ({}));
                                    if (tokenData.access_token) {
                                        const updRes = await fetch(`${authBaseUrl}/user`, {
                                            method: 'PUT',
                                            headers: {
                                                'Content-Type': 'application/json',
                                                'apikey': SUPABASE_ANON_KEY,
                                                'Authorization': `Bearer ${tokenData.access_token}`
                                            },
                                            body: JSON.stringify({
                                                password: newPassword,
                                                data: {
                                                    ...(tokenData.user?.user_metadata || {}),
                                                    has_custom_password: true,
                                                    first_login_completed: true,
                                                    password_updated_at: nowIso,
                                                    password_reset_at: nowIso,
                                                    student_no: canonicalStudentNo
                                                }
                                            }),
                                            signal: AbortSignal.timeout(7000)
                                        });
                                        if (updRes.ok) {
                                            activeUid = tokenData.user?.id || oldUid;
                                            activeAuthEmail = tryEmail;
                                            updatedInPlace = true;
                                            break;
                                        }
                                    }
                                }
                            } catch (_) { }
                        }
                        if (updatedInPlace) break;
                    }
                }

                // 5c. Priority 3: Provision fresh dedicated Supabase Auth identity bound strictly to student_grantees
                //     (invalidates forgotten credentials via enforce_canonical_auth_email = true)
                if (!updatedInPlace) {
                    const randHex = crypto.randomBytes(4).toString('hex');
                    const resetEmail = `${(cleanNo || canonicalStudentNo).replace(/[^a-zA-Z0-9._-]/g, '')}_r${randHex}@scholardoc.com`;
                    const signUpRes = await fetch(`${authBaseUrl}/signup`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'apikey': SUPABASE_ANON_KEY
                        },
                        body: JSON.stringify({
                            email: resetEmail,
                            password: newPassword,
                            data: {
                                has_custom_password: true,
                                first_login_completed: true,
                                otp_verified_at: freshDocs?.otp_verified_at || nowIso,
                                password_updated_at: nowIso,
                                password_reset_at: nowIso,
                                student_no: canonicalStudentNo
                            }
                        }),
                        signal: AbortSignal.timeout(8000)
                    });

                    const signUpData = await signUpRes.json().catch(() => ({}));
                    const provisionedUid = signUpData?.user?.id || signUpData?.id || null;
                    if (!signUpRes.ok || !provisionedUid) {
                        const errDetail = signUpData?.msg || signUpData?.error_description || signUpData?.message || 'Unable to update authentication credentials.';
                        console.error('[FORGOT PASSWORD RESET] Auth provisioning failed:', errDetail);
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: `Failed to reset password: ${errDetail}`
                        }));
                        return;
                    }

                    // Verify new credentials immediately authenticate cleanly before linking
                    const verifySignIn = await fetch(`${authBaseUrl}/token?grant_type=password`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
                        body: JSON.stringify({ email: resetEmail, password: newPassword }),
                        signal: AbortSignal.timeout(6000)
                    });
                    if (verifySignIn.status !== 200) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            error: 'Password reset could not be confirmed by the authentication service. Please try again.'
                        }));
                        return;
                    }

                    activeUid = provisionedUid;
                    activeAuthEmail = resetEmail;
                }

                // 6. Atomically update student_grantees with canonical auth email, new UID, and consumed reset proof
                const headers = {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                };

                const nextDocs = { ...(freshDocs || {}) };
                delete nextDocs.forgot_password_otp;
                nextDocs.auth_email = activeAuthEmail;
                nextDocs.enforce_canonical_auth_email = true;
                nextDocs.first_login_completed = true;
                nextDocs.has_custom_password = true;
                nextDocs.otp_verified_at = nextDocs.otp_verified_at || nowIso;
                nextDocs.password_updated_at = nowIso;
                nextDocs.password_reset_at = nowIso;
                nextDocs.password_reset_otp_channel = verifiedChannel;
                nextDocs.forgot_password_verified = {
                    nonce: payload.nonce,
                    channel: verifiedChannel,
                    expiresAt: payload.expiresAt,
                    consumed: true,
                    consumedAt: now
                };

                const granteePatch = { documents: nextDocs };
                if (activeUid && isUuidString(activeUid)) {
                    granteePatch.uid = activeUid;
                }

                const patchTarget = matchQuery || buildStudentQueryFilter(canonicalStudentNo);
                const dbPatchRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?${patchTarget}`, {
                    method: 'PATCH',
                    headers,
                    body: JSON.stringify(granteePatch),
                    signal: AbortSignal.timeout(6000)
                });
                if (!dbPatchRes.ok) {
                    const patchErr = await dbPatchRes.text().catch(() => '');
                    console.error('[FORGOT PASSWORD RESET] Failed syncing student_grantees:', patchErr);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: false,
                        error: 'Unable to synchronize your new password with your student profile. Please try again.'
                    }));
                    return;
                }

                // 7. Migrate linked UID references (notifications, FCM tokens, legacy students row) if UID rotated
                if (oldUid && activeUid && oldUid !== activeUid) {
                    const migrationTasks = [
                        fetch(`${SUPABASE_REST_URL}/notifications?studentId=eq.${encodeURIComponent(oldUid)}`, {
                            method: 'PATCH',
                            headers,
                            body: JSON.stringify({ studentId: activeUid }),
                            signal: AbortSignal.timeout(4500)
                        }),
                        fetch(`${SUPABASE_REST_URL}/user_fcm_tokens?user_id=eq.${encodeURIComponent(oldUid)}`, {
                            method: 'PATCH',
                            headers,
                            body: JSON.stringify({ user_id: activeUid }),
                            signal: AbortSignal.timeout(4500)
                        }),
                        fetch(`${SUPABASE_REST_URL}/students?uid=eq.${encodeURIComponent(oldUid)}`, {
                            method: 'PATCH',
                            headers,
                            body: JSON.stringify({ uid: activeUid }),
                            signal: AbortSignal.timeout(4500)
                        })
                    ];
                    await Promise.allSettled(migrationTasks);
                }

                // 8. Consume reset token in memory, refresh caches, and log audit trail
                verifiedForgotPasswordTokens.set(payload.nonce, {
                    studentId: canonicalStudentNo,
                    channel: verifiedChannel,
                    expiresAt: payload.expiresAt,
                    consumed: true
                });
                completedFirstLoginStudents.add(canonicalStudentNo);
                if (cleanNo) completedFirstLoginStudents.add(cleanNo);
                saveOtpAuthState();
                invalidateGranteeCache(canonicalStudentNo, grantee);

                const channelLabel = verifiedChannel === 'sms' ? 'SMS' : 'Email';
                fetch(`${SUPABASE_REST_URL}/audit_logs`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        action: `Reset account password via ${channelLabel} OTP`,
                        userName: grantee.full_name || grantee.fullName || canonicalStudentNo,
                        role: 'Student',
                        studentId: canonicalStudentNo,
                        timestamp: nowIso
                    })
                }).catch(() => { });

                if (activeUid) {
                    fetch(`${SUPABASE_REST_URL}/notifications`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            studentId: activeUid,
                            title: 'Password Reset Successful',
                            message: `Your ScholarDoc password was reset via ${channelLabel} OTP verification. If you did not request this reset, please contact the Scholarship Office immediately.`,
                            type: 'success',
                            isRead: false,
                            timestamp: nowIso
                        })
                    }).catch(() => { });
                }

                console.log(`[FORGOT PASSWORD RESET] SUCCESS for student ${canonicalStudentNo} via ${channelLabel} OTP (inPlace=${updatedInPlace}).`);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    studentId: canonicalStudentNo,
                    channel: verifiedChannel,
                    message: 'Your password has been reset successfully! You can now sign in with your new password.'
                }));
            } catch (err) {
                console.error('[API forgot-password/reset error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Get Current Academic Period ─────────────────────────────────
    if (urlPath === '/api/academic-term/current' && req.method === 'GET') {
        await syncAcademicTermFromDb();
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store, no-cache, must-revalidate'
        });
        res.end(JSON.stringify({
            academicYear: activeAcademicYear,
            semester: activeSemester,
            updated_at: activeTermUpdatedAt,
            displayString: `AY ${activeAcademicYear} • ${activeSemester}`
        }));
        return;
    }

    // ── API: Public Stats (Total Active Scholars) ─────────────────────────
    if ((urlPath === '/api/public/stats' || urlPath === '/api/stats/active-scholars') && req.method === 'GET') {
        try {
            const headers = {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Prefer': 'count=exact'
            };
            const countRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?select=id`, {
                headers,
                signal: AbortSignal.timeout(6000)
            });
            const range = countRes.headers.get('content-range');
            let count = 0;
            if (range && range.includes('/')) {
                count = parseInt(range.split('/')[1], 10) || 0;
            } else if (countRes.ok) {
                const rows = await countRes.json();
                count = Array.isArray(rows) ? rows.length : 0;
            }
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-cache'
            });
            res.end(JSON.stringify({
                success: true,
                activeScholars: count,
                timestamp: new Date().toISOString()
            }));
        } catch (err) {
            res.writeHead(500, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            });
            res.end(JSON.stringify({ success: false, error: err.message, activeScholars: 0 }));
        }
        return;
    }

    // ── API: Public Scholarship Programs ─────────────────────────────
    if ((urlPath === '/api/public/scholarships' || urlPath === '/api/scholarships/public') && req.method === 'GET') {
        try {
            const headers = {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            };
            const resSup = await fetch(`${SUPABASE_REST_URL}/scholarships?select=*&order=name.asc`, {
                headers,
                signal: AbortSignal.timeout(6000)
            });
            if (!resSup.ok) throw new Error(`Supabase error: ${resSup.status}`);
            const data = await resSup.json();
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=15, stale-while-revalidate=30'
            });
            res.end(JSON.stringify({ success: true, scholarships: data }));
        } catch (err) {
            res.writeHead(500, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            });
            res.end(JSON.stringify({ success: false, error: err.message, scholarships: [] }));
        }
        return;
    }

    // ── API: Push Notification Broadcast for Announcements ───────────────
    if (urlPath === '/api/notifications/broadcast-announcement' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const result = await broadcastAnnouncementNotification(parsed);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
            } catch (err) {
                console.error('[API broadcast-announcement error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Send Targeted Push Notification to a Student ─────────────────
    if (urlPath === '/api/notifications/push' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const result = await sendStudentPushNotification({
                    targetStudentId: parsed.studentId || parsed.student_id || parsed.userId || parsed.uid,
                    title: parsed.title,
                    message: parsed.message || parsed.body,
                    type: parsed.type,
                    notifId: parsed.id || parsed.notifId,
                    announcementId: parsed.announcementId
                });
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
            } catch (err) {
                console.error('[API send-push error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Delete Announcement and Purge Associated Notifications ───────
    if (urlPath === '/api/announcements/delete' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const { id } = JSON.parse(body || '{}');
                if (!id) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Missing announcement id' }));
                    return;
                }
                const headers = {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                };
                // 1. Delete announcement
                await fetch(`${SUPABASE_REST_URL}/announcements?id=eq.${encodeURIComponent(id)}`, {
                    method: 'DELETE',
                    headers
                });
                // 2. Permanently delete all associated notifications
                await fetch(`${SUPABASE_REST_URL}/notifications?announcementId=eq.${encodeURIComponent(id)}`, {
                    method: 'DELETE',
                    headers
                });
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, message: 'Announcement and notifications permanently deleted' }));
            } catch (err) {
                console.error('[API announcement delete error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Google Document AI Sticker Scanner (Legacy & Superadmin) ───
    if (urlPath === '/api/document-ai/scan-sticker' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const base64Image = parsed.image;
                const expectedBirthdate = parsed.expectedBirthdate || parsed.birthdate;

                if (!parsed.academicYear && !parsed.currentYear || !parsed.semester && !parsed.currentSem) {
                    await syncAcademicTermFromDb();
                }
                const targetYear = parsed.academicYear || parsed.currentYear || activeAcademicYear;
                const targetSem = parsed.semester || parsed.currentSem || activeSemester;
                const normTargetYear = normalizeYear(targetYear);
                const normTargetSem = normalizeSemester(targetSem);

                if (!base64Image) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'No image provided' }));
                    return;
                }

                const cacheKey = getSha256(`sticker:${expectedBirthdate || ''}:${normTargetYear}:${normTargetSem}:${base64Image}`);
                const cachedRes = getFromCache(documentAiEndpointCache, cacheKey);
                if (cachedRes) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ...cachedRes, cached: true }));
                    return;
                }

                const { text, engine } = await callDocumentOcr(base64Image, { isSticker: true });
                const parsedSticker = parseStickerText(text, targetYear, targetSem) || {};
                const birthdateRes = verifyBirthdateMatch(text, expectedBirthdate) || {};

                const responseData = {
                    success: true,
                    ...parsedSticker,
                    birthdate: birthdateRes.detectedBirthdate,
                    birthdateMatches: birthdateRes.matches === true,
                    rawText: text,
                    text: text,
                    extractedText: text,
                    engine
                };
                setInCache(documentAiEndpointCache, cacheKey, responseData);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(responseData));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
        });
        return;
    }

    // ── API: Front ID Name Verification ──────────────────────────────────
    if (urlPath === '/api/document-ai/scan-front-id' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const base64Image = parsed.image;
                const expectedName = parsed.expectedName || parsed.fullName || parsed.name || '';

                if (!base64Image) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'No image provided' }));
                    return;
                }

                const cacheKey = getSha256(`front:${expectedName.trim().toUpperCase()}:${base64Image}`);
                const cachedRes = getFromCache(documentAiEndpointCache, cacheKey);
                if (cachedRes) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ...cachedRes, cached: true }));
                    return;
                }

                const { text, engine } = await callDocumentOcr(base64Image, { isSticker: false, expectedName });
                const nameRes = verifyNameMatch(text, expectedName);

                const responseData = {
                    success: true,
                    nameMatches: nameRes.matches,
                    detectedName: nameRes.detectedName,
                    confidence: nameRes.confidence,
                    engine,
                    rawText: text,
                    message: nameRes.message
                };
                setInCache(documentAiEndpointCache, cacheKey, responseData);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(responseData));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
        });
        return;
    }

    // ── API: Back ID Term & Birthdate Verification ───────────────────────
    if (urlPath === '/api/document-ai/scan-back-id' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const base64Image = parsed.image;
                const expectedBirthdate = parsed.expectedBirthdate || parsed.birthdate;
                if ((!parsed.academicYear && !parsed.currentYear) || (!parsed.semester && !parsed.currentSem)) {
                    await syncAcademicTermFromDb();
                }
                const targetYear = parsed.academicYear || parsed.currentYear || activeAcademicYear;
                const targetSem = parsed.semester || parsed.currentSem || activeSemester;
                const normTargetYear = normalizeYear(targetYear);
                const normTargetSem = normalizeSemester(targetSem);

                if (!base64Image) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'No image provided' }));
                    return;
                }

                const cacheKey = getSha256(`back:${expectedBirthdate || ''}:${normTargetYear}:${normTargetSem}:${base64Image}`);
                const cachedRes = getFromCache(documentAiEndpointCache, cacheKey);
                if (cachedRes) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ...cachedRes, cached: true }));
                    return;
                }

                const { text, engine } = await callDocumentOcr(base64Image, { isSticker: true });
                const sticker = parseStickerText(text, targetYear, targetSem) || {};
                const birthdateRes = verifyBirthdateMatch(text, expectedBirthdate) || {};

                // Only treat as mismatch if birthdate was actually detected on ID and conflicts
                const hasDetectedBdate = !!birthdateRes.detectedBirthdate;
                const birthdateValid = hasDetectedBdate ? (birthdateRes.matches === true) : true;
                const isValid = (sticker.isValid === true) && birthdateValid;

                let message = '';
                if (!sticker.stickerFound) {
                    message = "Could not clearly detect an academic year or semester validation sticker on ID. Please ensure the sticker is well-lit and retake the scan.";
                } else if (isValid) {
                    message = `Validation sticker verified via OCR! Matched active school period (AY ${sticker.academicYear} • ${sticker.semester}${birthdateRes.detectedBirthdate ? ` • DOB: ${birthdateRes.detectedBirthdate}` : ''}).`;
                } else if (hasDetectedBdate && !birthdateRes.matches) {
                    message = `The birthdate on your school ID (${birthdateRes.detectedBirthdate}) does not match your registered information. Please check your ID and try again.`;
                } else if (!sticker.isValid) {
                    message = sticker.message;
                } else {
                    message = "The academic year or semester on your ID sticker is not current. Please scan the correct ID.";
                }

                console.log(`[Document OCR Scan] Back ID: AY=${sticker.academicYear}, Sem=${sticker.semester} | Req: AY=${normTargetYear}, Sem=${normTargetSem} | Valid=${isValid} | Reason=${message}`);

                const responseData = {
                    success: true,
                    stickerFound: !!sticker.stickerFound,
                    academicYear: sticker.academicYear,
                    semester: sticker.semester,
                    hasValidationStamp: !!sticker.hasValidationStamp,
                    yearMatches: !!sticker.yearMatches,
                    semesterMatches: !!sticker.semesterMatches,
                    birthdate: birthdateRes.detectedBirthdate,
                    birthdateMatches: birthdateValid,
                    isValid,
                    engine,
                    rawText: text,
                    message
                };
                setInCache(documentAiEndpointCache, cacheKey, responseData);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(responseData));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
        });
        return;
    }

    // ── API: ATM Proof Account Holder & SA Number Verification ────────────
    if (urlPath === '/api/document-ai/scan-atm-proof' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const base64Image = parsed.image;
                const expectedName = parsed.expectedName || parsed.fullName || parsed.name || '';
                const expectedSa = parsed.expectedSaNumber || parsed.saNumber || parsed.sa_number || '';

                if (!base64Image) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'No image provided' }));
                    return;
                }

                const cacheKey = getSha256(`atm:${expectedName.trim().toUpperCase()}:${expectedSa.trim()}:${base64Image}`);
                const cachedRes = getFromCache(documentAiEndpointCache, cacheKey);
                if (cachedRes) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ...cachedRes, cached: true }));
                    return;
                }

                const { text, engine } = await callDocumentOcr(base64Image, { isSticker: false });
                const atmRes = verifyAtmProof(text, expectedName, expectedSa) || {};

                const responseData = {
                    success: true,
                    isValid: !!atmRes.isValid,
                    saMatches: !!atmRes.saMatches,
                    nameMatches: !!atmRes.nameMatches,
                    detectedSaNumber: atmRes.detectedSaNumber,
                    detectedName: atmRes.detectedName,
                    engine,
                    rawText: text,
                    message: atmRes.message
                };
                setInCache(documentAiEndpointCache, cacheKey, responseData);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(responseData));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
        });
        return;
    }

    // ── API: Certificate of Registration (COR) PDF OCR Fallback ───────────
    if (urlPath === '/api/document-ai/scan-cor' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                const base64Pdf = parsed.pdf || parsed.file || '';

                if (!base64Pdf) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'No PDF provided' }));
                    return;
                }

                const cacheKey = getSha256(`cor:${base64Pdf}`);
                const cachedRes = getFromCache(documentAiEndpointCache, cacheKey);
                if (cachedRes) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ...cachedRes, cached: true }));
                    return;
                }

                let text = await callOcrSpace(base64Pdf, { engine: '2', isPdf: true, timeoutMs: 20000 });
                let engine = 'ScholarDoc Server PDF OCR (Engine 2)';
                if (!text || text.replace(/[^A-Za-z0-9]/g, '').length < 40) {
                    const textE1 = await callOcrSpace(base64Pdf, { engine: '1', isPdf: true, timeoutMs: 20000 });
                    if (textE1 && textE1.length > (text ? text.length : 0)) {
                        text = textE1;
                        engine = 'ScholarDoc Server PDF OCR (Engine 1)';
                    }
                }

                const responseData = {
                    success: true,
                    rawText: text || '',
                    text: text || '',
                    engine
                };
                if (text && text.trim().length > 0) {
                    setInCache(documentAiEndpointCache, cacheKey, responseData);
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(responseData));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
        });
        return;
    }

    // ── API: Update Active Academic Period ────────────────────────────────
    if (urlPath === '/api/academic-term/update' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const { academicYear, semester, updated_at } = JSON.parse(body || '{}');
                if (academicYear) activeAcademicYear = String(academicYear).trim();
                if (semester) activeSemester = String(semester).trim();
                activeTermUpdatedAt = (updated_at && String(updated_at).trim()) || new Date().toISOString();
                lastTermDbSyncMs = Date.now();

                // Persist to local disk system_settings.json preserving appearance
                try {
                    saveSystemSettings({
                        academicYear: activeAcademicYear,
                        semester: activeSemester,
                        term_updated_at: activeTermUpdatedAt
                    });
                } catch (fsErr) {
                    console.warn('[Academic Term] Could not save system_settings.json:', fsErr.message);
                }

                // Persist to Supabase authoritative active term record (shared with Super Admin, Registrar & Mobile App)
                await persistActiveTermToSupabase(activeAcademicYear, activeSemester, activeTermUpdatedAt);

                // Best-effort legacy persist to Supabase system_settings (if provisioned)
                try {
                    const headers = {
                        'apikey': SUPABASE_ANON_KEY,
                        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                        'Content-Type': 'application/json',
                        'Prefer': 'resolution=merge-duplicates'
                    };
                    await fetch(`${SUPABASE_REST_URL}/system_settings`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            key: 'academic_term',
                            value: {
                                academic_year: activeAcademicYear,
                                semester: activeSemester,
                                updated_at: activeTermUpdatedAt
                            }
                        })
                    });
                } catch (_) { }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    academicYear: activeAcademicYear,
                    semester: activeSemester,
                    updated_at: activeTermUpdatedAt,
                    displayString: `AY ${activeAcademicYear} • ${activeSemester}`
                }));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
        });
        return;
    }

    // ── API: Get Appearance & Banners Configuration ───────────────────────
    if (urlPath === '/api/appearance' && req.method === 'GET') {
        const settings = getSystemSettings();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            success: true,
            appearance: settings.appearance,
            banners: settings.appearance.banners
        }));
        return;
    }

    // ── API: Update Appearance Preferences (Dark Mode, Defaults) ───────────
    if (urlPath === '/api/appearance' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const payload = JSON.parse(body || '{}');
                const settings = getSystemSettings();
                settings.appearance = {
                    ...settings.appearance,
                    ...payload
                };
                const updated = saveSystemSettings(settings);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    appearance: updated.appearance
                }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: List Carousel Banners ─────────────────────────────────────────
    if (urlPath === '/api/banners' && req.method === 'GET') {
        const settings = getSystemSettings();
        const isOnlyActive = req.url.includes('active=true');
        const banners = isOnlyActive
            ? (settings.appearance.banners || []).filter(b => b.active !== false)
            : (settings.appearance.banners || []);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            success: true,
            banners
        }));
        return;
    }

    // ── API: Create/Upload Carousel Banner (Only Image, No Text) ───────────
    if (urlPath === '/api/banners' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const payload = JSON.parse(body || '{}');
                const base64Image = payload.image;
                if (!base64Image) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'No image provided. Please upload a banner image.' }));
                    return;
                }

                const matches = base64Image.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
                let ext = 'jpg';
                let buffer;
                if (matches) {
                    ext = matches[1].toLowerCase() === 'jpeg' ? 'jpg' : matches[1].toLowerCase();
                    buffer = Buffer.from(matches[2], 'base64');
                } else {
                    buffer = Buffer.from(base64Image, 'base64');
                }

                const bannerDir = path.join(ROOT, 'assets', 'banners');
                if (!fs.existsSync(bannerDir)) fs.mkdirSync(bannerDir, { recursive: true });
                const studentBannerDir = path.join(ROOT, 'student_web', 'assets', 'banners');
                if (!fs.existsSync(studentBannerDir)) fs.mkdirSync(studentBannerDir, { recursive: true });
                const superAdminBannerDir = path.join(ROOT, 'superadmin_web', 'assets', 'banners');
                if (!fs.existsSync(superAdminBannerDir)) fs.mkdirSync(superAdminBannerDir, { recursive: true });

                const bannerId = 'banner_' + Date.now();
                const filename = `${bannerId}.${ext}`;
                fs.writeFileSync(path.join(bannerDir, filename), buffer);
                try { fs.writeFileSync(path.join(studentBannerDir, filename), buffer); } catch (_) {}
                try { fs.writeFileSync(path.join(superAdminBannerDir, filename), buffer); } catch (_) {}

                const bannerUrl = `/assets/banners/${filename}`;
                const settings = getSystemSettings();
                const newBanner = {
                    id: bannerId,
                    imageUrl: bannerUrl,
                    order: (settings.appearance.banners?.length || 0) + 1,
                    active: payload.active !== undefined ? Boolean(payload.active) : true,
                    createdAt: new Date().toISOString()
                };

                settings.appearance.banners.push(newBanner);
                const saved = saveSystemSettings(settings);

                res.writeHead(201, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    banner: newBanner,
                    banners: saved.appearance.banners
                }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Update Existing Carousel Banner (Replace Image / Status / Order)
    if ((urlPath === '/api/banners/update' || (urlPath.startsWith('/api/banners/') && req.method === 'PUT')) && (req.method === 'POST' || req.method === 'PUT')) {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const payload = JSON.parse(body || '{}');
                let id = payload.id;
                if (!id && urlPath.startsWith('/api/banners/')) {
                    id = urlPath.replace('/api/banners/', '').split('/')[0];
                }
                if (!id) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Banner ID is required.' }));
                    return;
                }

                const settings = getSystemSettings();
                const banner = settings.appearance.banners.find(b => b.id === id);
                if (!banner) {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Banner not found.' }));
                    return;
                }

                // Replace image if provided
                if (payload.image) {
                    const matches = payload.image.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
                    let ext = 'jpg';
                    let buffer;
                    if (matches) {
                        ext = matches[1].toLowerCase() === 'jpeg' ? 'jpg' : matches[1].toLowerCase();
                        buffer = Buffer.from(matches[2], 'base64');
                    } else {
                        buffer = Buffer.from(payload.image, 'base64');
                    }

                    const bannerDir = path.join(ROOT, 'assets', 'banners');
                    if (!fs.existsSync(bannerDir)) fs.mkdirSync(bannerDir, { recursive: true });
                    const studentBannerDir = path.join(ROOT, 'student_web', 'assets', 'banners');
                    if (!fs.existsSync(studentBannerDir)) fs.mkdirSync(studentBannerDir, { recursive: true });
                    const superAdminBannerDir = path.join(ROOT, 'superadmin_web', 'assets', 'banners');
                    if (!fs.existsSync(superAdminBannerDir)) fs.mkdirSync(superAdminBannerDir, { recursive: true });

                    const filename = `${id}_${Date.now()}.${ext}`;
                    fs.writeFileSync(path.join(bannerDir, filename), buffer);
                    try { fs.writeFileSync(path.join(studentBannerDir, filename), buffer); } catch (_) {}
                    try { fs.writeFileSync(path.join(superAdminBannerDir, filename), buffer); } catch (_) {}
                    banner.imageUrl = `/assets/banners/${filename}`;
                }

                if (payload.active !== undefined) {
                    banner.active = Boolean(payload.active);
                }
                if (payload.order !== undefined) {
                    banner.order = Number(payload.order);
                }
                banner.updatedAt = new Date().toISOString();

                const saved = saveSystemSettings(settings);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    banner,
                    banners: saved.appearance.banners
                }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Delete Carousel Banner ─────────────────────────────────────────
    if ((urlPath === '/api/banners/delete' || (urlPath.startsWith('/api/banners/') && req.method === 'DELETE')) && (req.method === 'POST' || req.method === 'DELETE')) {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const payload = JSON.parse(body || '{}');
                let id = payload.id;
                if (!id && urlPath.startsWith('/api/banners/')) {
                    id = urlPath.replace('/api/banners/', '').split('/')[0];
                }
                if (!id) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Banner ID is required.' }));
                    return;
                }

                const settings = getSystemSettings();
                const idx = settings.appearance.banners.findIndex(b => b.id === id);
                if (idx === -1) {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Banner not found.' }));
                    return;
                }

                settings.appearance.banners.splice(idx, 1);
                // Re-sequence remaining banners
                settings.appearance.banners.forEach((b, i) => b.order = i + 1);

                const saved = saveSystemSettings(settings);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    banners: saved.appearance.banners
                }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Reorder Carousel Banners ──────────────────────────────────────
    if (urlPath === '/api/banners/reorder' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const { order } = JSON.parse(body || '{}');
                if (!Array.isArray(order)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Order must be an array of banner IDs.' }));
                    return;
                }
                const settings = getSystemSettings();
                const map = new Map();
                (settings.appearance.banners || []).forEach(b => map.set(b.id, b));
                const reordered = [];
                order.forEach((id, idx) => {
                    if (map.has(id)) {
                        const b = map.get(id);
                        b.order = idx + 1;
                        reordered.push(b);
                        map.delete(id);
                    }
                });
                map.forEach(b => {
                    b.order = reordered.length + 1;
                    reordered.push(b);
                });
                settings.appearance.banners = reordered;
                const saved = saveSystemSettings(settings);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, banners: saved.appearance.banners }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Reset Banners to System Defaults ──────────────────────────────
    if (urlPath === '/api/banners/reset' && req.method === 'POST') {
        const settings = getSystemSettings();
        settings.appearance.banners = [
            { id: 'banner_1', imageUrl: 'assets/Slide_image1.jpg', order: 1, active: true, createdAt: new Date().toISOString() },
            { id: 'banner_2', imageUrl: 'assets/Slide_image2.jpg', order: 2, active: true, createdAt: new Date().toISOString() },
            { id: 'banner_3', imageUrl: 'assets/slide_image3.jpg', order: 3, active: true, createdAt: new Date().toISOString() }
        ];
        const saved = saveSystemSettings(settings);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, banners: saved.appearance.banners }));
        return;
    }


    // ── API: Send Grantee Notification via Gmail SMTP (SMS exclusive to manual Send) ────
    if (urlPath === '/api/send-grantee-notification' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body || '{}');
                const {
                    mode = 'single',
                    student_id,
                    uid,
                    student_no,
                    limit = 100,
                    force = false,
                    channel = 'email' // Default is 'email' only. SMS is dispatched ONLY when Super Admin manually sends SMS.
                } = payload;

                const headers = {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                };

                if (mode === 'batch') {
                    // Fetch pending grantees
                    let url = `${SUPABASE_REST_URL}/student_grantees?select=*&limit=${limit}`;
                    if (!force) {
                        if (channel === 'sms') {
                            url += '&sms_sent_at=is.null';
                        } else {
                            url += '&email_sent_at=is.null';
                        }
                    }
                    const fetchRes = await fetch(url, { headers });
                    const candidates = await fetchRes.json();

                    if (!Array.isArray(candidates) || candidates.length === 0) {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: true,
                            message: 'All eligible grantees have already received notifications.',
                            total: 0, sent: 0, skipped: 0, failed: 0,
                            emailSent: 0, smsSent: 0
                        }));
                        return;
                    }

                    let sent = 0, skipped = 0, failed = 0;
                    let emailSent = 0, smsSent = 0;
                    const details = [];

                    for (const grantee of candidates) {
                        let emailRes = null;
                        let smsRes = null;

                        // Default: approval notifications are sent through email only
                        if (channel === 'email' || channel === 'both') {
                            emailRes = await sendSingleGranteeEmail(grantee, { force });
                            if (emailRes.success && !emailRes.skipped) emailSent++;
                        }

                        // SMS is dispatched exclusively when manually requested
                        if (channel === 'sms') {
                            smsRes = await sendSingleGranteeSms(grantee, { force });
                            if (smsRes.success && !smsRes.skipped) smsSent++;
                        }

                        const overallSuccess = (emailRes ? emailRes.success : true) && (smsRes ? smsRes.success : true);
                        const isSkipped = (emailRes ? emailRes.skipped : false) && (smsRes ? smsRes.skipped : false);

                        if (overallSuccess && !isSkipped) sent++;
                        else if (isSkipped) skipped++;
                        else failed++;

                        details.push({
                            student_id: grantee.uid || grantee.id || grantee.student_no,
                            email: emailRes,
                            sms: smsRes
                        });

                        // Delay 200ms between sends to avoid spam filtering / rate limits
                        await new Promise(resolve => setTimeout(resolve, 200));
                    }

                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: true,
                        message: `Processed ${candidates.length} grantees. Total: ${sent}, Emails sent: ${emailSent}, SMS sent: ${smsSent}, Skipped: ${skipped}, Failed: ${failed}`,
                        total: candidates.length,
                        sent, emailSent, smsSent, skipped, failed,
                        details
                    }));
                    return;
                }

                // Single student notification
                const targetId = student_id || uid || student_no;
                let granteeRecord = null;

                if (targetId) {
                    const filter = buildStudentQueryFilter(targetId);
                    if (filter) {
                        const fetchRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?${filter}&limit=1`, { headers });
                        if (fetchRes.ok) {
                            const list = await fetchRes.json();
                            if (Array.isArray(list) && list.length > 0) {
                                granteeRecord = list[0];
                            }
                        }
                    }
                }

                // If not found by ID, try finding by email
                if (!granteeRecord && payload.email) {
                    const fetchEmail = await fetch(`${SUPABASE_REST_URL}/student_grantees?or=(email.eq.${encodeURIComponent(payload.email)},email_address.eq.${encodeURIComponent(payload.email)})&limit=1`, { headers });
                    const listEmail = await fetchEmail.json();
                    if (Array.isArray(listEmail) && listEmail.length > 0) {
                        granteeRecord = listEmail[0];
                    }
                }

                // If still not in database but details were passed, construct record
                if (!granteeRecord && (payload.email || payload.phone || payload.mobile_number)) {
                    granteeRecord = {
                        id: targetId,
                        uid: targetId,
                        student_no: payload.student_no || payload.studentNo || 'N/A',
                        full_name: payload.full_name || payload.fullName || 'Student Grantee',
                        email_address: payload.email,
                        mobile_number: payload.phone || payload.mobile_number || payload.contactNumber,
                        contactNumber: payload.phone || payload.mobile_number || payload.contactNumber,
                        course: payload.course || payload.program_name || 'General Course',
                        scholarship_name: payload.scholarship_name || payload.scholarshipName || 'CHED TES',
                        sa_number: payload.sa_number || payload.saNumber || 'N/A'
                    };
                }

                if (!granteeRecord) {
                    console.warn(`[API send-grantee-notification] Grantee record not found for: ${targetId || payload.email}`);
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: `Student grantee record not found for: ${targetId || payload.email || 'unknown ID'}` }));
                    return;
                }

                const shouldForce = force !== false;
                let emailResult = null;
                let smsResult = null;

                // Default: approval notifications are sent through email only
                if (channel === 'email' || channel === 'both') {
                    console.log(`[API send-grantee-notification] Triggering email send to: ${granteeRecord.email_address || granteeRecord.email} (force=${shouldForce})`);
                    emailResult = await sendSingleGranteeEmail(granteeRecord, { force: shouldForce });
                }

                // SMS is dispatched exclusively when manually requested
                if (channel === 'sms') {
                    console.log(`[API send-grantee-notification] Triggering SMS send to: ${granteeRecord.mobile_number || granteeRecord.contactNumber} (force=${shouldForce})`);
                    smsResult = await sendSingleGranteeSms(granteeRecord, { force: shouldForce });
                }

                const overallSuccess = (emailResult ? emailResult.success : true) && (smsResult ? smsResult.success : true);

                res.writeHead(overallSuccess ? 200 : 400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: overallSuccess,
                    student_id: targetId,
                    email: emailResult,
                    sms: smsResult,
                    message: `Notification dispatched: ${emailResult?.success ? 'Email sent. ' : ''}${smsResult?.success ? 'SMS sent.' : ''}`.trim()
                }));
                return;
            } catch (err) {
                console.error('[API send-grantee-notification error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Check Semaphore SMS Account Status & Balance ─────────────────
    if (urlPath === '/api/sms/account' && req.method === 'GET') {
        try {
            const info = await getSemaphoreAccountInfo();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(info));
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ configured: false, error: err.message }));
        }
        return;
    }

    // ── API: Send Single Student Event / Custom SMS ──────────────────────
    if (urlPath === '/api/sms/send' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body || '{}');
                const studentId = payload.student_id || payload.studentId || payload.uid || payload.student_no || payload.studentNo;
                const phone = payload.phone || payload.mobile_number || payload.contactNumber || payload.number;
                const eventType = payload.event_type || payload.eventType || 'custom';
                const title = payload.title || payload.notificationTitle || '';
                const message = payload.message || payload.customMessage || payload.custom_message || '';
                const feedback = payload.feedback || '';
                const force = Boolean(payload.force);

                const result = await sendStudentSmsNotification({
                    studentId: studentId,
                    uid: payload.uid || studentId,
                    studentNo: payload.student_no || payload.studentNo || studentId,
                    phone,
                    eventType,
                    title,
                    customMessage: message,
                    feedback,
                    force
                });

                res.writeHead(result.success ? 200 : 400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
            } catch (err) {
                console.error('[API sms/send error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Batch SMS Dispatch to Student List ──────────────────────────
    if (urlPath === '/api/sms/batch' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body || '{}');
                const { student_ids, event_type = 'grantee_confirmed', message, force = false, limit = 50 } = payload;
                const headers = {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                };

                let studentsToNotify = [];
                if (Array.isArray(student_ids) && student_ids.length > 0) {
                    const idsFilter = student_ids.map(id => `student_no.eq.${encodeURIComponent(id)},uid.eq.${encodeURIComponent(id)}`).join(',');
                    const fetchRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?or=(${idsFilter})`, { headers });
                    if (fetchRes.ok) studentsToNotify = await fetchRes.json();
                } else {
                    let url = `${SUPABASE_REST_URL}/student_grantees?select=*&limit=${limit}`;
                    if (!force) url += '&sms_sent_at=is.null';
                    const fetchRes = await fetch(url, { headers });
                    if (fetchRes.ok) studentsToNotify = await fetchRes.json();
                }

                if (!Array.isArray(studentsToNotify) || studentsToNotify.length === 0) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: true,
                        total: 0, sent: 0, skipped: 0, failed: 0,
                        message: 'No eligible students found for SMS dispatch.'
                    }));
                    return;
                }

                let sent = 0, skipped = 0, failed = 0;
                const results = [];

                for (const student of studentsToNotify) {
                    const r = await sendStudentSmsNotification({
                        studentId: student.student_no,
                        uid: student.uid,
                        phone: student.mobile_number || student.contactNumber,
                        eventType: event_type,
                        customMessage: message,
                        force
                    });
                    results.push(r);
                    if (r.success && !r.skipped) sent++;
                    else if (r.skipped) skipped++;
                    else failed++;

                    await new Promise(res => setTimeout(res, 200));
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    total: studentsToNotify.length,
                    sent, skipped, failed,
                    details: results
                }));
            } catch (err) {
                console.error('[API sms/batch error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Broadcast SMS to All Registered Students ─────────────────────
    if (urlPath === '/api/sms/broadcast' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body || '{}');
                const { title, message } = payload;
                if (!message) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Message content is required.' }));
                    return;
                }

                const headers = {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                };

                const stuRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?select=student_no,uid,mobile_number,contactNumber`, { headers });
                if (!stuRes.ok) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Could not fetch student records.' }));
                    return;
                }

                const students = await stuRes.json();
                const phoneMap = new Map();
                for (const s of (students || [])) {
                    const p = normalizePhilippineMobile(s.mobile_number || s.contactNumber);
                    if (p && !phoneMap.has(p)) phoneMap.set(p, s);
                }

                const uniquePhones = Array.from(phoneMap.keys());
                if (uniquePhones.length === 0) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true, count: 0, message: 'No registered student mobile numbers found.' }));
                    return;
                }

                const cleanT = (title || 'ScholarDoc Alert').trim().slice(0, 35);
                const smsText = `[ScholarDoc] ${cleanT}: ${message.trim().slice(0, 110)}`;

                let sentCount = 0;
                let failCount = 0;

                for (let i = 0; i < uniquePhones.length; i += 50) {
                    const chunk = uniquePhones.slice(i, i + 50);
                    const smsRes = await sendSemaphoreSms({
                        numbers: chunk,
                        message: smsText
                    });

                    if (smsRes.success) {
                        sentCount += chunk.length;
                        for (const ph of chunk) {
                            const st = phoneMap.get(ph);
                            await recordSmsLog({
                                studentId: st?.student_no,
                                granteeUid: st?.uid,
                                recipientPhone: ph,
                                message: smsText,
                                eventType: 'broadcast',
                                status: 'sent',
                                messageId: smsRes.message_id
                            });
                        }
                    } else {
                        failCount += chunk.length;
                        for (const ph of chunk) {
                            const st = phoneMap.get(ph);
                            await recordSmsLog({
                                studentId: st?.student_no,
                                granteeUid: st?.uid,
                                recipientPhone: ph,
                                message: smsText,
                                eventType: 'broadcast',
                                status: 'failed',
                                errorMessage: smsRes.error
                            });
                        }
                    }
                    if (i + 50 < uniquePhones.length) await new Promise(r => setTimeout(r, 200));
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    totalNumbers: uniquePhones.length,
                    sentCount,
                    failCount,
                    message: `SMS broadcast completed. Delivered: ${sentCount}, Failed: ${failCount}`
                }));
            } catch (err) {
                console.error('[API sms/broadcast error]', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
        return;
    }

    // ── API: Retrieve Recent SMS Logs ────────────────────────────────────
    if (urlPath === '/api/sms/logs' && req.method === 'GET') {
        try {
            const headers = {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            };
            const logsRes = await fetch(`${SUPABASE_REST_URL}/sms_logs?select=*&order=sent_at.desc&limit=50`, { headers });
            if (logsRes.ok) {
                const logs = await logsRes.json();
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, logs: logs || [] }));
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, logs: [] }));
            }
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
    }

    // ── API: SMS Watcher Poll Trigger (for Vercel Cron or webhook) ────────
    if ((urlPath === '/api/sms/poll-watcher' || urlPath === '/api/cron/sms-watcher') && (req.method === 'GET' || req.method === 'POST')) {
        try {
            const result = await pollNotificationsAndSendSms();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, message: 'SMS watcher poll executed', result }));
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
    }

    // ── API: Grantee Messaging Watcher Poll Trigger (Email & SMS) ─────────
    if ((urlPath === '/api/grantees/poll-watcher' || urlPath === '/api/cron/grantee-watcher') && (req.method === 'GET' || req.method === 'POST')) {
        try {
            const result = await pollNewGranteesAndMessage();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, message: 'Grantee messaging watcher poll executed', result }));
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
    }

    // ── Direct APK Download Redirect ─────────────────────────────────────
    if (urlPath === '/download/apk' || urlPath === '/download/ScholarDoc.apk' || urlPath === '/api/download-apk') {
        res.writeHead(302, {
            'Location': 'https://github.com/adonggg123/ScholarDoc_New/releases/download/v1.0.0/ScholarDoc.apk',
            'Content-Disposition': 'attachment; filename="ScholarDoc.apk"',
            'Content-Type': 'application/vnd.android.package-archive'
        });
        res.end();
        return;
    }

    const resolvedFile = findFilePath(urlPath);

    if (!resolvedFile) {
        console.error(`404 Not Found: ${urlPath}`);
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
    }

    // Security check: ensure path is inside ROOT
    const normalizedTarget = path.normalize(resolvedFile);
    if (!normalizedTarget.startsWith(path.normalize(ROOT))) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('403 Forbidden');
        return;
    }

    const ext = path.extname(normalizedTarget).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(normalizedTarget, (err, data) => {
        if (err) {
            console.error(`500 Error reading file: ${normalizedTarget}`);
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('500 Internal Server Error');
            return;
        }

        res.writeHead(200, {
            'Content-Type': contentType,
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-cache',
        });
        res.end(data);
    });
});

// ── Automatic Notification-to-SMS Watcher Daemon ─────────────────────────
// Automatically mirrors all in-app notifications created in Supabase to SMS via Semaphore
// with identical content, ensuring any notification triggered anywhere in ScholarDoc
// immediately sends an SMS to the student's mobile number.

const processedNotificationIds = new Set();
const NOTIF_PROCESSED_FILE = path.join(__dirname, 'scratch', 'processed_sms_notification_ids.json');

function loadProcessedNotificationIds() {
    try {
        if (fs.existsSync(NOTIF_PROCESSED_FILE)) {
            const data = JSON.parse(fs.readFileSync(NOTIF_PROCESSED_FILE, 'utf8'));
            if (Array.isArray(data)) {
                data.forEach(id => processedNotificationIds.add(String(id)));
            }
        }
    } catch (_) { }
}

function saveProcessedNotificationIds() {
    try {
        const dir = path.dirname(NOTIF_PROCESSED_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        // Keep latest 2000 IDs to prevent file unbounded growth
        const arr = Array.from(processedNotificationIds).slice(-2000);
        fs.writeFileSync(NOTIF_PROCESSED_FILE, JSON.stringify(arr), 'utf8');
    } catch (_) { }
}

function isAdminOrSuperAdminTarget(targetId) {
    if (!targetId) return false;
    const clean = String(targetId).trim().toLowerCase();
    return clean === 'admin' ||
           clean === 'superadmin' ||
           clean === 'registrar' ||
           clean.startsWith('admin_') ||
           clean.startsWith('superadmin_');
}

function isAdminActivityNotification(notif) {
    if (!notif) return false;
    const target = (notif.studentId || notif.student_id || '').trim().toLowerCase();
    if (isAdminOrSuperAdminTarget(target)) return true;

    const type = (notif.type || '').toLowerCase();
    if (type === 'admin_activity' || type === 'system_activity') return true;

    const title = (notif.title || '').trim().toLowerCase();
    if (
        title.startsWith('new submission:') ||
        title.startsWith('record update:') ||
        title.startsWith('status change:') ||
        title.startsWith('[submission]') ||
        title.startsWith('[update]') ||
        title.startsWith('[status]') ||
        title.startsWith('[registrar]') ||
        title.startsWith('[super admin]')
    ) {
        return true;
    }

    return false;
}

function isGranteeApprovalNotification(notif) {
    if (!notif) return false;
    const title = (notif.title || '').trim().toLowerCase();
    const msg = (notif.message || '').trim().toLowerCase();
    const type = (notif.type || '').trim().toLowerCase();
    return title.includes('approved') ||
           title.includes('grantee') ||
           title.includes('scholarship') ||
           title.includes('acceptance') ||
           msg.includes('approved') ||
           msg.includes('grantee') ||
           msg.includes('congratulations') ||
           msg.includes('acceptance') ||
           type === 'grantee_confirmed' ||
           type.includes('approved');
}

let isWatcherPolling = false;

async function lookupStudentForNotification(studentId, notif = null) {
    const headers = {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
    };

    // Administrative & Admin activity notifications appear ONLY in the Admin interface
    // and must NEVER trigger SMS notifications to students' mobile numbers or administrative numbers.
    if (isAdminOrSuperAdminTarget(studentId) || isAdminActivityNotification(notif)) {
        return null;
    }

    if (!studentId) return null;
    const cleanId = String(studentId).trim();

    // 1. Check student_grantees
    try {
        let filter;
        if (isUuidString(cleanId)) {
            filter = `or=(id.eq.${encodeURIComponent(cleanId)},uid.eq.${encodeURIComponent(cleanId)})`;
        } else if (cleanId.includes('@')) {
            filter = `or=(email.eq.${encodeURIComponent(cleanId)},email_address.eq.${encodeURIComponent(cleanId)})`;
        } else {
            filter = `or=(student_no.eq.${encodeURIComponent(cleanId)},studentId.eq.${encodeURIComponent(cleanId)})`;
        }

        const res = await fetch(`${SUPABASE_REST_URL}/student_grantees?${filter}&limit=1`, { headers });
        if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows) && rows.length > 0) {
                const s = rows[0];
                const rawPhone = s.mobile_number || s.contactNumber || s.phone_number || s.documents?.contactNumber || s.familyDetails?.contactNumber;
                return {
                    student_no: s.student_no || s.studentId,
                    uid: s.uid || s.id,
                    full_name: s.full_name || s.fullName,
                    rawPhone
                };
            }
        }
    } catch (_) { }

    // 2. Check user_fcm_tokens for mapped student_id
    if (isUuidString(cleanId)) {
        try {
            const fcmRes = await fetch(`${SUPABASE_REST_URL}/user_fcm_tokens?user_id=eq.${encodeURIComponent(cleanId)}&limit=1`, { headers });
            if (fcmRes.ok) {
                const tokens = await fcmRes.json();
                if (Array.isArray(tokens) && tokens.length > 0 && tokens[0].student_id) {
                    const stNo = tokens[0].student_id;
                    const res = await fetch(`${SUPABASE_REST_URL}/school_students?student_no=eq.${encodeURIComponent(stNo)}&limit=1`, { headers });
                    if (res.ok) {
                        const rows = await res.json();
                        if (rows.length > 0) {
                            return {
                                student_no: rows[0].student_no,
                                uid: cleanId,
                                full_name: rows[0].full_name,
                                rawPhone: rows[0].mobile_number
                            };
                        }
                    }
                }
            }
        } catch (_) { }
    }

    // 3. Extract name from notification message (e.g. "Welcome, JARIOL, JUDE ESIDORE Z.! Your scholarship portal is ready...")
    if (notif && notif.message) {
        const welcomeMatch = notif.message.match(/Welcome,\s+([^!]+)!/i) ||
            notif.message.match(/Dear\s+([\w\s,.'-]+?)(?:!|\s+Your|\.|\$)/i);
        if (welcomeMatch && welcomeMatch[1]) {
            const extractedName = welcomeMatch[1].trim();

            // Search school_students by full_name
            try {
                const sRes = await fetch(`${SUPABASE_REST_URL}/school_students?full_name=ilike.%25${encodeURIComponent(extractedName)}%25&limit=1`, { headers });
                if (sRes.ok) {
                    const rows = await sRes.json();
                    if (Array.isArray(rows) && rows.length > 0) {
                        return {
                            student_no: rows[0].student_no,
                            uid: cleanId,
                            full_name: rows[0].full_name,
                            rawPhone: rows[0].mobile_number
                        };
                    }
                }
            } catch (_) { }

            // Search student_grantees by full_name
            try {
                const gRes = await fetch(`${SUPABASE_REST_URL}/student_grantees?or=(full_name.ilike.%25${encodeURIComponent(extractedName)}%25,fullName.ilike.%25${encodeURIComponent(extractedName)}%25)&limit=1`, { headers });
                if (gRes.ok) {
                    const rows = await gRes.json();
                    if (Array.isArray(rows) && rows.length > 0) {
                        return {
                            student_no: rows[0].student_no || rows[0].studentId,
                            uid: rows[0].uid || cleanId,
                            full_name: rows[0].full_name || rows[0].fullName,
                            rawPhone: rows[0].mobile_number || rows[0].contactNumber
                        };
                    }
                }
            } catch (_) { }
        }
    }

    // 4. Check school_students directly by cleanId (student_no, email, or id)
    try {
        let filter;
        if (isUuidString(cleanId)) {
            filter = `id=eq.${encodeURIComponent(cleanId)}`;
        } else if (cleanId.includes('@')) {
            filter = `email_address=eq.${encodeURIComponent(cleanId)}`;
        } else {
            filter = `student_no=eq.${encodeURIComponent(cleanId)}`;
        }

        const res = await fetch(`${SUPABASE_REST_URL}/school_students?${filter}&limit=1`, { headers });
        if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows) && rows.length > 0) {
                const s = rows[0];
                return {
                    student_no: s.student_no,
                    uid: s.id || cleanId,
                    full_name: s.full_name,
                    rawPhone: s.mobile_number
                };
            }
        }
    } catch (_) { }

    return null;
}

async function checkSmsAlreadySentRecently(recipientPhone, message) {
    if (!recipientPhone || !message) return false;
    try {
        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        };
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const res = await fetch(
            `${SUPABASE_REST_URL}/sms_logs?recipient_phone=eq.${encodeURIComponent(recipientPhone)}&sent_at=gte.${encodeURIComponent(oneHourAgo)}&status=eq.sent&order=sent_at.desc&limit=5`,
            { headers }
        );
        if (res.ok) {
            const logs = await res.json();
            if (Array.isArray(logs)) {
                const normalizedTarget = message.trim().toLowerCase();
                for (const log of logs) {
                    if ((log.message || '').trim().toLowerCase() === normalizedTarget) {
                        return true;
                    }
                }
            }
        }
    } catch (_) { }
    return false;
}

let consecutivePollErrors = 0;

async function pollNotificationsAndSendSms() {
    if (isWatcherPolling) return;
    isWatcherPolling = true;

    try {
        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        };

        // Query the latest 30 notifications in Supabase with an 8-second timeout
        const res = await fetch(`${SUPABASE_REST_URL}/notifications?order=timestamp.desc&limit=30`, {
            headers,
            signal: AbortSignal.timeout(8000)
        });
        if (!res.ok) return;

        if (consecutivePollErrors > 0) {
            console.log('[SMS Watcher] Connection to Supabase restored.');
            consecutivePollErrors = 0;
        }

        const notifs = await res.json();
        if (!Array.isArray(notifs) || notifs.length === 0) return;

        for (const notif of notifs) {
            const notifId = String(notif.id || '');
            if (!notifId || processedNotificationIds.has(notifId)) continue;

            const targetStudentId = notif.studentId || notif.student_id;

            // Skip individual notification rows created as part of an announcement broadcast
            // (announcements already handle broadcast SMS and Push directly)
            if (notif.announcementId) {
                processedNotificationIds.add(notifId);
                continue;
            }

            // Exclude administrative notifications:
            // Admin activity notifications appear ONLY in the Admin interface and must NOT trigger
            // SMS notifications to students' mobile numbers or mobile FCM push.
            if (isAdminActivityNotification(notif) || isAdminOrSuperAdminTarget(targetStudentId)) {
                processedNotificationIds.add(notifId);
                saveProcessedNotificationIds();
                continue;
            }

            // 1. Deliver FCM Push Notification directly to student mobile devices
            try {
                await sendStudentPushNotification({
                    targetStudentId,
                    title: notif.title,
                    message: notif.message,
                    type: notif.type,
                    notifId: notifId
                });
            } catch (pushErr) {
                console.warn(`[Push Dispatcher] Error sending push for ${notifId}:`, pushErr.message);
            }

            // Do NOT automatically send SMS for newly approved grantees.
            // SMS notifications should only be sent when the Super Admin manually clicks the Send button.
            if (isGranteeApprovalNotification(notif)) {
                processedNotificationIds.add(notifId);
                saveProcessedNotificationIds();
                continue;
            }

            // 2. Look up student details & registered phone number for student mobile workflow SMS
            const studentInfo = await lookupStudentForNotification(targetStudentId, notif);
            if (!studentInfo || !studentInfo.rawPhone) {
                processedNotificationIds.add(notifId);
                saveProcessedNotificationIds();
                continue;
            }

            const normalizedPhone = normalizePhilippineMobile(studentInfo.rawPhone);
            if (!normalizedPhone) {
                console.warn(`[SMS Watcher] Notification ${notifId}: Invalid mobile number "${studentInfo.rawPhone}" for target ${targetStudentId}.`);
                processedNotificationIds.add(notifId);
                continue;
            }

            // Build SMS text identical in content to the notification
            let smsMessage = (notif.message || '').trim();
            const title = (notif.title || '').trim();
            if (title && !smsMessage.toLowerCase().includes(title.toLowerCase())) {
                smsMessage = `${title}: ${smsMessage}`;
            }
            if (!smsMessage.startsWith('[ScholarDoc]')) {
                smsMessage = `[ScholarDoc] ${smsMessage}`;
            }

            // Deduplication: verify if identical SMS was already dispatched recently
            const alreadySent = await checkSmsAlreadySentRecently(normalizedPhone, smsMessage);
            if (alreadySent) {
                console.log(`[SMS Watcher] Duplicate prevented for notification ${notifId} to ${normalizedPhone} (already logged in sms_logs).`);
                processedNotificationIds.add(notifId);
                continue;
            }

            console.log(`[SMS Watcher] Sending SMS for notification "${title}" -> ${studentInfo.full_name || targetStudentId} (${normalizedPhone})...`);

            const smsRes = await sendSemaphoreSms({
                numbers: normalizedPhone,
                message: smsMessage
            });

            // Record to sms_logs in Supabase
            await recordSmsLog({
                studentId: studentInfo.student_no || targetStudentId,
                granteeUid: studentInfo.uid,
                recipientPhone: normalizedPhone,
                message: smsMessage,
                eventType: notif.type || 'notification',
                status: smsRes.success ? 'sent' : 'failed',
                messageId: smsRes.message_id,
                network: smsRes.network,
                errorMessage: smsRes.error
            });

            if (smsRes.success) {
                console.log(`[SMS Watcher] Successfully sent SMS for notification ${notifId} to ${normalizedPhone}`);
            } else {
                console.error(`[SMS Watcher] Failed sending SMS for notification ${notifId}:`, smsRes.error);
            }

            processedNotificationIds.add(notifId);
            saveProcessedNotificationIds();

            // Delay 200ms between sends to avoid rate limiting
            await new Promise(r => setTimeout(r, 200));
        }

        saveProcessedNotificationIds();

    } catch (pollErr) {
        consecutivePollErrors++;
        // Only log once on first failure or occasionally on prolonged outage to avoid terminal spam
        if (consecutivePollErrors === 1) {
            console.warn(`[SMS Watcher] Temporary network issue reaching Supabase (${pollErr.message}). Waiting for connection...`);
        } else if (consecutivePollErrors % 20 === 0) {
            console.warn(`[SMS Watcher] Still waiting for network connection (${consecutivePollErrors} failed attempts)...`);
        }
    } finally {
        isWatcherPolling = false;
    }
}

async function startNotificationSmsWatcher() {
    loadProcessedNotificationIds();

    // Cache existing notifications on startup ONLY IF an SMS was already recorded for them
    try {
        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        };
        const res = await fetch(`${SUPABASE_REST_URL}/notifications?order=timestamp.desc&limit=100`, {
            headers,
            signal: AbortSignal.timeout(8000)
        });
        if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows)) {
                // Fetch recent successful SMS logs to know which notifications have already been delivered
                const smsLogsRes = await fetch(`${SUPABASE_REST_URL}/sms_logs?status=eq.sent&limit=200`, { headers });
                let existingSentSmsMessages = [];
                if (smsLogsRes.ok) {
                    const logs = await smsLogsRes.json();
                    if (Array.isArray(logs)) {
                        existingSentSmsMessages = logs.map(l => (l.message || '').trim().toLowerCase());
                    }
                }

                const fiveMinsAgo = Date.now() - 5 * 60 * 1000;
                for (const row of rows) {
                    const notifId = String(row.id);
                    const targetStudentId = row.studentId || row.student_id;
                    if (isAdminActivityNotification(row) || isAdminOrSuperAdminTarget(targetStudentId) || isGranteeApprovalNotification(row)) {
                        processedNotificationIds.add(notifId);
                        continue;
                    }
                    let rowMsg = (row.message || '').trim().toLowerCase();
                    const title = (row.title || '').trim().toLowerCase();
                    const isWelcome = title.includes('welcome') || rowMsg.includes('welcome');

                    const wasSent = existingSentSmsMessages.some(m => m.includes(rowMsg) || (title && m.includes(title)));
                    if (wasSent) {
                        processedNotificationIds.add(notifId);
                    } else if (isWelcome) {
                        // Ensure welcome notifications that have not been delivered via SMS are queued for delivery
                        processedNotificationIds.delete(notifId);
                    } else {
                        const rowTime = row.timestamp ? new Date(row.timestamp).getTime() : 0;
                        if (rowTime < fiveMinsAgo) {
                            processedNotificationIds.add(notifId);
                        }
                    }
                }
                saveProcessedNotificationIds();
            }
        }
    } catch (_) { }

    console.log(`[SMS Watcher] Notification-to-SMS watcher daemon started. Cached ${processedNotificationIds.size} processed IDs.`);

    // Run adaptive loop: 5s when healthy, 15s backoff during network outages
    function schedulePoll() {
        pollNotificationsAndSendSms().finally(() => {
            const delay = consecutivePollErrors > 0 ? 15000 : 5000;
            setTimeout(schedulePoll, delay);
        });
    }

    schedulePoll();
}

// ── Grantee Messaging Watcher Daemon (Email only; SMS is manual only) ───
// Automatically sends an official scholarship acceptance email (via Gmail SMTP)
// to any student record in student_grantees whose email has not been dispatched yet.
// NOTE: Automatic SMS sending for newly approved grantees is REMOVED.
// SMS notifications are sent ONLY when the Super Admin manually clicks the Send SMS button.

const inFlightGranteeIds = new Set();
let isGranteeWatcherPolling = false;
let consecutiveGranteePollErrors = 0;

async function pollNewGranteesAndMessage() {
    if (isGranteeWatcherPolling) return;
    isGranteeWatcherPolling = true;

    try {
        const headers = {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'Content-Type': 'application/json'
        };

        // Query grantees who are missing email_sent_at
        const res = await fetch(`${SUPABASE_REST_URL}/student_grantees?email_sent_at=is.null&order=created_at.desc&limit=25`, {
            headers,
            signal: AbortSignal.timeout(10000)
        });

        if (!res.ok) return;

        if (consecutiveGranteePollErrors > 0) {
            console.log('[Grantee Messaging Watcher] Connection to Supabase restored.');
            consecutiveGranteePollErrors = 0;
        }

        const grantees = await res.json();
        if (!Array.isArray(grantees) || grantees.length === 0) return;

        for (const grantee of grantees) {
            const rowKey = String(grantee.id || grantee.uid || grantee.student_no || '');
            if (!rowKey || inFlightGranteeIds.has(rowKey)) continue;

            const fullName = grantee.full_name || grantee.fullName || 'Student Grantee';
            const targetEmail = (grantee.email_address || grantee.email || '').trim();

            inFlightGranteeIds.add(rowKey);

            try {
                // 1. Dispatch Email if not yet sent
                if (!grantee.email_sent_at) {
                    if (targetEmail && targetEmail.includes('@')) {
                        console.log(`[Grantee Messaging Watcher] Dispatching automated email to ${targetEmail} for ${fullName}...`);
                        const emailRes = await sendSingleGranteeEmail(grantee, { force: false });
                        if (emailRes.success) {
                            console.log(`[Grantee Messaging Watcher] Email delivered to ${targetEmail} for ${fullName}.`);
                            grantee.email_sent_at = new Date().toISOString();
                        } else {
                            console.error(`[Grantee Messaging Watcher] Email delivery failed for ${targetEmail}:`, emailRes.error);
                        }
                    } else {
                        // Mark email_status as skipped_no_email to avoid infinite querying
                        console.warn(`[Grantee Messaging Watcher] Grantee ${fullName} has no valid email. Marking email_status.`);
                        const patchKey = (grantee.id && isUuidString(grantee.id)) ? `id=eq.${encodeURIComponent(grantee.id)}` : `uid=eq.${encodeURIComponent(grantee.uid)}`;
                        await fetch(`${SUPABASE_REST_URL}/student_grantees?${patchKey}`, {
                            method: 'PATCH',
                            headers,
                            body: JSON.stringify({ email_status: 'skipped_no_email', email_sent_at: new Date().toISOString() })
                        });
                        grantee.email_sent_at = new Date().toISOString();
                    }
                    await new Promise(r => setTimeout(r, 400));
                }

                // NOTE: Automatic SMS sending for newly approved grantees is removed.
                // SMS notifications must only be sent when the Super Admin manually clicks the Send button.

                // 2. Create In-App Notification if target has a uid/student_no
                const notifTarget = grantee.uid || grantee.student_no;
                if (notifTarget) {
                    try {
                        await fetch(`${SUPABASE_REST_URL}/notifications`, {
                            method: 'POST',
                            headers,
                            body: JSON.stringify({
                                studentId: notifTarget,
                                title: 'Scholarship Application Approved',
                                message: `Congratulations ${fullName}! Your scholarship application for ${grantee.scholarship_name || 'CHED TES'} has been officially approved.`,
                                type: 'success',
                                isRead: false,
                                timestamp: new Date().toISOString()
                            })
                        });
                    } catch (_) { }
                }

            } finally {
                inFlightGranteeIds.delete(rowKey);
            }

            // Pacing delay between processing individual students
            await new Promise(r => setTimeout(r, 300));
        }

    } catch (pollErr) {
        consecutiveGranteePollErrors++;
        if (consecutiveGranteePollErrors === 1) {
            console.warn(`[Grantee Messaging Watcher] Temporary network issue reaching Supabase (${pollErr.message}). Waiting for connection...`);
        } else if (consecutiveGranteePollErrors % 20 === 0) {
            console.warn(`[Grantee Messaging Watcher] Still waiting for network connection (${consecutiveGranteePollErrors} failed attempts)...`);
        }
    } finally {
        isGranteeWatcherPolling = false;
    }
}

async function startGranteeMessagingWatcher() {
    // Automatic grantee email/SMS sending is disabled.
    // Grantees receive email notifications only when the Super Admin clicks the Send Email button.
    console.log('[Grantee Messaging Watcher] Automatic email sending is disabled. Grantees receive emails only when Super Admin clicks Send Email.');
}

// Backward compatibility aliases
const pollNewGranteesAndSendEmail = pollNewGranteesAndMessage;
const startGranteeEmailWatcher = startGranteeMessagingWatcher;

// Global error safety handlers to keep the server resilient against transient network drops
process.on('unhandledRejection', (reason) => {
    const msg = (reason && reason.message) ? reason.message : String(reason);
    console.warn('[ScholarDoc Server] Unhandled Promise Rejection (safely caught):', msg);
});

process.on('uncaughtException', (err) => {
    const msg = (err && err.message) ? err.message : String(err);
    console.error('[ScholarDoc Server] Uncaught Exception (safely caught):', msg);
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`\n❌ [ScholarDoc] Port ${PORT} is already in use!`);
        console.error(`   ScholarDoc is already running in another terminal window or background process.`);
        console.error(`   If you want to restart it:`);
        console.error(`     1. Press Ctrl+C in the terminal where it is running, OR`);
        console.error(`     2. Stop the process holding port ${PORT}.\n`);
        process.exit(1);
    } else {
        console.error('Server error:', err);
        process.exit(1);
    }
});

if (require.main === module) {
    server.listen(PORT, () => {
        console.log('\n=======================================================');
        console.log(' 🎓 ScholarDoc Unified Web Platform');
        console.log(` Running at:          http://localhost:${PORT}`);
        console.log(` Landing Page:        http://localhost:${PORT}/`);
        console.log(` Unified Login:       http://localhost:${PORT}/login.html`);
        console.log(` Student Portal:      http://localhost:${PORT}/student_web/dashboard.html`);
        console.log(` Admin Portal:        http://localhost:${PORT}/admin_web/admin.html`);
        console.log(` Super Admin Portal:  http://localhost:${PORT}/superadmin_web/superadmin.html`);
        console.log('=======================================================\n');

        // Automatically establish and refresh adb reverse for connected Android physical devices
        function maintainAdbReverse() {
            try {
                const { exec } = require('child_process');
                exec(`adb reverse tcp:${PORT} tcp:${PORT}`, (err) => {
                    if (!err) {
                        console.log(`[Mobile ADB] Port ${PORT} reversed to connected Android devices.`);
                    }
                });
            } catch (_) { }
        }
        maintainAdbReverse();
        setInterval(maintainAdbReverse, 25000);

        // Pre-warm Gmail SMTP TLS connection pool for instant Email OTP delivery
        warmUpOtpTransports();

        // Start background watcher daemons (SMS student notifications only)
        startNotificationSmsWatcher();
        // Automatic grantee email watcher disabled - emails are sent only when Super Admin clicks Send Email button
    });
}

function vercelHandler(req, res) {
    return new Promise((resolve) => {
        res.on('finish', resolve);
        res.on('close', resolve);
        server.emit('request', req, res);
    });
}

Object.assign(vercelHandler, {
    verifyNameMatch,
    parseStickerText,
    verifyBirthdateMatch,
    verifyAtmProof,
    normalizeName,
    normalizeYear,
    normalizeSemester,
    isYearMatching,
    isSemesterMatching,
    validateGranteeEligibility,
    isFirstLoginCompleted,
    markFirstLoginCompleted,
    activeOtpSessions,
    passwordChangeOtpSessions,
    forgotPasswordOtpSessions,
    completedFirstLoginStudents,
    sendOtpEmail,
    sendPasswordChangeOtpEmail,
    sendForgotPasswordOtpEmail,
    validateResetPasswordPolicy,
    signPasswordChangePayload,
    verifySignedPasswordChangePayload,
    maskEmailAddress,
    isValidOtpEmail,
    resolveGranteeOtpContacts,
    sendSingleGranteeEmail,
    sendSingleGranteeSms,
    pollNewGranteesAndMessage,
    pollNewGranteesAndSendEmail,
    startGranteeMessagingWatcher,
    startGranteeEmailWatcher,
    getSystemSettings,
    saveSystemSettings,
    server
});

module.exports = vercelHandler;


