// ScholarDoc Student Web — Submission History View
// Full Mobile App Parity (submission_history_screen.dart):
// Zero fabricated files or demo fallbacks; real 4-document inventory (ID Packet, COR, ATM, Deposit Slip),
// summary metrics, 5 filter chips, admin remarks callout, Resubmit CTA, and Realtime Submission Activity Timeline.

import {
    getCurrentTerm,
    syncActiveTerm,
    evaluateSubmissionForTerm
} from '../services/academic_term.js';
import {
    parseDocumentsJson,
    getStudentNumber,
    getStudentDisplayName,
    pickNonEmpty,
    escapeHtml,
    formatDateTime,
    formatRelativeTime
} from '../services/profile_sync.js';

const sb = window.supabaseClient;
const uid = window.currentStudentUid;

let activeFilter = 'all';
let timelineEntries = [];
let auditChannel = null;

function classifyDocStatus(raw, fallbackStatus = 'Pending') {
    const val = String(raw || fallbackStatus || 'Pending').trim();
    const low = val.toLowerCase();
    if (low.includes('verif') || low.includes('approv')) return { key: 'verified', label: 'Verified', badge: 'badge-success' };
    if (low.includes('reject') || low.includes('denied')) return { key: 'action', label: 'Rejected', badge: 'badge-error' };
    if (low.includes('correction') || low.includes('revision') || low.includes('resub') || low.includes('action')) {
        return { key: 'action', label: 'Needs Correction', badge: 'badge-warning' };
    }
    return { key: 'pending', label: val || 'Pending', badge: 'badge-info' };
}

function buildRealDocumentsList(profile) {
    if (!profile) return [];
    const docs = parseDocumentsJson(profile);
    const overallStatus = pickNonEmpty([profile.status], 'Pending');
    const requiresResub = profile.requiresResubmission === true;
    const effectiveDefault = requiresResub ? 'Needs Correction' : overallStatus;
    const submittedAt = profile.submittedAt || profile.submitted_at || docs.submittedAt || profile.updatedAt || profile.updated_at || null;
    const ay = pickNonEmpty([profile.academicYear, profile.academic_year, docs.academicYear]);
    const sem = pickNonEmpty([profile.semester, docs.semester]);
    const termLabel = (ay && sem) ? `AY ${ay} • ${sem}` : '';
    const adminRemarks = pickNonEmpty([profile.adminRemarks, profile.admin_remarks, docs.adminRemarks]);

    const items = [];

    // 1. ID Capture & Digital Signature Packet
    const pdfUrl = pickNonEmpty([profile.submissionPdfUrl, profile.submission_pdf_url, docs.submissionPdfUrl]);
    const frontUrl = pickNonEmpty([profile.idFrontUrl, profile.id_front_url, docs.idFrontUrl]);
    const backUrl = pickNonEmpty([profile.idBackUrl, profile.id_back_url, docs.idBackUrl]);
    if (pdfUrl || frontUrl || backUrl) {
        const idStatus = classifyDocStatus(
            pickNonEmpty([profile.idValidationStatus, profile.id_validation_status, docs.idValidationStatus]),
            effectiveDefault
        );
        items.push({
            id: 'id-packet',
            title: 'ID Capture & Digital Signature Packet',
            fileName: pickNonEmpty([profile.submissionPdfName, profile.submission_pdf_name, docs.submissionPdfName], 'Student_ID_Packet.pdf'),
            url: pdfUrl || frontUrl || backUrl,
            icon: 'id-card',
            status: idStatus,
            timestamp: submittedAt,
            termLabel,
            remarks: adminRemarks,
            subtitle: pdfUrl ? 'Compiled Landscape A4 PDF (Front ID, Back ID & 3 Specimen Signatures)' : 'Uploaded Student ID scan'
        });
    }

    // 2. Certificate of Registration (COR)
    const corUrl = pickNonEmpty([docs.corUrl]);
    if (corUrl) {
        const corStatus = docs.corValidated
            ? (overallStatus.toLowerCase().includes('verif') || overallStatus.toLowerCase().includes('approv')
                ? { key: 'verified', label: 'Verified', badge: 'badge-success' }
                : { key: 'pending', label: 'AI Verified • In Review', badge: 'badge-info' })
            : classifyDocStatus(effectiveDefault);
        items.push({
            id: 'cor-pdf',
            title: 'Certificate of Registration (COR)',
            fileName: pickNonEmpty([docs.corFileName], 'COR.pdf'),
            url: corUrl,
            icon: 'file-text',
            status: corStatus,
            timestamp: docs.corUploadedAt || submittedAt,
            termLabel: (docs.corAcademicYear && docs.corSemester)
                ? `AY ${docs.corAcademicYear} • ${docs.corSemester}`
                : termLabel,
            remarks: adminRemarks,
            subtitle: docs.corValidated ? 'Validated Name, Academic Year & Semester via COR Verification' : 'Uploaded official COR PDF'
        });
    }

    // 3. Landbank ATM Card Proof
    const atmUrl = pickNonEmpty([profile.atmCardUrl, profile.atm_card_url, docs.atmCardUrl]);
    if (atmUrl) {
        const atmStatus = classifyDocStatus(
            pickNonEmpty([profile.saVerificationStatus, profile.sa_verification_status, docs.saVerificationStatus]),
            effectiveDefault
        );
        items.push({
            id: 'atm-proof',
            title: 'Landbank ATM Card Proof',
            fileName: pickNonEmpty([profile.atmCardFileName, docs.atmCardFileName], 'ATM_Card_Proof'),
            url: atmUrl,
            icon: 'credit-card',
            status: atmStatus,
            timestamp: submittedAt,
            termLabel,
            remarks: adminRemarks,
            subtitle: docs.atmVerified ? 'Account holder name & Landbank SA number verified' : 'Banking proof submitted for SA verification'
        });
    }

    // 4. Deposit Slip Proof
    const depUrl = pickNonEmpty([docs.depositSlipUrl]);
    if (depUrl) {
        const depStatus = classifyDocStatus(
            pickNonEmpty([profile.saVerificationStatus, profile.sa_verification_status]),
            effectiveDefault
        );
        items.push({
            id: 'deposit-slip',
            title: 'Landbank Deposit Slip Proof',
            fileName: pickNonEmpty([docs.depositSlipFileName], 'Deposit_Slip_Proof'),
            url: depUrl,
            icon: 'receipt',
            status: depStatus,
            timestamp: submittedAt,
            termLabel,
            remarks: adminRemarks,
            subtitle: 'Supporting Landbank account deposit slip'
        });
    }

    return items;
}

