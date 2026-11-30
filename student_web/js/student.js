// ScholarDoc Student Portal — Core Dashboard Controller (Admin Interface Style)
// Handles session security, first-login OTP enforcement, view lifecycle cleanup,
// active academic term sync, live Activity Center, Announcement Detail modal, and Realtime sync.

import {
    isFirstLoginRecordCompleted,
    isFirstLoginExplicitlyReset
} from './student_auth_helpers.js';
import {
    AcademicTermService,
    syncActiveTerm,
    getCurrentTerm,
    startRealtimeTermSync,
    stopRealtimeTermSync,
    onTermUpdated
} from './services/academic_term.js';
import {
    fetchStudentGranteeProfile,
    getStudentDisplayName,
    getStudentNumber,
    getStudentProfilePhoto,
    getStudentPersonalEmail,
    normalizeScholarshipName,
    parseFirstName,
    escapeHtml,
    formatRelativeTime,
    formatDateTime
} from './services/profile_sync.js';
import {
    NotificationService,
    isAdminScopedNotification,
    classifyNotificationCategory,
    resolveNotificationTarget
} from './services/notifications.js';

// ─── Supabase Client Initialization ─────────────────────────────────────────
const supabaseUrl = 'https://ywavesulvkqwpsejprxp.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3YXZlc3Vsdmtxd3BzZWpwcnhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyNTQ5NjcsImV4cCI6MjA5NjgzMDk2N30.2PdPn3Z88Hn0q_1AUlSFjv94wxKSvZaPa_fi2umKHbk';
const STUDENT_STORAGE_KEY = 'scholardoc_student_auth_token';

// Migrate legacy student session safely
try {
    if (!localStorage.getItem(STUDENT_STORAGE_KEY) && !sessionStorage.getItem(STUDENT_STORAGE_KEY)) {
        const legacy = localStorage.getItem('sb-ywavesulvkqwpsejprxp-auth-token');
        if (legacy) {
            const parsed = JSON.parse(legacy);
            const email = (parsed?.user?.email || '').toLowerCase();
            if (!email.includes('admin') && !email.includes('superadmin')) {
                localStorage.setItem(STUDENT_STORAGE_KEY, legacy);
                sessionStorage.setItem(STUDENT_STORAGE_KEY, legacy);
            }
        }
    }
} catch (_) {}

const studentStorage = {
    getItem: (key) => {
        try { return sessionStorage.getItem(key) || localStorage.getItem(key); }
        catch (_) { return null; }
    },
    setItem: (key, value) => {
        try { sessionStorage.setItem(key, value); } catch (_) {}
        try { localStorage.setItem(key, value); } catch (_) {}
    },
    removeItem: (key) => {
        try { sessionStorage.removeItem(key); } catch (_) {}
        try { localStorage.removeItem(key); } catch (_) {}
    }
};

window.supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey, {
    auth: {
        storageKey: STUDENT_STORAGE_KEY,
        storage: studentStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true
    }
});

// ─── View Metadata Registry (9 Views: Complete Mobile App Parity + Directory) ─
const VIEW_CONFIG = {
    home: { title: 'Home', icon: 'home' },
    status: { title: 'Verification Status', icon: 'clipboard-check' },
    submit: { title: 'Submit Documents', icon: 'upload-cloud' },
    history: { title: 'Submission History', icon: 'history' },
    directory: { title: 'Scholar Directory', icon: 'users' },
    notifications: { title: 'Notifications', icon: 'bell' },
    profile: { title: 'My Profile', icon: 'user' },
    change_password: { title: 'Change Password', icon: 'key-round' },
    activity_log: { title: 'Account Activity', icon: 'shield-check' }
};

// ─── DOM References ─────────────────────────────────────────────────────────
const appContent = document.getElementById('app-content');
const topbarTitle = document.getElementById('topbar-title');
const topbarIconWrap = document.getElementById('topbar-icon-wrap');
const topbarTermText = document.getElementById('topbar-term-text');
const syncStatusEl = document.getElementById('sync-status');
const syncBtn = document.getElementById('sync-btn');
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const themeIconWrap = document.getElementById('theme-icon-wrap');
const sidebar = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');
const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const navItems = document.querySelectorAll('.sidebar .nav-item[data-view]');

// Profile Pill & Dropdown
const profilePill = document.getElementById('profile-pill');
const profileDropdown = document.getElementById('profile-dropdown');
const profileNameEl = document.getElementById('profile-name');
const profileInitialEl = document.getElementById('profile-initial');
const profileAvatarEl = document.getElementById('profile-avatar');
const profileDropdownFullName = document.getElementById('profile-dropdown-fullname');
const profileDropdownMeta = document.getElementById('profile-dropdown-meta');
const profileDropdownEmail = document.getElementById('profile-dropdown-email');

