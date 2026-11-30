// ScholarDoc Student Web — Document AI, Quality Analysis, Enhancement & COR Validation
// Mirrors ImageQualityService, ImageEnhancementService, DocumentAIScannerService & CorValidationService

import {
    getCurrentTerm,
    normalizeYear,
    normalizeSemester,
    isYearMatching,
    isSemesterMatching
} from './academic_term.js';

export const COR_MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const COR_MIN_MEANINGFUL_CHARS = 40;
const BLUR_THRESHOLD = 80.0;
const MIN_BRIGHTNESS = 12.0;

const _scanCache = new Map();

function simpleHash(str) {
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
}

// ─── 1. Client-Side Image Quality Analysis (Laplacian Blur + Brightness) ─────

/**
 * Analyzes an HTMLCanvasElement (or HTMLImageElement) for blur and darkness.
 * Mirrors ImageQualityService.analyzeQuality (threshold: variance >= 80, luma >= 12).
 */
export function analyzeImageQuality(source) {
    const sampleW = 240;
    const srcW = source.naturalWidth || source.width || 240;
    const srcH = source.naturalHeight || source.height || 180;
    const sampleH = Math.max(80, Math.round((srcH / Math.max(1, srcW)) * sampleW));

    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, sampleW, sampleH);

    const imgData = ctx.getImageData(0, 0, sampleW, sampleH).data;
    const gray = new Float32Array(sampleW * sampleH);
    let lumaSum = 0;

    for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
        const luma = 0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2];
        gray[p] = luma;
        lumaSum += luma;
    }

    const brightnessScore = lumaSum / Math.max(1, gray.length);

    // 3x3 Laplacian kernel [0, 1, 0, 1, -4, 1, 0, 1, 0]
    let lapSum = 0;
    let lapSqSum = 0;
    let count = 0;

    for (let y = 1; y < sampleH - 1; y++) {
        const row = y * sampleW;
        for (let x = 1; x < sampleW - 1; x++) {
            const idx = row + x;
            const lap =
                gray[idx - sampleW] +
                gray[idx + sampleW] +
                gray[idx - 1] +
                gray[idx + 1] -
                4 * gray[idx];
            lapSum += lap;
            lapSqSum += lap * lap;
            count++;
        }
    }

    const mean = lapSum / Math.max(1, count);
    const variance = (lapSqSum / Math.max(1, count)) - (mean * mean);
    const blurScore = Math.max(0, Number(variance.toFixed(1)));
    const isTooDark = brightnessScore < MIN_BRIGHTNESS;
    const isBlurry = blurScore < BLUR_THRESHOLD;
    const isClear = !isTooDark && !isBlurry;

    let message = 'Image is sharp and well-lit.';
    if (isTooDark) {
        message = 'Image is too dark to read text clearly. Please use brighter lighting and retake.';
    } else if (isBlurry) {
        message = `Image appears blurry (sharpness ${blurScore.toFixed(0)} < ${BLUR_THRESHOLD}). Please hold steady or upload a clearer photo.`;
    }

    return {
        isClear,
        isBlurry,
        isTooDark,
        blurScore,
        brightnessScore: Number(brightnessScore.toFixed(1)),
        message
    };
}

// ─── 2. Document Enhancement Filters (Original / Magic Color / B&W / Grayscale) ─

/**
 * Applies CamScanner-style document enhancement filters in-place on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {'original'|'magic'|'bw'|'grayscale'} mode
 */