function renderHistory() {
    const profile = window.currentStudentProfile;
    const term = getCurrentTerm();
    const evalRes = evaluateSubmissionForTerm(profile, term);

    const termTextEl = document.getElementById('history-term-text');
    const termStatusEl = document.getElementById('history-term-status');
    if (termTextEl) termTextEl.textContent = term.displayString;
    if (termStatusEl) {
        termStatusEl.textContent = evalRes.hasSubmittedForTerm ? 'Submitted for Active Cycle' : `Awaiting ${term.semester} Upload`;
        termStatusEl.className = evalRes.hasSubmittedForTerm ? 'badge badge-success' : 'badge badge-warning';
    }

    const allDocs = buildRealDocumentsList(profile);

    // Metrics
    const verifiedCount = allDocs.filter((d) => d.status.key === 'verified').length;
    const pendingCount = allDocs.filter((d) => d.status.key === 'pending').length;
    const actionCount = allDocs.filter((d) => d.status.key === 'action').length;

    const setMetric = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
    setMetric('metric-total-files', allDocs.length);
    setMetric('metric-verified-files', verifiedCount);
    setMetric('metric-pending-files', pendingCount);
    setMetric('metric-action-files', actionCount);

    // Toggle section visibility by active filter
    const docsSection = document.getElementById('history-docs-section');
    const timelineSection = document.getElementById('history-timeline-section');
    if (docsSection) docsSection.classList.toggle('hidden', activeFilter === 'timeline');
    if (timelineSection) timelineSection.classList.toggle('hidden', activeFilter === 'documents' || activeFilter === 'verified' || activeFilter === 'pending');

    // Filtered docs
    const filteredDocs = allDocs.filter((d) => {
        if (activeFilter === 'verified') return d.status.key === 'verified';
        if (activeFilter === 'pending') return d.status.key === 'pending' || d.status.key === 'action';
        return true;
    });

    const docsListEl = document.getElementById('history-docs-list');
    if (docsListEl) {
        if (filteredDocs.length === 0) {
            docsListEl.innerHTML = `
                <div class="empty-state" style="padding:36px 16px;">
                    <div class="empty-state-icon"><i data-lucide="folder-open"></i></div>
                    <h3>${allDocs.length === 0 ? 'No Submissions Recorded Yet' : 'No Documents Match This Filter'}</h3>
                    <p>${allDocs.length === 0
                        ? `Upload your Student ID, Digital Signature, COR PDF, and Landbank Proof for ${escapeHtml(term.displayString)} to get started.`
                        : 'Try switching to another filter chip above to view your uploaded files.'}</p>
                    ${allDocs.length === 0 ? `<button type="button" class="btn btn-primary btn-sm" id="empty-submit-cta"><i data-lucide="upload-cloud"></i> Submit Documents Now</button>` : ''}
                </div>
            `;
            document.getElementById('empty-submit-cta')?.addEventListener('click', () => window.loadView?.('submit'));
        } else {
            docsListEl.innerHTML = filteredDocs.map((item) => {
                const dt = formatDateTime(item.timestamp);
                const rel = formatRelativeTime(item.timestamp);
                const needsResub = item.status.key === 'action';
                return `
                    <article style="border:1px solid var(--border-color);border-radius:14px;padding:16px;background:var(--surface-color);display:flex;flex-direction:column;gap:10px;">
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                            <div style="display:flex;align-items:center;gap:12px;">
                                <div style="width:42px;height:42px;border-radius:11px;background:rgba(15,50,96,0.1);color:var(--primary-color);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                                    <i data-lucide="${item.icon}"></i>
                                </div>
                                <div>
                                    <strong style="font-size:14.5px;color:var(--text-primary);">${escapeHtml(item.title)}</strong>
                                    <div style="font-size:12px;color:var(--text-secondary);margin-top:2px;">${escapeHtml(item.subtitle)}</div>
                                    <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                        <span><strong>File:</strong> ${escapeHtml(item.fileName)}</span>
                                        ${item.termLabel ? `<span class="badge badge-navy">${escapeHtml(item.termLabel)}</span>` : ''}
                                        ${rel ? `<span class="badge badge-neutral">${escapeHtml(rel)}</span>` : ''}
                                    </div>
                                </div>
                            </div>
                            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
                                <span class="badge ${item.status.badge}">${escapeHtml(item.status.label)}</span>
                                <span style="font-size:11px;color:var(--text-secondary);">${escapeHtml(dt.full)}</span>
                            </div>
                        </div>

                        ${item.remarks && needsResub ? `
                            <div style="padding:10px 12px;border-radius:10px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);font-size:12px;color:var(--text-primary);">
                                <strong style="color:#B45309;">Admin Remarks:</strong> ${escapeHtml(item.remarks)}
                            </div>
                        ` : ''}

                        <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;padding-top:8px;border-top:1px solid var(--border-color);flex-wrap:wrap;">
                            <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">
                                <i data-lucide="external-link"></i> View Document
                            </a>
                            ${needsResub ? `
                                <button type="button" class="btn btn-primary btn-sm history-resubmit-btn">
                                    <i data-lucide="refresh-cw"></i> Resubmit Now
                                </button>
                            ` : ''}
                        </div>
                    </article>
                `;
            }).join('');

            docsListEl.querySelectorAll('.history-resubmit-btn').forEach((btn) => {
                btn.addEventListener('click', () => window.loadView?.('submit'));
            });
        }
    }

    renderTimeline();
    if (window.lucide) window.lucide.createIcons();
}

