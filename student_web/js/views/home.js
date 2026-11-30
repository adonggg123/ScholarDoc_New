// ScholarDoc Student Web — Home View
// Full Mobile App Parity (home_screen.dart):
// Term-aware status reset, banner carousel (/api/banners?active=true), weekly calendar,
// live Realtime announcements with AnnouncementDetailDialog + See All toggle.

import {
    getCurrentTerm,
    syncActiveTerm,
    evaluateSubmissionForTerm
} from '../services/academic_term.js';
import {
    getStudentDisplayName,
    getStudentNumber,
    getStudentProfilePhoto,
    getStudentCourse,
    getStudentYear,
    normalizeScholarshipName,
    parseFirstName,
    escapeHtml,
    formatRelativeTime,
    formatDateTime
} from '../services/profile_sync.js';

const sb = window.supabaseClient;
const FALLBACK_BANNERS = [
    'assets/Slide_image1.jpg',
    'assets/Slide_image2.jpg',
    'assets/slide_image3.jpg'
];

let banners = [];
let currentSlideIndex = 0;
let carouselTimer = null;
let announcements = [];
let showAllAnnouncements = false;
let announcementsChannel = null;

// ─── Greeting & Profile Banner ──────────────────────────────────────────────
function getTimeGreeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Good Morning,';
    if (h < 18) return 'Good Afternoon,';
    return 'Good Evening,';
}

function renderStudentOverview() {
    const profile = window.currentStudentProfile;
    if (!profile) return;

    const term = getCurrentTerm();
    const evalRes = evaluateSubmissionForTerm(profile, term);
    const fullName = getStudentDisplayName(profile);
    const firstName = parseFirstName(fullName);
    const studentNo = getStudentNumber(profile);
    const course = getStudentCourse(profile);
    const year = getStudentYear(profile);
    const scholarship = normalizeScholarshipName(profile.scholarship_name || profile.scholarshipName);
    const photoUrl = getStudentProfilePhoto(profile);

    const greetingEl = document.getElementById('home-greeting');
    const nameEl = document.getElementById('home-student-name');
    const avatarEl = document.getElementById('home-avatar');
    const programPill = document.getElementById('home-program-pill');
    const statusBadge = document.getElementById('home-status-badge');

    if (greetingEl) greetingEl.textContent = getTimeGreeting();
    if (nameEl) nameEl.textContent = firstName;
    if (avatarEl) {
        avatarEl.innerHTML = photoUrl
            ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(firstName)}">`
            : `<span>${escapeHtml(firstName.charAt(0).toUpperCase() || 'S')}</span>`;
    }
    if (programPill) {
        programPill.innerHTML = `<i data-lucide="graduation-cap" style="width:12px;height:12px;"></i><span>${escapeHtml(course)} • ${escapeHtml(year)}</span>`;
    }

    // Term-aware status computation (mirrors home_screen.dart semester reset)
    const rawStatus = String(profile.status || '').trim().toLowerCase();
    const needsResub = profile.requiresResubmission === true;
    let heroLabel = 'NO SUBMISSION YET';
    let heroClass = 'hero-pill';
    let cardBadgeText = 'No Submission Yet';
    let cardBadgeClass = 'badge badge-neutral';

    if (evalRes.hasSubmittedForTerm) {
        if (needsResub || rawStatus.includes('correction') || rawStatus.includes('revision') || rawStatus.includes('action')) {
            heroLabel = 'NEEDS CORRECTION';
            heroClass = 'hero-pill hero-pill-warning';
            cardBadgeText = 'Needs Correction';
            cardBadgeClass = 'badge badge-warning';
        } else if (rawStatus.includes('reject') || rawStatus.includes('denied')) {
            heroLabel = 'SUBMISSION DENIED';
            heroClass = 'hero-pill hero-pill-warning';
            cardBadgeText = 'Denied';
            cardBadgeClass = 'badge badge-error';
        } else if (rawStatus.includes('verif') || rawStatus.includes('approv')) {
            heroLabel = 'VERIFIED SCHOLAR';
            heroClass = 'hero-pill hero-pill-verified';
            cardBadgeText = 'Verified';
            cardBadgeClass = 'badge badge-success';
        } else {
            heroLabel = 'PENDING APPROVAL';
            heroClass = 'hero-pill hero-pill-pending';
            cardBadgeText = 'Under Evaluation';
            cardBadgeClass = 'badge badge-info';
        }
    }

    if (statusBadge) {
        statusBadge.className = heroClass;
        statusBadge.innerHTML = `<i data-lucide="shield-check" style="width:12px;height:12px;"></i><span>${heroLabel}</span>`;
    }

    // Scholarship Card
    const termChip = document.getElementById('home-term-chip');
    const schNameEl = document.getElementById('home-scholarship-name');
    const termStatusPill = document.getElementById('home-term-status-pill');
    const syncLabel = document.getElementById('home-sync-label');
    const syncValue = document.getElementById('home-sync-value');
    const studentNoEl = document.getElementById('home-card-student-no');
    const actionBtn = document.getElementById('home-card-action-btn');

    if (termChip) termChip.innerHTML = `<i data-lucide="calendar" style="width:12px;height:12px;"></i> ${escapeHtml(term.displayString)}`;
    if (schNameEl) schNameEl.textContent = `${scholarship} Scholarship Program`;
    if (termStatusPill) {
        termStatusPill.className = cardBadgeClass;
        termStatusPill.textContent = cardBadgeText;
    }
    if (studentNoEl) studentNoEl.textContent = studentNo || '—';

    if (evalRes.hasSubmittedForTerm) {
        const dt = formatDateTime(evalRes.submittedAt || profile.updatedAt || profile.updated_at);
        if (syncLabel) syncLabel.textContent = 'LAST SYNCHRONIZED';
        if (syncValue) syncValue.textContent = dt.full;
        if (actionBtn) actionBtn.innerHTML = 'View Tracking <i data-lucide="arrow-right"></i>';
    } else {
        if (syncLabel) syncLabel.textContent = 'CURRENT CYCLE';
        if (syncValue) syncValue.textContent = `Awaiting ${term.semester} Upload`;
        if (actionBtn) actionBtn.innerHTML = 'Submit Now <i data-lucide="upload-cloud"></i>';
    }

    if (window.lucide) window.lucide.createIcons();
}