export function applyDocumentFilter(canvas, mode = 'original') {
    if (!mode || mode === 'original') return canvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;

    if (mode === 'grayscale') {
        for (let i = 0; i < d.length; i += 4) {
            const g = Math.min(255, Math.max(0, 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]));
            const boosted = ((g - 128) * 1.15) + 128;
            const c = Math.min(255, Math.max(0, boosted));
            d[i] = d[i + 1] = d[i + 2] = c;
        }
    } else if (mode === 'magic') {
        // High contrast + brightness lift + mild saturation boost (white paper cleanup)
        for (let i = 0; i < d.length; i += 4) {
            let r = ((d[i] - 128) * 1.28) + 136;
            let g = ((d[i + 1] - 128) * 1.28) + 136;
            let b = ((d[i + 2] - 128) * 1.28) + 136;
            const avg = (r + g + b) / 3;
            r = avg + (r - avg) * 1.18;
            g = avg + (g - avg) * 1.18;
            b = avg + (b - avg) * 1.18;
            d[i] = Math.min(255, Math.max(0, r));
            d[i + 1] = Math.min(255, Math.max(0, g));
            d[i + 2] = Math.min(255, Math.max(0, b));
        }
    } else if (mode === 'bw') {
        // Adaptive contrast clean B&W for crisp text
        let lumaSum = 0;
        const count = d.length / 4;
        for (let i = 0; i < d.length; i += 4) {
            lumaSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        }
        const threshold = Math.max(95, Math.min(185, (lumaSum / Math.max(1, count)) * 0.92));
        for (let i = 0; i < d.length; i += 4) {
            const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const val = luma >= threshold ? 255 : Math.max(0, luma * 0.35);
            d[i] = d[i + 1] = d[i + 2] = val;
        }
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas;
}

/**
 * Loads an image File/Blob/DataURL into an HTMLImageElement.
 */
export function loadImageElement(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Failed to load image file.'));
        if (src instanceof Blob) {
            const url = URL.createObjectURL(src);
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve(img);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Invalid or corrupted image file.'));
            };
            img.src = url;
        } else {
            img.src = src;
        }
    });
}

/**
 * Produces a rotated, cropped, and optionally filtered JPEG canvas + base64 payload.
 * @param {HTMLImageElement} img
 * @param {object} opts
 * @param {{x:number,y:number,w:number,h:number}} [opts.cropNorm] normalized [0..1] crop rect on rotated image
 * @param {number} [opts.rotationDeg=0] multiple of 90
 * @param {'original'|'magic'|'bw'|'grayscale'} [opts.filterMode='original']
 * @param {number} [opts.maxDim=1600]
 */
export function processDocumentImage(img, { cropNorm = null, rotationDeg = 0, filterMode = 'original', maxDim = 1600 } = {}) {
    const rot = ((rotationDeg % 360) + 360) % 360;
    const rotatedCanvas = document.createElement('canvas');
    const swap = rot === 90 || rot === 270;
    rotatedCanvas.width = swap ? img.naturalHeight : img.naturalWidth;
    rotatedCanvas.height = swap ? img.naturalWidth : img.naturalHeight;

    const rctx = rotatedCanvas.getContext('2d');
    rctx.translate(rotatedCanvas.width / 2, rotatedCanvas.height / 2);
    rctx.rotate((rot * Math.PI) / 180);
    rctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    const sx = cropNorm ? Math.round(cropNorm.x * rotatedCanvas.width) : 0;
    const sy = cropNorm ? Math.round(cropNorm.y * rotatedCanvas.height) : 0;
    const sw = cropNorm ? Math.max(20, Math.round(cropNorm.w * rotatedCanvas.width)) : rotatedCanvas.width;
    const sh = cropNorm ? Math.max(20, Math.round(cropNorm.h * rotatedCanvas.height)) : rotatedCanvas.height;

    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const outW = Math.max(1, Math.round(sw * scale));
    const outH = Math.max(1, Math.round(sh * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const octx = outCanvas.getContext('2d');
    octx.fillStyle = '#FFFFFF';
    octx.fillRect(0, 0, outW, outH);
    octx.drawImage(rotatedCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

    applyDocumentFilter(outCanvas, filterMode);

    const dataUrl = outCanvas.toDataURL('image/jpeg', 0.9);
    const base64 = dataUrl.split(',')[1] || '';

    // Upper 68% ROI for Back ID validation sticker retry
    const roiCanvas = document.createElement('canvas');
    roiCanvas.width = outW;
    roiCanvas.height = Math.max(20, Math.round(outH * 0.68));
    roiCanvas.getContext('2d').drawImage(outCanvas, 0, 0, outW, roiCanvas.height, 0, 0, outW, roiCanvas.height);
    const upperRoiBase64 = (roiCanvas.toDataURL('image/jpeg', 0.92).split(',')[1]) || '';

    const quality = analyzeImageQuality(outCanvas);

    return {
        canvas: outCanvas,
        dataUrl,
        base64,
        upperRoiBase64,
        width: outW,
        height: outH,
        quality
    };
}

// ─── 3. Backend Document AI Scanner Endpoints ────────────────────────────────

async function postJsonWithTimeout(url, body, timeoutMs = 28000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || data.message || `Server error (${res.status})`);
        }
        return data;
    } finally {
        clearTimeout(timer);
    }
}