// ─── Strict Student-Scoped Submission Activity Timeline ─────────────────────
function belongsToCurrentStudent(log, profile) {
    const studentNo = getStudentNumber(profile).toLowerCase();
    const displayName = getStudentDisplayName(profile).toLowerCase();
    const myUid = String(uid || profile?.uid || '').toLowerCase();

    const target = String(log.targetUser || '').toLowerCase();
    const logSid = String(log.studentId || '').toLowerCase();
    const role = String(log.role || '').toLowerCase();
    const actor = String(log.userName || log.adminName || '').toLowerCase();

    if (myUid && target === myUid) return true;
    if (studentNo && (logSid === studentNo || target === studentNo)) return true;
    if (myUid && logSid === myUid) return true;
    if (role === 'student' && displayName && actor === displayName) return true;
    return false;
}

function isSubmissionRelatedLog(log) {
    const action = String(log.action || '').toLowerCase();
    return (
        action.includes('submit') ||
        action.includes('upload') ||
        action.includes('document') ||
        action.includes('verif') ||
        action.includes('approv') ||
        action.includes('reject') ||
        action.includes('cor') ||
        action.includes('sa ') ||
        action.includes('atm') ||
        action.includes('id ') ||
        action.includes('sticker') ||
        action.includes('resub')
    );
}