// ─── Weekly Calendar ────────────────────────────────────────────────────────
function renderWeeklyCalendar() {
    const now = new Date();
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay()); // Sunday
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);

    const monthYearEl = document.getElementById('calendar-month-year');
    const weekRangeEl = document.getElementById('calendar-week-range');
    const todayFullEl = document.getElementById('calendar-today-full');
    const gridEl = document.getElementById('calendar-week-grid');

    if (monthYearEl) {
        monthYearEl.textContent = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    if (weekRangeEl) {
        const sFmt = startOfWeek.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        const eFmt = endOfWeek.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        weekRangeEl.textContent = `${sFmt} – ${eFmt}`;
    }
    if (todayFullEl) {
        todayFullEl.textContent = `Today — ${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`;
    }

    if (gridEl) {
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const cells = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(startOfWeek);
            d.setDate(startOfWeek.getDate() + i);
            const isToday = d.toDateString() === now.toDateString();
            cells.push(`
                <div class="week-day-cell ${isToday ? 'today' : ''}">
                    <span class="week-day-name">${dayNames[i]}</span>
                    <span class="week-day-num">${d.getDate()}</span>
                </div>
            `);
        }
        gridEl.innerHTML = cells.join('');
    }
}

// ─── System Banner Carousel (/api/banners?active=true) ──────────────────────
function normalizeBannerUrl(item) {
    const raw = typeof item === 'string' ? item : (item?.url || item?.imageUrl || item?.image_url || item?.path || '');
    if (!raw) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) return raw;
    if (raw.startsWith('/student_web/')) return raw.replace('/student_web/', '');
    if (raw.startsWith('/')) return raw;
    return raw;
}

async function loadBanners() {
    let urls = [];
    try {
        const res = await fetch('/api/banners?active=true');
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data?.banners) && data.banners.length > 0) {
                urls = data.banners.map(normalizeBannerUrl).filter(Boolean);
            }
        }
    } catch (_) {}

    banners = urls.length > 0 ? urls : [...FALLBACK_BANNERS];
    currentSlideIndex = 0;
    renderBannerCarousel();
    resetCarouselTimer();
}