export async function scanFrontId({ base64Image, expectedName }) {
    const key = `front:${simpleHash(`${expectedName}:${base64Image.slice(0, 4000)}:${base64Image.length}`)}`;
    if (_scanCache.has(key)) return _scanCache.get(key);

    const data = await postJsonWithTimeout('/api/document-ai/scan-front-id', {
        image: base64Image,
        expectedName
    });
    if (data?.success) _scanCache.set(key, data);
    return data;
}

export async function scanBackId({ base64Image, upperRoiBase64, expectedBirthdate, academicYear, semester }) {
    const term = getCurrentTerm();
    const targetAy = academicYear || term.academicYear;
    const targetSem = semester || term.semester;
    const key = `back:${simpleHash(`${expectedBirthdate || ''}:${targetAy}:${targetSem}:${base64Image.slice(0, 4000)}:${base64Image.length}`)}`;
    if (_scanCache.has(key)) return _scanCache.get(key);

    let data = await postJsonWithTimeout('/api/document-ai/scan-back-id', {
        image: base64Image,
        expectedBirthdate: expectedBirthdate || '',
        academicYear: targetAy,
        semester: targetSem
    });

    // Mobile App parity: if full back-ID scan misses the validation sticker, retry upper-68% ROI
    if ((!data?.isValid || !data?.stickerFound) && upperRoiBase64) {
        try {
            const roiData = await postJsonWithTimeout('/api/document-ai/scan-back-id', {
                image: upperRoiBase64,
                expectedBirthdate: expectedBirthdate || '',
                academicYear: targetAy,
                semester: targetSem
            });
            if (roiData?.isValid || (!data?.stickerFound && roiData?.stickerFound)) {
                data = roiData;
            }
        } catch (_) {}
    }

    if (data?.success) _scanCache.set(key, data);
    return data;
}

export async function scanAtmProof({ base64Image, expectedName, expectedSaNumber }) {
    const key = `atm:${simpleHash(`${expectedName}:${expectedSaNumber}:${base64Image.slice(0, 4000)}:${base64Image.length}`)}`;
    if (_scanCache.has(key)) return _scanCache.get(key);

    const data = await postJsonWithTimeout('/api/document-ai/scan-atm-proof', {
        image: base64Image,
        expectedName,
        expectedSaNumber
    });
    if (data?.success) _scanCache.set(key, data);
    return data;
}

// ─── 4. COR PDF Validation (100% Parity with lib/services/cor_validation_service.dart) ───

export function isPdfMagicBytes(bytes) {
    if (!bytes || bytes.length < 5) return false;
    const searchLen = Math.min(bytes.length - 4, 1020);
    for (let i = 0; i < searchLen; i++) {
        if (
            bytes[i] === 0x25 && // %
            bytes[i + 1] === 0x50 && // P
            bytes[i + 2] === 0x44 && // D
            bytes[i + 3] === 0x46 && // F
            bytes[i + 4] === 0x2D // -
        ) {
            return true;
        }
    }
    return false;
}

function foldDiacritics(input) {
    return String(input || '')
        .replace(/[Ññ]/g, 'N')
        .replace(/[ÁÀÂÄÃáàâäã]/g, 'A')
        .replace(/[ÉÈÊËéèêë]/g, 'E')
        .replace(/[ÍÌÎÏíìîï]/g, 'I')
        .replace(/[ÓÒÔÖÕóòôöõ]/g, 'O')
        .replace(/[ÚÙÛÜúùûü]/g, 'U');
}