// Activity Center Dropdown
const notificationBtn = document.getElementById('notification-btn');
const notificationDropdown = document.getElementById('notification-dropdown');
const bellBadge = document.getElementById('bell-badge');
const navNotifBadge = document.getElementById('nav-notif-badge');
const notifItemsContainer = document.getElementById('notification-items-container');
const filterUnreadOnlyEl = document.getElementById('filter-unread-only');
const activeFilterLabelEl = document.getElementById('activity-active-filter-label');
const lastSyncTimeEl = document.getElementById('activity-last-sync-time');

// ─── Runtime State ──────────────────────────────────────────────────────────
let currentViewName = 'home';
let currentScript = null;
let viewCleanupCallbacks = [];
let currentStudentProfile = null;
let allNotifications = [];
let activeNotifCategory = 'all';
let shownNotificationIds = new Set();
let isInitialNotifLoad = true;
let notificationChannel = null;
let profileChannel = null;
let activeModalNotification = null;

// ─── View Cleanup Registry ──────────────────────────────────────────────────
function registerViewCleanup(fn) {
    if (typeof fn === 'function') {
        viewCleanupCallbacks.push(fn);
    }
}

function runViewCleanups() {
    while (viewCleanupCallbacks.length > 0) {
        const fn = viewCleanupCallbacks.pop();
        try { fn(); } catch (e) { console.warn('[ViewCleanup]', e); }
    }
}

// ─── Login Redirect Helper ──────────────────────────────────────────────────
function redirectToLogin() {
    window.location.href = window.location.protocol === 'file:' ? '../login.html' : '/login.html';
}

// ─── Reusable Confirm Modal ─────────────────────────────────────────────────
let confirmResolve = null;

function openConfirmModal({ title = 'Confirm Action', message = '', confirmText = 'Confirm', danger = false } = {}) {
    const overlay = document.getElementById('confirm-action-modal');
    if (!overlay) return Promise.resolve(window.confirm(message || title));

    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const okBtn = document.getElementById('confirm-modal-ok-btn');

    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (okBtn) {
        okBtn.textContent = confirmText;
        okBtn.className = danger ? 'btn btn-danger btn-sm' : 'btn btn-primary btn-sm';
    }

    overlay.classList.add('open');
    if (window.lucide) window.lucide.createIcons();

    return new Promise((resolve) => {
        confirmResolve = resolve;
    });
}

function closeConfirmModal(result) {
    const overlay = document.getElementById('confirm-action-modal');
    overlay?.classList.remove('open');
    if (confirmResolve) {
        const res = confirmResolve;
        confirmResolve = null;
        res(Boolean(result));
    }
}

document.getElementById('confirm-modal-ok-btn')?.addEventListener('click', () => closeConfirmModal(true));
document.getElementById('confirm-modal-cancel-btn')?.addEventListener('click', () => closeConfirmModal(false));
document.getElementById('confirm-modal-close-btn')?.addEventListener('click', () => closeConfirmModal(false));
document.getElementById('confirm-action-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'confirm-action-modal') closeConfirmModal(false);
});

// ─── Announcement Detail Modal (Mobile App Parity) ──────────────────────────
function openAnnouncementDetail(ann) {
    const overlay = document.getElementById('announcement-detail-modal');
    if (!overlay || !ann) return;

    const rawType = String(ann.type || 'General');
    const lowerType = rawType.toLowerCase();
    const typePill = document.getElementById('ann-modal-type-badge');
    if (typePill) {
        typePill.textContent = rawType.toUpperCase();
        typePill.className = `ann-type-pill ${
            lowerType === 'deadline' ? 'type-deadline' : lowerType === 'update' ? 'type-update' : 'type-general'
        }`;
    }

    const titleEl = document.getElementById('ann-modal-title');
    if (titleEl) titleEl.textContent = ann.title || 'Official Announcement';

    const dt = formatDateTime(ann.createdAt || ann.created_at || ann.timestamp);
    const dateEl = document.getElementById('ann-modal-date');
    if (dateEl) {
        dateEl.innerHTML = `<i data-lucide="clock" style="width:12px;height:12px;"></i><span>Posted ${escapeHtml(dt.full)}</span>`;
    }

    // Parse `[Deadline: ...]` tag (matching Mobile App AnnouncementDetailDialog)
    const rawContent = String(ann.content || ann.message || '');
    const deadlineMatch = rawContent.match(/\[Deadline:\s*([^\]]+)\]/i);
    const deadlineBanner = document.getElementById('ann-modal-deadline-banner');
    const deadlineText = document.getElementById('ann-modal-deadline-text');
    let displayBody = rawContent;

    if (deadlineMatch) {
        if (deadlineText) deadlineText.textContent = deadlineMatch[1].trim();
        deadlineBanner?.classList.remove('hidden');
        displayBody = rawContent.replace(deadlineMatch[0], '').trim();
    } else if (ann.deadline) {
        if (deadlineText) deadlineText.textContent = String(ann.deadline);
        deadlineBanner?.classList.remove('hidden');
    } else {
        deadlineBanner?.classList.add('hidden');
    }

    const bodyEl = document.getElementById('ann-modal-body');
    if (bodyEl) bodyEl.textContent = displayBody || 'No additional details provided.';

    overlay.classList.add('open');
    if (window.lucide) window.lucide.createIcons();
}