async function loadTimeline() {
    if (!sb) return;
    try {
        const { data, error } = await sb
            .from('audit_logs')
            .select('*')
            .order('timestamp', { ascending: false })
            .limit(120);
        if (error) throw error;
        const profile = window.currentStudentProfile;
        timelineEntries = (data || [])
            .filter((row) => belongsToCurrentStudent(row, profile) && isSubmissionRelatedLog(row));
    } catch (e) {
        console.warn('[history timeline]', e?.message || e);
        timelineEntries = [];
    }
    renderTimeline();
}

function renderTimeline() {
    const listEl = document.getElementById('history-timeline-list');
    if (!listEl) return;

    if (timelineEntries.length === 0) {
        listEl.innerHTML = `
            <div class="empty-state" style="padding:28px 16px;">
                <div class="empty-state-icon"><i data-lucide="clock"></i></div>
                <h3>No Submission Events Yet</h3>
                <p>When you upload documents or when an administrator verifies your submission, each event will be logged here in real time.</p>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
        return;
    }

    listEl.innerHTML = timelineEntries.slice(0, 20).map((entry) => {
        const dt = formatDateTime(entry.timestamp);
        const rel = formatRelativeTime(entry.timestamp);
        const isStudent = String(entry.role || '').toLowerCase() === 'student';
        const performer = isStudent ? 'You' : (entry.adminName || entry.userName || 'Scholarship Office');
        return `
            <div style="display:flex;align-items:flex-start;gap:12px;padding:12px 14px;border-radius:12px;border:1px solid var(--border-color);background:var(--surface-muted);">
                <div style="width:34px;height:34px;border-radius:10px;background:${isStudent ? 'rgba(37,99,235,0.12)' : 'rgba(16,185,129,0.14)'};color:${isStudent ? '#2563EB' : '#059669'};display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <i data-lucide="${isStudent ? 'upload-cloud' : 'shield-check'}" style="width:16px;height:16px;"></i>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:13.5px;font-weight:700;color:var(--text-primary);">${escapeHtml(entry.action || 'Submission update')}</div>
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:11.5px;color:var(--text-secondary);">
                        <span class="badge ${isStudent ? 'badge-info' : 'badge-success'}">${escapeHtml(performer)}</span>
                        <span>${escapeHtml(dt.full)}</span>
                        ${rel ? `<span>• ${escapeHtml(rel)}</span>` : ''}
                        ${entry.ipAddress ? `<span class="badge badge-neutral">${escapeHtml(entry.ipAddress)}</span>` : ''}
                    </div>
                </div>
            </div>
        `;
    }).join('');
    if (window.lucide) window.lucide.createIcons();
}

// ─── Events & Realtime Cleanup ──────────────────────────────────────────────
document.querySelectorAll('#history-filter-chips .filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
        document.querySelectorAll('#history-filter-chips .filter-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        activeFilter = chip.dataset.filter || 'all';
        renderHistory();
    });
});

document.getElementById('history-new-submit-btn')?.addEventListener('click', () => window.loadView?.('submit'));
document.getElementById('history-open-full-activity-btn')?.addEventListener('click', () => window.loadView?.('activity_log'));
document.getElementById('history-refresh-btn')?.addEventListener('click', async () => {
    await window.refreshStudentProfile?.();
    await syncActiveTerm({ supabaseClient: sb, studentUid: uid });
    await loadTimeline();
    renderHistory();
    window.showToast?.('Refreshed', 'Submission history synchronized.', 'success');
});

const onProfileUpdated = () => renderHistory();
window.addEventListener('scholardoc:profile-updated', onProfileUpdated);

if (sb) {
    auditChannel = sb
        .channel(`history-audit-${Date.now()}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, () => {
            loadTimeline();
        })
        .subscribe();
}

window.registerViewCleanup?.(() => {
    window.removeEventListener('scholardoc:profile-updated', onProfileUpdated);
    if (auditChannel && sb) {
        try { sb.removeChannel(auditChannel); } catch (_) {}
        auditChannel = null;
    }
});

// Init
renderHistory();
loadTimeline();