function tokenizeNamePart(part) {
    const cleaned = foldDiacritics(part)
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .replace(/\b(MR|MS|MRS|STUDENT|NAME|HON|DR|JR|SR|II|III|IV)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return [];
    return cleaned.split(' ').filter((t) => t.length > 1);
}

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function verifyCorName(rawText, expectedName) {
    const foldedDoc = foldDiacritics(rawText).toUpperCase();
    const hasComma = String(expectedName || '').includes(',');
    let surnameTokens = [];
    let givenTokens = [];
    let allTokens = [];

    if (hasComma) {
        const commaIdx = expectedName.indexOf(',');
        surnameTokens = tokenizeNamePart(expectedName.slice(0, commaIdx));
        givenTokens = tokenizeNamePart(expectedName.slice(commaIdx + 1));
        allTokens = [...surnameTokens, ...givenTokens];
    } else {
        allTokens = tokenizeNamePart(expectedName);
        if (allTokens.length >= 2) {
            givenTokens = [allTokens[0]];
            surnameTokens = [allTokens[allTokens.length - 1]];
        } else {
            givenTokens = allTokens;
            surnameTokens = allTokens;
        }
    }

    if (allTokens.length === 0) {
        return { matches: false, detectedName: null };
    }

    const tokenInDoc = (token) => {
        if (new RegExp(`\\b${escapeRegExp(token)}\\b`, 'i').test(foldedDoc)) return true;
        if (token.length >= 5 && foldedDoc.includes(token)) return true;
        return false;
    };

    const matchedTokens = allTokens.filter(tokenInDoc);
    const ratio = matchedTokens.length / allTokens.length;

    const primarySurname = surnameTokens.length ? surnameTokens[surnameTokens.length - 1] : null;
    const primaryFirstName = givenTokens.length ? givenTokens[0] : null;

    const surnameOk = !primarySurname || tokenInDoc(primarySurname);
    const firstNameOk = !primaryFirstName || tokenInDoc(primaryFirstName);
    const isMatch = surnameOk && firstNameOk && (ratio >= 0.60 || allTokens.length === 1);

    return {
        matches: isMatch,
        detectedName: matchedTokens.length ? matchedTokens.join(' ') : null
    };
}

export function extractAcademicYear(text) {
    if (!text) return null;
    const cleaned = String(text)
        .replace(/\b2[oO]([0-9]{2})/gi, (_, t) => `20${t}`)
        .replace(/[\u2010-\u2015\u2212/\\]/g, '-');

    const m = cleaned.match(/(?:A\.?\s*Y\.?|S\.?\s*Y\.?|SCHOOL\s+YEAR|ACADEMIC\s+YEAR)?\s*(20\d{2})\s*-\s*(20\d{2}|\d{2})/i);
    if (m) {
        return normalizeYear(`${m[1]}-${m[2]}`);
    }
    return null;
}

export function extractSemester(text) {
    if (!text) return null;
    const s = String(text);
    if (/\b(?:2\s*nd|second)\s*(?:sem(?:ester)?)\b/i.test(s) || /\bsem(?:ester)?\s*[:.\-/]?\s*(?:2|ii)\b/i.test(s)) {
        return '2nd Semester';
    }
    if (/\b(?:1\s*st|first)\s*(?:sem(?:ester)?)\b/i.test(s) || /\bsem(?:ester)?\s*[:.\-/]?\s*(?:1|i)\b/i.test(s)) {
        return '1st Semester';
    }
    if (/\b(?:summer|mid\s*[-]?\s*year)\b/i.test(s)) {
        return 'Summer / Midyear';
    }
    return null;
}

function extractCorAcademicYear(text) {
    const lines = String(text || '').split(/[\r\n]+/);
    const nonCurriculum = lines.filter((l) => !/\b(?:curriculum|curr\.?|batch)\b/i.test(l)).join('\n');
    if (nonCurriculum.trim()) {
        const found = extractAcademicYear(nonCurriculum);
        if (found) return found;
    }
    return extractAcademicYear(text);
}

function extractCorSemester(text) {
    const direct = extractSemester(text);
    if (direct) return direct;

    if (/\b(?:sem(?:ester)?|term|period)\s*[:-]\s*(?:2\s*nd|second|2|ii)\b(?!\s*year)/i.test(text)) {
        return '2nd Semester';
    }
    if (/\b(?:sem(?:ester)?|term|period)\s*[:-]\s*(?:1\s*st|first|1|i)\b(?!\s*year)/i.test(text)) {
        return '1st Semester';
    }
    if (/\b(?:sem(?:ester)?|term|period)\s*[:-]\s*(?:summer|mid\s*[-]?\s*year)\b/i.test(text)) {
        return 'Summer / Midyear';
    }

    const lines = String(text || '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
        if (/^(?:sem(?:ester)?|term)\s*:?$/i.test(lines[i])) {
            for (let j = i + 1; j < lines.length && j <= i + 3; j++) {
                if (/^(?:2\s*nd|second|2|ii)$/i.test(lines[j])) return '2nd Semester';
                if (/^(?:1\s*st|first|1|i)$/i.test(lines[j])) return '1st Semester';
                if (/^(?:summer|mid\s*[-]?\s*year)$/i.test(lines[j])) return 'Summer / Midyear';
            }
        }
    }
    return null;
}

function meaningfulCharCount(text) {
    return (String(text || '').match(/[A-Za-z0-9]/g) || []).length;
}

/**
 * Pure COR text evaluator — 100% parity with CorValidationService.evaluateCorText.
 */
export function evaluateCorText({ rawText, expectedName, targetTerm, engineUsed = 'Unknown', pageCount = 0 }) {
    const term = targetTerm || getCurrentTerm();
    const fail = (message, isPdf = true) => ({
        isValid: false,
        isPdf,
        isReadable: false,
        nameMatches: false,
        yearMatches: false,
        semesterMatches: false,
        looksLikeCor: false,
        detectedName: null,
        detectedAcademicYear: null,
        detectedSemester: null,
        targetTerm: term,
        pageCount,
        rawExtractedText: rawText || '',
        engineUsed,
        message
    });

    if (!String(expectedName || '').trim()) {
        return fail('Your registered student name could not be loaded. Please refresh your profile and try again.');
    }

    const text = String(rawText || '').trim();
    if (meaningfulCharCount(text) < COR_MIN_MEANINGFUL_CHARS) {
        return fail("We couldn't read your COR. Please upload the original PDF downloaded from the student portal, or a clear, high-resolution scan.");
    }

    const nameRes = verifyCorName(text, expectedName);
    const rawYear = extractCorAcademicYear(text);
    const rawSem = extractCorSemester(text);
    const detectedAcademicYear = rawYear ? normalizeYear(rawYear) : null;
    const detectedSemester = rawSem ? normalizeSemester(rawSem) : null;

    const yearMatches = Boolean(detectedAcademicYear && isYearMatching(detectedAcademicYear, term.academicYear));
    const semesterMatches = Boolean(detectedSemester && isSemesterMatching(detectedSemester, term.semester));
    const looksLikeCor = /CERTIFICATE\s+OF\s+REGISTRATION|\bC\.?O\.?R\.?\b|REGISTRATION|ENROLL|ASSESSMENT|SUBJECTS?|UNITS|COURSE\s*CODE|SCHEDULE/i.test(text);
    const isValid = nameRes.matches && yearMatches && semesterMatches;

    let message = '';
    if (isValid) {
        message = `COR verified! Name, academic year and semester match ${term.displayString}.`;
    } else {
        const issues = [];
        if (!nameRes.matches) {
            issues.push(`the name on the COR does not match your registered name (${expectedName})`);
        }
        if (!yearMatches) {
            issues.push(
                !detectedAcademicYear
                    ? 'the academic year could not be found'
                    : `the academic year (${detectedAcademicYear}) is not the current academic year (${term.academicYear})`
            );
        }
        if (!semesterMatches) {
            issues.push(
                !detectedSemester
                    ? 'the semester could not be found'
                    : `the semester (${detectedSemester}) is not the current semester (${term.semester})`
            );
        }
        const joined = issues.join('; ');
        message = `COR validation failed: ${joined.charAt(0).toUpperCase()}${joined.slice(1)}. Please upload your COR for ${term.displayString}.${looksLikeCor ? '' : ' This file may not be a Certificate of Registration.'}`;
    }

    return {
        isValid,
        isPdf: true,
        isReadable: true,
        nameMatches: nameRes.matches,
        yearMatches,
        semesterMatches,
        looksLikeCor,
        detectedName: nameRes.detectedName,
        detectedAcademicYear,
        detectedSemester,
        targetTerm: term,
        pageCount,
        rawExtractedText: text,
        engineUsed,
        message
    };
}

function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

/**
 * Attempts local text extraction using pdfjsLib (if loaded on page) before falling back to backend OCR.
 */
async function tryExtractLocalPdfText(arrayBuffer) {
    if (!window.pdfjsLib) return { text: '', pageCount: 0, isEncrypted: false };
    try {
        const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
        const pdf = await loadingTask.promise;
        const pageCount = pdf.numPages || 0;
        const parts = [];
        for (let p = 1; p <= Math.min(pageCount, 4); p++) {
            const page = await pdf.getPage(p);
            const content = await page.getTextContent();
            parts.push(content.items.map((it) => it.str || '').join(' '));
        }
        return { text: parts.join('\n'), pageCount, isEncrypted: false };
    } catch (err) {
        const msg = String(err?.message || '').toLowerCase();
        return { text: '', pageCount: 0, isEncrypted: msg.includes('password') || msg.includes('encrypt') };
    }
}

/**
 * Full COR PDF validation pipeline:
 * 1. File extension, size <= 10MB, and `%PDF-` magic byte verification
 * 2. Local PDF.js text extraction (fast, zero-latency for digital portal PDFs)
 * 3. Server OCR fallback (`POST /api/document-ai/scan-cor`) for scanned/image-only PDFs
 * 4. Name, Academic Year, and Semester evaluation against active term
 */
export async function validateCorPdfFile(file, { expectedName, targetTerm, onProgress } = {}) {
    const term = targetTerm || getCurrentTerm();
    if (!file) {
        return evaluateCorText({ rawText: '', expectedName, targetTerm: term });
    }
    if (file.size > COR_MAX_FILE_SIZE) {
        return {
            isValid: false,
            isPdf: true,
            isReadable: false,
            nameMatches: false,
            yearMatches: false,
            semesterMatches: false,
            looksLikeCor: false,
            targetTerm: term,
            message: 'COR PDF exceeds the 10 MB maximum file size limit.'
        };
    }

    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!isPdfMagicBytes(bytes)) {
        return {
            isValid: false,
            isPdf: false,
            isReadable: false,
            nameMatches: false,
            yearMatches: false,
            semesterMatches: false,
            looksLikeCor: false,
            targetTerm: term,
            message: 'The selected file is not a valid PDF document (%PDF- signature missing). Please upload a genuine PDF file.'
        };
    }

    onProgress?.('Reading PDF text...');
    let text = '';
    let pageCount = 0;
    let engineUsed = 'On-Device PDF Text Extraction';

    const local = await tryExtractLocalPdfText(buffer);
    if (local.isEncrypted) {
        return {
            isValid: false,
            isPdf: true,
            isReadable: false,
            nameMatches: false,
            yearMatches: false,
            semesterMatches: false,
            looksLikeCor: false,
            targetTerm: term,
            message: 'This PDF is password-protected. Please upload an unlocked copy of your COR.'
        };
    }
    text = local.text;
    pageCount = local.pageCount;

    if (meaningfulCharCount(text) < COR_MIN_MEANINGFUL_CHARS) {
        onProgress?.('Scanned PDF detected. Running ScholarDoc Server OCR...');
        const base64Pdf = arrayBufferToBase64(buffer);
        const ocrRes = await postJsonWithTimeout('/api/document-ai/scan-cor', { pdf: base64Pdf }, 35000);
        const serverText = ocrRes?.rawText || ocrRes?.text || '';
        if (meaningfulCharCount(serverText) > meaningfulCharCount(text)) {
            text = serverText;
            engineUsed = ocrRes?.engine || 'ScholarDoc Server PDF OCR';
        }
    }

    onProgress?.('Verifying name, academic year & semester...');
    return evaluateCorText({
        rawText: text,
        expectedName,
        targetTerm: term,
        engineUsed,
        pageCount
    });
}