function closeAnnouncementDetail() {
    document.getElementById('announcement-detail-modal')?.classList.remove('open');
}

document.getElementById('close-announcement-modal-btn')?.addEventListener('click', closeAnnouncementDetail);
document.getElementById('ann-modal-dismiss-btn')?.addEventListener('click', closeAnnouncementDetail);
document.getElementById('announcement-detail-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'announcement-detail-modal') closeAnnouncementDetail();
});

// ─── Activity Details Modal ─────────────────────────────────────────────────
function openActivityDetailsModal(item) {
    const overlay = document.getElementById('activity-details-modal');
    if (!overlay || !item) return;
    activeModalNotification = item;

    const cat = classifyNotificationCategory(item);
    const catLabels = { documents: 'Documents', announcements: 'Announcement', account: 'Account Security' };
    const badgeEl = document.getElementById('modal-activity-badge');
    const typeEl = document.getElementById('modal-activity-type-badge');
    const titleEl = document.getElementById('modal-activity-title');
    const msgEl = document.getElementById('modal-activity-message');
    const tsEl = document.getElementById('modal-activity-timestamp');
    const readBtn = document.getElementById('modal-mark-read-btn');

    if (badgeEl) badgeEl.textContent = catLabels[cat] || 'Update';
    if (typeEl) typeEl.textContent = item.isRead ? 'Read' : 'Unread';
    if (titleEl) titleEl.textContent = item.title || 'Notification';
    if (msgEl) msgEl.textContent = item.message || '';
    if (tsEl) tsEl.textContent = formatDateTime(item.timestamp).full;
    if (readBtn) readBtn.classList.toggle('hidden', Boolean(item.isRead));

    overlay.classList.add('open');
}

function closeActivityDetailsModal() {
    document.getElementById('activity-details-modal')?.classList.remove('open');
    activeModalNotification = null;
}

document.getElementById('close-activity-modal-btn')?.addEventListener('click', closeActivityDetailsModal);
document.getElementById('activity-details-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'activity-details-modal') closeActivityDetailsModal();
});
document.getElementById('modal-mark-read-btn')?.addEventListener('click', async () => {
    if (!activeModalNotification) return;
    try {
        await NotificationService.markAsRead(activeModalNotification.id);
        activeModalNotification.isRead = true;
        await refreshNotifications();
        closeActivityDetailsModal();
    } catch (_) {}
});
document.getElementById('modal-action-btn')?.addEventListener('click', async () => {
    const item = activeModalNotification;
    closeActivityDetailsModal();
    if (!item) return;
    if (!item.isRead) {
        NotificationService.markAsRead(item.id).then(() => refreshNotifications()).catch(() => {});
    }
    await navigateFromNotification(item);
});

// ─── Smart Notification Navigation (Mobile App Parity) ──────────────────────
async function navigateFromNotification(item) {
    const target = resolveNotificationTarget(item);
    if (target.announcementId) {
        try {
            const { data } = await window.supabaseClient
                .from('announcements')
                .select('*')
                .eq('id', target.announcementId)
                .limit(1);
            if (data && data.length > 0) {
                openAnnouncementDetail(data[0]);
                return;
            }
        } catch (_) {}
    }
    loadView(target.view || 'notifications');
}

