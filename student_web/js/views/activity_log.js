// ScholarDoc Student Web — Account Activity Log View
// Full Mobile App Parity (student_activity_log_screen.dart):
// Strict student-scoped isolation on Realtime `audit_logs`, search, date picker,
// All Time / Last 24h / Past 7 Days presets, categorized icons, "You" vs Admin badges,
// and Reset Filters empty state.

import {
    getStudentDisplayName,
    getStudentNumber,
    escapeHtml,
    formatDateTime,
    formatRelativeTime
} from '../services/profile_sync.js';

/**
 * Pure student-scoped audit log isolation predicate (exported for automated testing).
 * Prevents leaking other students' or unrelated admin logs.
 */
export function isAuditLogForStudent(log, { uid, studentNo, fullName }) {
    if (!log || typeof log !== 'object') return false;
    const myUid = String(uid || '').trim().toLowerCase();
    const myNo = String(studentNo || '').trim().toLowerCase();
    const myName = String(fullName || '').trim().toLowerCase();

    const target = String(log.targetUser || '').trim().toLowerCase();
    const logSid = String(log.studentId || '').trim().toLowerCase();
    const role = String(log.role || '').trim().toLowerCase();
    const actor = String(log.userName || log.adminName || '').trim().toLowerCase();

    if (myUid && target === myUid) return true;
    if (myNo && (logSid === myNo || target === myNo)) return true;
    if (myUid && logSid === myUid) return true;
    if (role === 'student' && myName && actor === myName) return true;
    return false;
}

function getActivityMeta(action) {
    const a = String(action || '').toLowerCase();
    if (a.includes('password') || a.includes('otp')) {
        return { icon: 'key-round', bg: 'rgba(245,158,11,0.14)', color: '#D97706', tag: 'Security' };
    }
    if (a.includes('login') || a.includes('sign in') || a.includes('signed in')) {
        return { icon: 'log-in', bg: 'rgba(37,99,235,0.12)', color: '#2563EB', tag: 'Login' };
    }
    if (a.includes('register')) {
        return { icon: 'user-plus', bg: 'rgba(16,185,129,0.13)', color: '#059669', tag: 'Registration' };
    }
    if (a.includes('photo') || a.includes('picture') || a.includes('avatar')) {
        return { icon: 'camera', bg: 'rgba(139,92,246,0.13)', color: '#7C3AED', tag: 'Photo' };
    }
    if (a.includes('profile')) {
        return { icon: 'user-cog', bg: 'rgba(15,50,96,0.12)', color: '#0F3260', tag: 'Profile' };
    }
    if (a.includes('submit') || a.includes('upload') || a.includes('document') || a.includes('cor')) {
        return { icon: 'upload-cloud', bg: 'rgba(37,99,235,0.12)', color: '#2563EB', tag: 'Submission' };
    }
    if (a.includes('verif') || a.includes('approv') || a.includes('validat')) {
        return { icon: 'badge-check', bg: 'rgba(16,185,129,0.13)', color: '#059669', tag: 'Verification' };
    }
    return { icon: 'activity', bg: 'var(--surface-muted)', color: 'var(--text-secondary)', tag: 'Activity' };
}

