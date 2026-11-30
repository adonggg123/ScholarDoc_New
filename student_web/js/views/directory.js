// ScholarDoc Student Web — Scholar Directory View
// Queries ONLY public display columns from `student_grantees` (never exposes SA numbers,
// mobile numbers, birthdates, personal emails, or private document URLs).

import {
    pickNonEmpty,
    normalizeScholarshipName,
    escapeHtml
} from '../services/profile_sync.js';

const sb = window.supabaseClient;
let scholars = [];

async function loadDirectory() {
    if (!sb) return;
    try {
        // Public-only column whitelist (privacy-preserving)
        const { data, error } = await sb
            .from('student_grantees')
            .select('uid, full_name, fullName, program_name, course, year_level, year, scholarship_name, profile_picture_url, profilePictureUrl, status')
            .order('full_name', { ascending: true });

        if (error) throw error;
        scholars = (data || []).map((row) => ({
            uid: row.uid,
            name: pickNonEmpty([row.fullName, row.full_name], 'Unnamed Scholar'),
            program: pickNonEmpty([row.course, row.program_name], 'Unspecified Program'),
            year: pickNonEmpty([row.year, row.year_level], '—'),
            scholarship: normalizeScholarshipName(row.scholarship_name),
            photo: pickNonEmpty([row.profilePictureUrl, row.profile_picture_url]),
            status: pickNonEmpty([row.status], 'Active')
        }));
    } catch (err) {
        console.warn('[Scholar Directory]', err?.message || err);
        scholars = [];
    }

    populateFilters();
    renderDirectory();
}

function populateFilters() {
    const progSelect = document.getElementById('directory-program-filter');
    const yearSelect = document.getElementById('directory-year-filter');
    if (!progSelect || !yearSelect) return;

    const currentProg = progSelect.value;
    const currentYear = yearSelect.value;

    const programs = [...new Set(scholars.map((s) => s.program).filter((p) => p && p !== 'Unspecified Program'))].sort();
    const years = [...new Set(scholars.map((s) => s.year).filter((y) => y && y !== '—'))].sort();

    progSelect.innerHTML = `<option value="">All Programs</option>` +
        programs.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
    yearSelect.innerHTML = `<option value="">All Year Levels</option>` +
        years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join('');

    if (programs.includes(currentProg)) progSelect.value = currentProg;
    if (years.includes(currentYear)) yearSelect.value = currentYear;
}

function renderDirectory() {
    const gridEl = document.getElementById('directory-grid');
    const countBadge = document.getElementById('directory-count-badge');
    if (!gridEl) return;

    const query = (document.getElementById('directory-search-input')?.value || '').trim().toLowerCase();
    const progFilter = document.getElementById('directory-program-filter')?.value || '';
    const yearFilter = document.getElementById('directory-year-filter')?.value || '';

    const filtered = scholars.filter((s) => {
        if (progFilter && s.program !== progFilter) return false;
        if (yearFilter && s.year !== yearFilter) return false;
        if (query) {
            const hay = `${s.name} ${s.program} ${s.year} ${s.scholarship}`.toLowerCase();
            if (!hay.includes(query)) return false;
        }
        return true;
    });

    if (countBadge) {
        countBadge.textContent = `${filtered.length} Scholar${filtered.length === 1 ? '' : 's'}`;
    }

    if (filtered.length === 0) {
        gridEl.innerHTML = `
            <div class="card empty-state" style="grid-column:1 / -1;">
                <div class="empty-state-icon"><i data-lucide="users"></i></div>
                <h3>No Scholars Found</h3>
                <p>No campus scholars matched your current search or filter criteria.</p>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
        return;
    }

    const myUid = window.currentStudentUid;
    gridEl.innerHTML = filtered.map((s) => {
        const isMe = myUid && s.uid === myUid;
        const initial = s.name.charAt(0).toUpperCase() || 'S';
        return `
            <article class="card" style="padding:16px;display:flex;align-items:center;gap:14px;">
                <div style="width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,#0F3260,#D4AF37);padding:2px;flex-shrink:0;">
                    <div style="width:100%;height:100%;border-radius:50%;background:var(--surface-color);display:flex;align-items:center;justify-content:center;overflow:hidden;font-weight:800;color:var(--primary-color);">
                        ${s.photo ? `<img src="${escapeHtml(s.photo)}" alt="${escapeHtml(s.name)}" style="width:100%;height:100%;object-fit:cover;">` : escapeHtml(initial)}
                    </div>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong style="font-size:14px;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(s.name)}</strong>
                        ${isMe ? '<span class="badge badge-info">You</span>' : ''}
                    </div>
                    <div style="font-size:12px;color:var(--text-secondary);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                        ${escapeHtml(s.program)}
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;margin-top:7px;flex-wrap:wrap;">
                        <span class="badge badge-navy">${escapeHtml(s.scholarship)}</span>
                        <span class="badge badge-neutral">${escapeHtml(s.year)}</span>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    if (window.lucide) window.lucide.createIcons();
}

document.getElementById('directory-search-input')?.addEventListener('input', renderDirectory);
document.getElementById('directory-program-filter')?.addEventListener('change', renderDirectory);
document.getElementById('directory-year-filter')?.addEventListener('change', renderDirectory);
document.getElementById('directory-refresh-btn')?.addEventListener('click', async () => {
    await loadDirectory();
    window.showToast?.('Refreshed', 'Scholar directory updated.', 'success');
});

// Init
loadDirectory();