// ─── View Loader with Proper Teardown ───────────────────────────────────────
async function loadView(viewName) {
    const targetView = VIEW_CONFIG[viewName] ? viewName : 'home';
    runViewCleanups();

    const cfg = VIEW_CONFIG[targetView];
    if (topbarTitle) topbarTitle.textContent = cfg.title;
    if (topbarIconWrap) {
        topbarIconWrap.innerHTML = `<i data-lucide="${cfg.icon}"></i>`;
    }

    currentViewName = targetView;
    navItems.forEach((item) => {
        item.classList.toggle('active', item.dataset.view === targetView);
    });
    closeMobileSidebar();
    profileDropdown?.classList.add('hidden');
    notificationDropdown?.classList.add('hidden');

    try {
        const response = await fetch(`views/${targetView}.html?v=6`);
        if (!response.ok) throw new Error(`View "${targetView}" could not be loaded (HTTP ${response.status}).`);
        const html = await response.text();

        appContent.style.opacity = '0';
        appContent.style.transform = 'translateY(6px)';
        appContent.style.transition = 'opacity 0.18s ease, transform 0.18s ease';

        setTimeout(() => {
            appContent.innerHTML = html;
            appContent.scrollTop = 0;
            appContent.style.opacity = '1';
            appContent.style.transform = 'translateY(0)';
            if (window.lucide) window.lucide.createIcons();

            if (currentScript) {
                currentScript.remove();
                currentScript = null;
            }
            const script = document.createElement('script');
            script.type = 'module';
            script.src = `js/views/${targetView}.js?v=5&t=${Date.now()}`;
            document.body.appendChild(script);
            currentScript = script;
        }, 120);
    } catch (err) {
        console.error(`[loadView:${targetView}]`, err);
        appContent.innerHTML = `
            <div class="empty-state card" style="max-width:520px;margin:40px auto;">
                <div class="empty-state-icon"><i data-lucide="alert-triangle"></i></div>
                <h3>Unable to load page</h3>
                <p>${escapeHtml(err.message)}</p>
                <button class="btn btn-primary btn-sm" onclick="window.loadView('home')">Back to Home</button>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    }
}

// ─── Sidebar & Topbar Event Bindings ────────────────────────────────────────
navItems.forEach((item) => {
    item.addEventListener('click', (e) => {
        e.preventDefault();
        const view = item.dataset.view;
        if (view) loadView(view);
    });
});

document.getElementById('sidebar-brand-home')?.addEventListener('click', () => loadView('home'));

profileDropdown?.querySelectorAll('.dropdown-item[data-view]').forEach((item) => {
    item.addEventListener('click', () => {
        const view = item.dataset.view;
        profileDropdown.classList.add('hidden');
        if (view) loadView(view);
    });
});

profilePill?.addEventListener('click', (e) => {
    e.stopPropagation();
    notificationDropdown?.classList.add('hidden');
    profileDropdown?.classList.toggle('hidden');
});

notificationBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    profileDropdown?.classList.add('hidden');
    const wasHidden = notificationDropdown?.classList.contains('hidden');
    notificationDropdown?.classList.toggle('hidden');
    if (wasHidden) {
        renderActivityCenter();
    }
});

document.addEventListener('click', (e) => {
    if (!profileDropdown?.contains(e.target) && !profilePill?.contains(e.target)) {
        profileDropdown?.classList.add('hidden');
    }
    if (!notificationDropdown?.contains(e.target) && !notificationBtn?.contains(e.target)) {
        notificationDropdown?.classList.add('hidden');
    }
});

document.getElementById('view-all-notifs-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    notificationDropdown?.classList.add('hidden');
    loadView('notifications');
});

document.getElementById('mark-all-read-btn')?.addEventListener('click', async () => {
    const uid = window.currentStudentUid;
    if (!uid) return;
    try {
        await NotificationService.markAllAsRead(uid);
        await refreshNotifications();
        showToast('All Read', 'All notifications marked as read.', 'success');
    } catch (e) {
        showToast('Error', e.message || 'Could not update notifications.', 'error');
    }
});

document.getElementById('refresh-notifs-btn')?.addEventListener('click', async () => {
    await refreshNotifications();
});

document.querySelectorAll('.activity-tabs-container .notif-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.activity-tabs-container .notif-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        activeNotifCategory = tab.dataset.category || 'all';
        const labels = {
            all: 'All Updates',
            documents: 'Document & Verification Updates',
            announcements: 'Announcements & Deadlines',
            account: 'Account & Security'
        };
        if (activeFilterLabelEl) activeFilterLabelEl.textContent = labels[activeNotifCategory] || 'All Updates';
        renderActivityCenter();
    });
});

filterUnreadOnlyEl?.addEventListener('change', () => renderActivityCenter());

// Mobile Drawer
function closeMobileSidebar() {
    sidebar?.classList.remove('open');
    sidebarOverlay?.classList.remove('open');
}
mobileMenuBtn?.addEventListener('click', () => {
    sidebar?.classList.toggle('open');
    sidebarOverlay?.classList.toggle('open');
});
sidebarOverlay?.addEventListener('click', closeMobileSidebar);

// ─── Theme Management ───────────────────────────────────────────────────────
function updateThemeUI(isDark) {
    if (themeIconWrap) {
        themeIconWrap.innerHTML = `<i data-lucide="${isDark ? 'sun' : 'moon'}"></i>`;
        if (window.lucide) window.lucide.createIcons();
    }
    window.dispatchEvent(new CustomEvent('scholardoc:theme-changed', { detail: { isDark } }));
}

function toggleTheme() {
    document.body.classList.toggle('dark');
    const isDark = document.body.classList.contains('dark');
    try { localStorage.setItem('scholardoc_theme', isDark ? 'dark' : 'light'); } catch (_) {}
    updateThemeUI(isDark);
}

themeToggleBtn?.addEventListener('click', toggleTheme);
updateThemeUI(document.body.classList.contains('dark'));

// ─── Logout Handler (Clears Both Storages + Confirmation) ───────────────────
async function handleStudentLogout({ skipConfirm = false } = {}) {
    if (!skipConfirm) {
        const confirmed = await openConfirmModal({
            title: 'Sign Out of ScholarDoc',
            message: 'Are you sure you want to sign out of your student portal session?',
            confirmText: 'Sign Out',
            danger: true
        });
        if (!confirmed) return;
    }

    runViewCleanups();
    stopRealtimeTermSync();
    if (notificationChannel) {
        try { window.supabaseClient.removeChannel(notificationChannel); } catch (_) {}
    }
    if (profileChannel) {
        try { window.supabaseClient.removeChannel(profileChannel); } catch (_) {}
    }

    try { await window.supabaseClient.auth.signOut(); } catch (_) {}
    try {
        localStorage.removeItem(STUDENT_STORAGE_KEY);
        sessionStorage.removeItem(STUDENT_STORAGE_KEY);
        localStorage.removeItem('scholardoc_student_id');
        sessionStorage.removeItem('scholardoc_student_id');
    } catch (_) {}

    redirectToLogin();
}

document.getElementById('dropdown-logout-btn')?.addEventListener('click', () => {
    profileDropdown?.classList.add('hidden');
    handleStudentLogout();
});
document.getElementById('sidebar-logout-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    handleStudentLogout();
});

// ─── Sync Button & Global Portal Refresh ────────────────────────────────────
function setSyncingState(isSyncing) {
    syncStatusEl?.classList.toggle('active', isSyncing);
    syncBtn?.classList.toggle('spinning', isSyncing);
}

async function syncStudentPortal({ reloadCurrentView = true } = {}) {
    setSyncingState(true);
    try {
        await refreshProfileFromDb();
        await syncActiveTerm({
            supabaseClient: window.supabaseClient,
            studentUid: window.currentStudentUid
        });
        updateTermPill();
        await refreshNotifications();
        if (reloadCurrentView) {
            await loadView(currentViewName);
        }
    } finally {
        setTimeout(() => setSyncingState(false), 300);
    }
}

syncBtn?.addEventListener('click', async () => {
    await syncStudentPortal({ reloadCurrentView: true });
    showToast('Portal Synced', 'Your scholarship data and active term are up to date.', 'success');
});

function updateTermPill() {
    const term = getCurrentTerm();
    if (topbarTermText) topbarTermText.textContent = term.displayString;
}

// ─── Session Initialization & First-Login Security Gate (Turn 1 Preserved) ──
async function initSessionFromHash() {
    if (window.location.hash && (window.location.hash.includes('access_token=') || window.location.hash.includes('student_id='))) {
        try {
            const params = new URLSearchParams(window.location.hash.substring(1));
            const accessToken = params.get('access_token');
            const refreshToken = params.get('refresh_token');
            const studentId = params.get('student_id');

            if (accessToken && refreshToken) {
                await window.supabaseClient.auth.setSession({
                    access_token: decodeURIComponent(accessToken),
                    refresh_token: decodeURIComponent(refreshToken)
                });
            }
            if (studentId) {
                sessionStorage.setItem('scholardoc_student_id', decodeURIComponent(studentId));
            }
            history.replaceState(null, '', window.location.pathname);
        } catch (e) {
            console.error('[initSessionFromHash]', e);
        }
    }
}

async function getActiveSession() {
    try {
        const { data: { session } } = await window.supabaseClient.auth.getSession();
        return session;
    } catch (_) {
        return null;
    }
}

function applyProfileToHeader(record) {
    if (!record) return;
    currentStudentProfile = record;
    window.currentStudentProfile = record;

    const fullName = getStudentDisplayName(record);
    const firstName = parseFirstName(fullName);
    const studentNo = getStudentNumber(record);
    const scholarship = normalizeScholarshipName(record.scholarship_name || record.scholarshipName);
    const email = getStudentPersonalEmail(record) || (studentNo ? `${studentNo}@scholardoc.com` : '—');
    const photoUrl = getStudentProfilePhoto(record);

    if (profileNameEl) profileNameEl.textContent = firstName;
    if (profileDropdownFullName) profileDropdownFullName.textContent = fullName;
    if (profileDropdownMeta) profileDropdownMeta.textContent = studentNo ? `${studentNo} • ${scholarship}` : scholarship;
    if (profileDropdownEmail) profileDropdownEmail.textContent = email;

    if (profileAvatarEl) {
        if (photoUrl) {
            profileAvatarEl.innerHTML = `<img src="${escapeHtml(photoUrl)}" alt="Avatar">`;
        } else {
            profileAvatarEl.innerHTML = `<span id="profile-initial">${escapeHtml(firstName.charAt(0).toUpperCase() || 'S')}</span>`;
        }
    }
}

async function refreshProfileFromDb() {
    const session = await getActiveSession();
    const uid = session?.user?.id || window.currentStudentUid;
    const storedStudentId = sessionStorage.getItem('scholardoc_student_id') || localStorage.getItem('scholardoc_student_id');
    let queryTarget = storedStudentId;
    if (!queryTarget && session?.user?.email) {
        queryTarget = session.user.email.split('@')[0].replace(/_(auth|r[0-9a-f]{6,})$/i, '');
    }
    const fresh = await fetchStudentGranteeProfile(window.supabaseClient, {
        uid,
        studentId: queryTarget,
        email: session?.user?.email
    });
    if (fresh) {
        window.currentStudentUid = uid || fresh.uid;
        applyProfileToHeader(fresh);
    }
    return fresh;
}

/**
 * Authenticates student, verifies grantee eligibility and Turn 1 first-login OTP completion.
 * Returns `true` when access is granted, `false` when redirected (prevents IIFE fallthrough).
 */
async function loadProfileAndAuthorize() {
    await initSessionFromHash();
    const session = await getActiveSession();
    const storedStudentId = sessionStorage.getItem('scholardoc_student_id') || localStorage.getItem('scholardoc_student_id');

    if (!session && !storedStudentId) {
        redirectToLogin();
        return false;
    }

    let queryTarget = storedStudentId;
    if (!queryTarget && session?.user?.email) {
        queryTarget = session.user.email
            .split('@')[0]
            .replace(/_(auth|r[0-9a-f]{6,})$/i, '');
    }

    const studentRecord = await fetchStudentGranteeProfile(window.supabaseClient, {
        uid: session?.user?.id,
        studentId: queryTarget,
        email: session?.user?.email
    });

    if (!studentRecord) {
        console.warn('Unauthorized access: User is not listed in student_grantees.');
        try {
            await window.supabaseClient.auth.signOut();
            localStorage.removeItem(STUDENT_STORAGE_KEY);
            sessionStorage.removeItem(STUDENT_STORAGE_KEY);
        } catch (_) {}
        alert('Access denied: Your account is not registered as an eligible student grantee in the scholarship database.');
        redirectToLogin();
        return false;
    }

    // FIRST-LOGIN SECURITY GATE (preserves Turn 1 parity with AuthService.isFirstLoginRecordCompleted)
    const cleanStudentId = getStudentNumber(studentRecord) || String(storedStudentId || '').trim();
    const explicitlyReset = isFirstLoginExplicitlyReset(studentRecord);
    let isOtpCompleted = isFirstLoginRecordCompleted(studentRecord);

    if (!isOtpCompleted && !explicitlyReset && cleanStudentId) {
        try {
            const statusRes = await fetch(`/api/auth/otp/status?studentId=${encodeURIComponent(cleanStudentId)}`);
            if (statusRes.ok) {
                const statusData = await statusRes.json();
                if (statusData?.firstLoginCompleted) {
                    isOtpCompleted = true;
                }
            }
        } catch (_) {}
    }

    if (!isOtpCompleted) {
        console.warn('Unauthorized access blocked: Student has not completed first-login SMS OTP verification.');
        try {
            await window.supabaseClient.auth.signOut();
            localStorage.removeItem(STUDENT_STORAGE_KEY);
            sessionStorage.removeItem(STUDENT_STORAGE_KEY);
        } catch (_) {}
        alert('Security Verification Required: You must complete the SMS OTP verification sent to your registered mobile number before accessing the portal.');
        redirectToLogin();
        return false;
    }

    window.currentStudentUid = session?.user?.id || studentRecord.uid;
    applyProfileToHeader(studentRecord);
    return true;
}

// ─── Real-Time Notifications & Activity Center ──────────────────────────────
function updateNotificationCounts() {
    const unreadAll = allNotifications.filter((n) => !n.isRead).length;
    const docsCount = allNotifications.filter((n) => classifyNotificationCategory(n) === 'documents').length;
    const annCount = allNotifications.filter((n) => classifyNotificationCategory(n) === 'announcements').length;
    const accCount = allNotifications.filter((n) => classifyNotificationCategory(n) === 'account').length;

    if (bellBadge) {
        bellBadge.textContent = unreadAll > 99 ? '99+' : String(unreadAll);
        bellBadge.classList.toggle('hidden', unreadAll === 0);
    }
    if (navNotifBadge) {
        navNotifBadge.textContent = unreadAll > 99 ? '99+' : String(unreadAll);
        navNotifBadge.classList.toggle('hidden', unreadAll === 0);
    }

    const setEl = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
    };
    setEl('count-all', allNotifications.length);
    setEl('count-documents', docsCount);
    setEl('count-announcements', annCount);
    setEl('count-account', accCount);
    if (lastSyncTimeEl) {
        lastSyncTimeEl.textContent = `Synced ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
    }
}