function renderBannerCarousel() {
    const slidesEl = document.getElementById('home-banner-slides');
    const dotsEl = document.getElementById('home-carousel-dots');
    if (!slidesEl || !dotsEl) return;

    slidesEl.innerHTML = banners.map((src, idx) => `
        <div class="banner-slide ${idx === currentSlideIndex ? 'active' : ''}">
            <img src="${escapeHtml(src)}" alt="Campus Banner ${idx + 1}"
                 onerror="this.onerror=null;this.src='${FALLBACK_BANNERS[idx % FALLBACK_BANNERS.length]}'">
        </div>
    `).join('');

    dotsEl.innerHTML = banners.map((_, idx) => `
        <button class="carousel-dot ${idx === currentSlideIndex ? 'active' : ''}"
                data-slide="${idx}" type="button" aria-label="Slide ${idx + 1}"></button>
    `).join('');

    dotsEl.querySelectorAll('.carousel-dot').forEach((dot) => {
        dot.addEventListener('click', () => {
            currentSlideIndex = Number(dot.dataset.slide) || 0;
            updateCarouselActive();
            resetCarouselTimer();
        });
    });
}

function updateCarouselActive() {
    const slides = document.querySelectorAll('#home-banner-slides .banner-slide');
    const dots = document.querySelectorAll('#home-carousel-dots .carousel-dot');
    slides.forEach((s, i) => s.classList.toggle('active', i === currentSlideIndex));
    dots.forEach((d, i) => d.classList.toggle('active', i === currentSlideIndex));
}

function goToSlide(delta) {
    if (!banners.length) return;
    currentSlideIndex = (currentSlideIndex + delta + banners.length) % banners.length;
    updateCarouselActive();
    resetCarouselTimer();
}

function resetCarouselTimer() {
    if (carouselTimer) clearInterval(carouselTimer);
    if (banners.length <= 1) return;
    carouselTimer = setInterval(() => goToSlide(1), 5000);
}

// ─── Real-Time Announcements ────────────────────────────────────────────────
async function loadAnnouncements() {
    if (!sb) return;
    try {
        const { data, error } = await sb
            .from('announcements')
            .select('*')
            .eq('isActive', true)
            .order('createdAt', { ascending: false });
        if (error) throw error;
        announcements = Array.isArray(data) ? data : [];
    } catch (err) {
        console.warn('[Home announcements]', err?.message || err);
        announcements = [];
    }
    renderAnnouncements();
}