// Guard DOM initialization when imported in Node unit tests
if (typeof document !== 'undefined' && document.getElementById('activity-log-list')) {
    const sb = window.supabaseClient;
    let rawLogs = [];
    let activePreset = 'all';
    let auditChannel = null;

    const getIdentity = () => {
        const profile = window.currentStudentProfile || {};
        return {
            uid: window.currentStudentUid || profile.uid || '',
            studentNo: getStudentNumber(profile),
            fullName: getStudentDisplayName(profile)
        };
    };

    async function loadLogs() {
        if (!sb) return;
        try {
            const { data, error } = await sb
                .from('audit_logs')
                .select('*')
                .order('timestamp', { ascending: false })
                .limit(250);
            if (error) throw error;
            const id = getIdentity();
            rawLogs = (data || []).filter((row) => isAuditLogForStudent(row, id));
        } catch (err) {
            console.warn('[activity_log]', err?.message || err);
            rawLogs = [];
        }
        renderLogs();
    }

    function renderLogs() {
        const listEl = document.getElementById('activity-log-list');
        const countPill = document.getElementById('activity-count-pill');
        const searchVal = (document.getElementById('activity-search-input')?.value || '').trim().toLowerCase();
        const dateVal = document.getElementById('activity-date-input')?.value || '';

        document.getElementById('activity-clear-search-btn')?.classList.toggle('hidden', !searchVal);
        document.getElementById('activity-clear-date-btn')?.classList.toggle('hidden', !dateVal);

        const nowMs = Date.now();
        const filtered = rawLogs.filter((entry) => {
            if (searchVal) {
                const hay = `${entry.action || ''} ${entry.userName || ''} ${entry.adminName || ''} ${entry.role || ''} ${entry.ipAddress || ''} ${entry.studentId || ''}`.toLowerCase();
                if (!hay.includes(searchVal)) return false;
            }
            const ts = new Date(entry.timestamp);
            if (dateVal && !Number.isNaN(ts.getTime())) {
                const localYmd = `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(2, '0')}-${String(ts.getDate()).padStart(2, '0')}`;
                if (localYmd !== dateVal) return false;
            }
            if (!dateVal && activePreset !== 'all' && !Number.isNaN(ts.getTime())) {
                const diffMs = nowMs - ts.getTime();
                if (activePreset === '24h' && diffMs > 86400000) return false;
                if (activePreset === '7d' && diffMs > 7 * 86400000) return false;
            }
            return true;
        });

        if (countPill) countPill.textContent = `${filtered.length} log${filtered.length === 1 ? '' : 's'}`;
        if (!listEl) return;

        if (filtered.length === 0) {
            const hasFilters = Boolean(searchVal || dateVal || activePreset !== 'all');
            listEl.innerHTML = `
                <div class="empty-state" style="padding:40px 16px;">
                    <div class="empty-state-icon"><i data-lucide="shield-check"></i></div>
                    <h3>${hasFilters ? 'No Matching Activity Logs' : 'No Account Activity Recorded Yet'}</h3>
                    <p>${hasFilters
                        ? 'Try adjusting your search keywords, date filter, or time range.'
                        : 'Logins, profile updates, password changes, and document submissions will appear here.'}</p>
                    ${hasFilters ? '<button type="button" class="btn btn-secondary btn-sm" id="btn-reset-activity-filters">Reset Filters</button>' : ''}
                </div>
            `;
            document.getElementById('btn-reset-activity-filters')?.addEventListener('click', resetFilters);
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        listEl.innerHTML = filtered.map((entry) => {
            const meta = getActivityMeta(entry.action);
            const dt = formatDateTime(entry.timestamp);
            const rel = formatRelativeTime(entry.timestamp);
            const roleLow = String(entry.role || '').toLowerCase();
            const isStudent = roleLow === 'student';
            const performerLabel = isStudent
                ? 'You'
                : (roleLow.includes('super') ? 'Super Admin' : (entry.adminName || entry.userName || 'Administrator'));

            return `
                <article style="display:flex;align-items:flex-start;gap:13px;padding:14px 16px;border-radius:13px;border:1px solid var(--border-color);background:var(--surface-color);">
                    <div style="width:40px;height:40px;border-radius:11px;background:${meta.bg};color:${meta.color};display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                        <i data-lucide="${meta.icon}" style="width:18px;height:18px;"></i>
                    </div>
                    <div style="flex:1;min-width:0;">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                            <strong style="font-size:13.5px;color:var(--text-primary);">${escapeHtml(entry.action || 'Account activity')}</strong>
                            <span style="font-size:11.5px;color:var(--text-secondary);">${escapeHtml(rel || dt.date)}</span>
                        </div>
                        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:6px;font-size:11.5px;color:var(--text-secondary);">
                            <span class="badge ${isStudent ? 'badge-info' : 'badge-navy'}">${escapeHtml(performerLabel)}</span>
                            <span class="badge badge-neutral">${escapeHtml(meta.tag)}</span>
                            <span>${escapeHtml(dt.full)}</span>
                            ${entry.ipAddress ? `<span class="badge badge-neutral"><i data-lucide="monitor"></i> ${escapeHtml(entry.ipAddress)}</span>` : ''}
                            ${!isStudent && entry.studentId ? `<span class="badge badge-neutral">ID: ${escapeHtml(entry.studentId)}</span>` : ''}
                        </div>
                    </div>
                </article>
            `;
        }).join('');

        if (window.lucide) window.lucide.createIcons();
    }

    function resetFilters() {
        const s = document.getElementById('activity-search-input');
        const d = document.getElementById('activity-date-input');
        if (s) s.value = '';
        if (d) d.value = '';
        activePreset = 'all';
        document.querySelectorAll('#activity-preset-chips .filter-chip').forEach((c) => {
            c.classList.toggle('active', c.dataset.preset === 'all');
        });
        renderLogs();
    }

    document.getElementById('activity-search-input')?.addEventListener('input', renderLogs);
    document.getElementById('activity-clear-search-btn')?.addEventListener('click', () => {
        const s = document.getElementById('activity-search-input');
        if (s) s.value = '';
        renderLogs();
    });
    document.getElementById('activity-date-input')?.addEventListener('change', renderLogs);
    document.getElementById('activity-clear-date-btn')?.addEventListener('click', () => {
        const d = document.getElementById('activity-date-input');
        if (d) d.value = '';
        renderLogs();
    });
    document.querySelectorAll('#activity-preset-chips .filter-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
            document.querySelectorAll('#activity-preset-chips .filter-chip').forEach((c) => c.classList.remove('active'));
            chip.classList.add('active');
            activePreset = chip.dataset.preset || 'all';
            const d = document.getElementById('activity-date-input');
            if (d) d.value = '';
            renderLogs();
        });
    });

    document.getElementById('activity-refresh-btn')?.addEventListener('click', async () => {
        await loadLogs();
        window.showToast?.('Refreshed', 'Account activity log synchronized.', 'success');
    });

    if (sb) {
        auditChannel = sb
            .channel(`activity-log-${Date.now()}`)
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs' }, () => {
                loadLogs();
            })
            .subscribe();
    }

    window.registerViewCleanup?.(() => {
        if (auditChannel && sb) {
            try { sb.removeChannel(auditChannel); } catch (_) {}
            auditChannel = null;
        }
    });

    loadLogs();
}