function renderActivityCenter() {
    if (!notifItemsContainer) return;
    const unreadOnly = Boolean(filterUnreadOnlyEl?.checked);
    const filtered = allNotifications.filter((n) => {
        if (unreadOnly && n.isRead) return false;
        if (activeNotifCategory !== 'all' && classifyNotificationCategory(n) !== activeNotifCategory) return false;
        return true;
    });

    if (filtered.length === 0) {
        notifItemsContainer.innerHTML = `
            <div class="activity-empty-mini">
                ${unreadOnly ? 'No unread notifications in this category.' : 'No notifications yet.'}
            </div>
        `;
        return;
    }

    const iconCfg = {
        success: { icon: 'check-circle', bg: 'rgba(16,185,129,0.13)', color: '#059669' },
        warning: { icon: 'alert-triangle', bg: 'rgba(245,158,11,0.14)', color: '#D97706' },
        error: { icon: 'x-circle', bg: 'rgba(239,68,68,0.13)', color: '#DC2626' },
        info: { icon: 'bell', bg: 'rgba(37,99,235,0.12)', color: '#2563EB' }
    };

    notifItemsContainer.innerHTML = filtered.slice(0, 25).map((n) => {
        const typeKey = (n.type || 'info').toLowerCase();
        const style = iconCfg[typeKey] || iconCfg.info;
        return `
            <div class="activity-item ${n.isRead ? '' : 'unread'}" data-notif-id="${escapeHtml(n.id)}">
                <div class="activity-item-icon" style="background:${style.bg};color:${style.color};">
                    <i data-lucide="${style.icon}"></i>
                </div>
                <div class="activity-item-body">
                    <div class="activity-item-title">
                        ${!n.isRead ? '<span class="unread-dot"></span>' : ''}
                        <span>${escapeHtml(n.title || 'Notification')}</span>
                    </div>
                    <p class="activity-item-msg">${escapeHtml(n.message || '')}</p>
                    <div class="activity-item-meta">
                        <span>${escapeHtml(formatRelativeTime(n.timestamp))}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    notifItemsContainer.querySelectorAll('.activity-item').forEach((el) => {
        el.addEventListener('click', () => {
            const id = el.dataset.notifId;
            const item = allNotifications.find((n) => String(n.id) === String(id));
            notificationDropdown?.classList.add('hidden');
            if (item) openActivityDetailsModal(item);
        });
    });

    if (window.lucide) window.lucide.createIcons();
}

async function refreshNotifications() {
    const uid = window.currentStudentUid;
    if (!uid) return [];
    try {
        allNotifications = await NotificationService.getNotifications(uid, { pruneOrphans: true });
        updateNotificationCounts();
        renderActivityCenter();
        window.dispatchEvent(new CustomEvent('scholardoc:notifications-updated', { detail: allNotifications }));
        return allNotifications;
    } catch (e) {
        console.warn('[refreshNotifications]', e?.message || e);
        return [];
    }
}

function showDesktopPushPopup(notif) {
    const container = document.getElementById('desktop-notifications-container');
    if (!container || !notif) return;
    const type = (notif.type || 'info').toLowerCase();
    const card = document.createElement('div');
    card.className = `desktop-notif-card type-${type}`;
    card.innerHTML = `
        <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:700;color:var(--text-primary);">${escapeHtml(notif.title || 'New Notification')}</div>
            <div style="font-size:11.5px;color:var(--text-secondary);margin-top:3px;line-height:1.4;">${escapeHtml(notif.message || '')}</div>
        </div>
        <button type="button" class="modal-close-x" style="align-self:flex-start;font-size:13px;" aria-label="Dismiss">✕</button>
    `;
    card.addEventListener('click', (e) => {
        if (e.target.closest('button')) {
            card.remove();
            return;
        }
        card.remove();
        navigateFromNotification(notif);
    });
    container.appendChild(card);
    setTimeout(() => {
        card.style.opacity = '0';
        card.style.transition = 'opacity 0.25s ease';
        setTimeout(() => card.remove(), 260);
    }, 6500);
}

async function setupRealtimeSubscriptions() {
    const uid = window.currentStudentUid;
    if (!uid) return;

    const initial = await refreshNotifications();
    initial.filter((n) => !n.isRead).forEach((n) => shownNotificationIds.add(String(n.id)));
    isInitialNotifLoad = false;

    notificationChannel = NotificationService.subscribeToNotifications(uid, async (payload) => {
        await refreshNotifications();
        if (!isInitialNotifLoad && payload?.eventType === 'INSERT' && payload.new) {
            const n = payload.new;
            if (!isAdminScopedNotification(n) && !shownNotificationIds.has(String(n.id))) {
                shownNotificationIds.add(String(n.id));
                showDesktopPushPopup(n);
            }
        }
    }, 'shell');

    // Live student_grantees profile watcher (keeps header avatar/name/status synced across devices)
    profileChannel = window.supabaseClient
        .channel(`student-profile-${uid}`)
        .on('postgres_changes', {
            event: 'UPDATE',
            schema: 'public',
            table: 'student_grantees',
            filter: `uid=eq.${uid}`
        }, (payload) => {
            if (payload?.new) {
                applyProfileToHeader({ ...currentStudentProfile, ...payload.new });
                window.dispatchEvent(new CustomEvent('scholardoc:profile-updated', { detail: window.currentStudentProfile }));
            }
        })
        .subscribe();
}

// ─── Toast Helper (XSS-Safe) ────────────────────────────────────────────────
function showToast(title, message = '', type = 'info', notifData = null) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const iconMap = {
        success: 'check-circle',
        warning: 'alert-triangle',
        error: 'x-circle',
        info: 'bell-ring'
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.style.cursor = notifData ? 'pointer' : 'default';
    toast.innerHTML = `
        <div class="toast-icon"><i data-lucide="${iconMap[type] || 'bell-ring'}" style="width:18px;height:18px;"></i></div>
        <div class="toast-content">
            <div class="toast-title">${escapeHtml(title)}</div>
            ${message ? `<div class="toast-message">${escapeHtml(message)}</div>` : ''}
        </div>
    `;

    if (notifData) {
        toast.addEventListener('click', () => {
            toast.remove();
            navigateFromNotification(notifData);
        });
    }

    container.appendChild(toast);
    if (window.lucide) window.lucide.createIcons();

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(40px)';
        toast.style.transition = 'all 0.25s ease';
        setTimeout(() => toast.remove(), 260);
    }, 4800);
}

// ─── Expose Clean Globals for Views ─────────────────────────────────────────
window.loadView = loadView;
window.showToast = showToast;
window.registerViewCleanup = registerViewCleanup;
window.openAnnouncementDetail = openAnnouncementDetail;
window.openConfirmModal = openConfirmModal;
window.handleStudentLogout = handleStudentLogout;
window.navigateFromNotification = navigateFromNotification;
window.resolveNotificationTarget = resolveNotificationTarget;
window.syncStudentPortal = syncStudentPortal;
window.refreshStudentProfile = refreshProfileFromDb;
window.refreshNotifications = refreshNotifications;
window.toggleStudentTheme = toggleTheme;
window.AcademicTermService = AcademicTermService;

// ─── Bootstrap Portal ───────────────────────────────────────────────────────
(async () => {
    const authorized = await loadProfileAndAuthorize();
    if (!authorized) return; // Stop immediately on redirect!

    await syncActiveTerm({
        supabaseClient: window.supabaseClient,
        studentUid: window.currentStudentUid
    });
    updateTermPill();
    startRealtimeTermSync({ supabaseClient: window.supabaseClient });
    onTermUpdated((newTerm) => {
        updateTermPill();
        showToast(
            'Submission Period Updated',
            `Required submission period is now ${newTerm.displayString}.`,
            'info'
        );
    });
    await setupRealtimeSubscriptions();
    loadView('home');
})();