function renderAnnouncements() {
    const listEl = document.getElementById('home-announcements-list');
    const toggleBtn = document.getElementById('home-toggle-all-announcements');
    if (!listEl) return;

    if (announcements.length === 0) {
        toggleBtn?.classList.add('hidden');
        listEl.innerHTML = `
            <div class="empty-state" style="padding:32px 16px;">
                <div class="empty-state-icon"><i data-lucide="megaphone"></i></div>
                <h3>No Active Announcements</h3>
                <p>Official scholarship updates and deadlines posted by the Scholarship Office will appear here automatically.</p>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
        return;
    }

    if (toggleBtn) {
        toggleBtn.classList.toggle('hidden', announcements.length <= 4);
        toggleBtn.textContent = showAllAnnouncements ? 'Show Less' : `See All (${announcements.length})`;
    }

    const visible = showAllAnnouncements ? announcements : announcements.slice(0, 4);

    listEl.innerHTML = visible.map((ann) => {
        const rawType = String(ann.type || 'General');
        const lower = rawType.toLowerCase();
        const badgeCls = lower === 'deadline' ? 'badge-error' : lower === 'update' ? 'badge-success' : 'badge-neutral';
        const rawContent = String(ann.content || ann.message || '');
        const deadlineMatch = rawContent.match(/\[Deadline:\s*([^\]]+)\]/i);
        const cleanSnippet = rawContent.replace(/\[Deadline:[^\]]+\]/gi, '').trim();

        return `
            <article class="announcement-card" data-ann-id="${escapeHtml(ann.id)}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span class="badge ${badgeCls}">${escapeHtml(rawType)}</span>
                        ${deadlineMatch ? `<span class="badge badge-error"><i data-lucide="calendar-clock"></i> ${escapeHtml(deadlineMatch[1].trim())}</span>` : ''}
                    </div>
                    <span style="font-size:11.5px;color:var(--text-secondary);font-weight:500;">
                        ${escapeHtml(formatRelativeTime(ann.createdAt || ann.created_at))}
                    </span>
                </div>
                <h4 style="margin:0 0 4px 0;font-size:14.5px;font-weight:700;color:var(--text-primary);">
                    ${escapeHtml(ann.title || 'Announcement')}
                </h4>
                <p style="margin:0;font-size:12.5px;color:var(--text-secondary);line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                    ${escapeHtml(cleanSnippet)}
                </p>
                <div style="margin-top:8px;display:flex;align-items:center;justify-content:flex-end;">
                    <span style="font-size:11.5px;font-weight:700;color:var(--primary-color);display:inline-flex;align-items:center;gap:4px;">
                        View Full Details <i data-lucide="chevron-right" style="width:13px;height:13px;"></i>
                    </span>
                </div>
            </article>
        `;
    }).join('');

    listEl.querySelectorAll('.announcement-card').forEach((card) => {
        card.addEventListener('click', () => {
            const ann = announcements.find((a) => String(a.id) === String(card.dataset.annId));
            if (ann) window.openAnnouncementDetail?.(ann);
        });
    });

    if (window.lucide) window.lucide.createIcons();
}

function subscribeAnnouncements() {
    if (!sb) return;
    announcementsChannel = sb
        .channel(`home-announcements-${Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
            loadAnnouncements();
        })
        .subscribe();
}

// ─── Event Wiring ───────────────────────────────────────────────────────────
document.getElementById('home-avatar')?.addEventListener('click', () => window.loadView?.('profile'));
document.getElementById('home-hero-submit-btn')?.addEventListener('click', () => window.loadView?.('submit'));

document.querySelectorAll('.quick-action-card[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
        const dest = btn.dataset.nav;
        if (dest) window.loadView?.(dest);
    });
});

document.getElementById('home-scholarship-card')?.addEventListener('click', (e) => {
    if (e.target.closest('#home-card-action-btn')) {
        const evalRes = evaluateSubmissionForTerm(window.currentStudentProfile, getCurrentTerm());
        window.loadView?.(evalRes.hasSubmittedForTerm ? 'status' : 'submit');
        return;
    }
    window.loadView?.('status');
});

document.getElementById('carousel-prev-btn')?.addEventListener('click', () => goToSlide(-1));
document.getElementById('carousel-next-btn')?.addEventListener('click', () => goToSlide(1));

document.getElementById('home-toggle-all-announcements')?.addEventListener('click', () => {
    showAllAnnouncements = !showAllAnnouncements;
    renderAnnouncements();
});

document.getElementById('home-refresh-btn')?.addEventListener('click', async () => {
    await window.refreshStudentProfile?.();
    await syncActiveTerm({ supabaseClient: sb, studentUid: window.currentStudentUid });
    renderStudentOverview();
    await Promise.all([loadBanners(), loadAnnouncements()]);
    window.showToast?.('Refreshed', 'Home dashboard is up to date.', 'success');
});

const onProfileUpdated = () => renderStudentOverview();
window.addEventListener('scholardoc:profile-updated', onProfileUpdated);

window.registerViewCleanup?.(() => {
    if (carouselTimer) {
        clearInterval(carouselTimer);
        carouselTimer = null;
    }
    if (announcementsChannel && sb) {
        try { sb.removeChannel(announcementsChannel); } catch (_) {}
        announcementsChannel = null;
    }
    window.removeEventListener('scholardoc:profile-updated', onProfileUpdated);
});

// ─── Init ───────────────────────────────────────────────────────────────────
renderStudentOverview();
renderWeeklyCalendar();
loadBanners();
loadAnnouncements();
subscribeAnnouncements();
