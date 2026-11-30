// ScholarDoc Student Web — Dashboard Controller
// Handles navigation, session management, notifications, theming

// ─── Supabase Initialization ───
const supabaseUrl = 'https://ywavesulvkqwpsejprxp.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3YXZlc3Vsdmtxd3BzZWpwcnhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyNTQ5NjcsImV4cCI6MjA5NjgzMDk2N30.2PdPn3Z88Hn0q_1AUlSFjv94wxKSvZaPa_fi2umKHbk';
// Storage configuration for Student Portal
const STUDENT_STORAGE_KEY = 'scholardoc_student_auth_token';

// Migrate legacy session if present and belongs to student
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
        try {
            return sessionStorage.getItem(key) || localStorage.getItem(key);
        } catch (_) {
            return null;
        }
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

// ─── Session Check ───
async function checkSession() {
    const { data: { session } } = await window.supabaseClient.auth.getSession();
    if (!session) {
        window.location.href = window.location.protocol === 'file:' ? '../admin_web/login.html' : '/login.html';
        return null;
    }
    return session;
}

// ─── DOM Elements ───
const appContent = document.getElementById('app-content');
const topbarTitle = document.getElementById('topbar-title'); // May be null now, handled safely
const topbarIcon = document.getElementById('topbar-icon');   // May be null now, handled safely
const navItems = document.querySelectorAll('.nav-item[data-view]');
const profilePill = document.getElementById('profile-pill');
const profileDropdown = document.getElementById('profile-dropdown');
const profileName = document.getElementById('profile-name');
const profileInitial = document.getElementById('profile-initial');
const profileAvatar = document.getElementById('profile-avatar');
const notificationBtn = document.getElementById('notification-btn');
const notificationCount = document.getElementById('notification-count');
const navNotifBadge = document.getElementById('nav-notif-badge');
const navNotifBadgeMobile = document.getElementById('nav-notif-badge-mobile');
const themeToggle = document.getElementById('theme-toggle');
const themeToggleMobile = document.getElementById('theme-toggle-mobile');
const dropdownThemeToggle = document.getElementById('dropdown-theme-toggle');
const dropdownLogoutBtn = document.getElementById('dropdown-logout-btn');
const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const sidebar = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');

// ─── View Routing Config ───
const viewTitles = {
    'home': 'Home',
    'status': 'Status Tracking',
    'submit': 'Submit Documents',
    'history': 'Submission History',
    'directory': 'Scholar Directory',
    'notifications': 'Notifications',
    'profile': 'My Profile',
};

const viewIcons = {
    'home': 'icon-home',
    'status': 'icon-clipboard-list',
    'submit': 'icon-upload-cloud',
    'history': 'icon-history',
    'directory': 'icon-users',
    'notifications': 'icon-bell',
    'profile': 'icon-user',
};

// ─── State ───
let currentViewName = 'home';
let currentScript = null;
let currentStudentProfile = null;
let shownNotificationIds = new Set();
let isInitialNotifLoad = true;
let notificationSubscription = null;

// ─── View Loader ───
async function loadView(viewName) {
    try {
        const response = await fetch(`views/${viewName}.html`);
        if (!response.ok) throw new Error('View not found');
        const html = await response.text();

        // Add content with a smooth fade-in
        appContent.style.opacity = '0';
        appContent.style.transform = 'translateY(8px)';
        appContent.style.transition = 'opacity 0.25s ease, transform 0.25s ease';

        setTimeout(() => {
            appContent.innerHTML = html;
            appContent.style.opacity = '1';
            appContent.style.transform = 'translateY(0)';
            if (window.lucide) {
                window.lucide.createIcons();
            }

            // Remove old script
            if (currentScript) {
                currentScript.remove();
            }

            // Load new JS module
            const script = document.createElement('script');
            script.type = 'module';
            script.src = `js/views/${viewName}.js?t=${Date.now()}`;
            document.body.appendChild(script);
            currentScript = script;
        }, 150);

        if (topbarTitle) {
            topbarTitle.textContent = viewTitles[viewName] || 'Dashboard';
        }

        if (topbarIcon) {
            topbarIcon.className = viewIcons[viewName] || 'icon-home';
        }

        currentViewName = viewName;

        // Update active nav items (desktop + mobile)
        navItems.forEach(item => {
            item.classList.toggle('active', item.dataset.view === viewName);
        });

        // Close mobile sidebar if open
        closeMobileSidebar();

    } catch (err) {
        console.error(`Error loading view ${viewName}:`, err);
        appContent.innerHTML = `
            <div class="empty-state">
                <i data-lucide="alert-triangle"></i>
                <h3>Unable to load page</h3>
                <p>${err.message}</p>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    }
}

// ─── Navigation Handlers ───
navItems.forEach(item => {
    item.addEventListener('click', (e) => {
        e.preventDefault();
        const view = item.dataset.view;
        if (view) loadView(view);
    });
});

// Dropdown nav items
profileDropdown?.querySelectorAll('.dropdown-item[data-view]').forEach(item => {
    item.addEventListener('click', () => {
        loadView(item.dataset.view);
        profileDropdown.classList.add('hidden');
    });
});

// ─── Profile Pill & Dropdown ───
profilePill?.addEventListener('click', (e) => {
    e.stopPropagation();
    profileDropdown?.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
    if (!profileDropdown?.contains(e.target) && !profilePill?.contains(e.target)) {
        profileDropdown?.classList.add('hidden');
    }
});

// ─── Notification Button ───
notificationBtn?.addEventListener('click', () => {
    loadView('notifications');
});

// ─── Logout ───
async function handleLogout() {
    try {
        const session = await window.supabaseClient.auth.getSession();
        const uid = session?.data?.session?.user?.id;
        if (uid) {
            try {
                await window.supabaseClient.from('presence').upsert({
                    uid: uid,
                    isOnline: false,
                    lastSeen: new Date().toISOString(),
                });
            } catch (_) { }
        }
        await window.supabaseClient.auth.signOut();
    } catch (_) { }
    try {
        localStorage.removeItem(STUDENT_STORAGE_KEY);
        sessionStorage.removeItem(STUDENT_STORAGE_KEY);
    } catch (_) {}
    window.location.href = window.location.protocol === 'file:' ? '../admin_web/login.html' : '/login.html';
}

dropdownLogoutBtn?.addEventListener('click', handleLogout);
document.getElementById('nav-logout-mobile')?.addEventListener('click', handleLogout);

// ─── Mobile Sidebar ───
function closeMobileSidebar() {
    sidebar?.classList.remove('open');
    sidebarOverlay?.classList.remove('open');
}

mobileMenuBtn?.addEventListener('click', () => {
    sidebar?.classList.toggle('open');
    sidebarOverlay?.classList.toggle('open');
});

sidebarOverlay?.addEventListener('click', closeMobileSidebar);

// ─── Theme Toggle ───
function updateThemeIcons(isDark) {
    const themeIcon = document.getElementById('theme-icon');
    if (themeIcon) {
        themeIcon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    }
    const mobileThemeIcon = themeToggleMobile?.querySelector('i');
    if (mobileThemeIcon) {
        mobileThemeIcon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    }
    const dropdownToggleIcon = dropdownThemeToggle?.querySelector('i');
    if (dropdownToggleIcon) {
        dropdownToggleIcon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    }
    if (window.lucide) {
        window.lucide.createIcons();
    }
}

// Initial theme icon sync
setTimeout(() => {
    const isDark = document.body.classList.contains('dark');
    updateThemeIcons(isDark);
}, 200);

function toggleTheme() {
    document.body.classList.toggle('dark');
    const isDark = document.body.classList.contains('dark');
    localStorage.setItem('scholardoc_theme', isDark ? 'dark' : 'light');
    updateThemeIcons(isDark);
}

themeToggle?.addEventListener('click', toggleTheme);
themeToggleMobile?.addEventListener('click', toggleTheme);
dropdownThemeToggle?.addEventListener('click', () => {
    toggleTheme();
    profileDropdown?.classList.add('hidden');
});

// ─── Hash Token & Session Initialization ───
async function initSessionFromHash() {
    if (window.location.hash && (window.location.hash.includes('access_token=') || window.location.hash.includes('student_id='))) {
        try {
            const hash = window.location.hash.substring(1);
            const params = new URLSearchParams(hash);
            const accessToken = params.get('access_token');
            const refreshToken = params.get('refresh_token');
            const studentId = params.get('student_id');

            if (accessToken && refreshToken) {
                await window.supabaseClient.auth.setSession({
                    access_token: decodeURIComponent(accessToken),
                    refresh_token: decodeURIComponent(refreshToken),
                });
            }
            if (studentId) {
                sessionStorage.setItem('scholardoc_student_id', decodeURIComponent(studentId));
            }
            // Clean up the URL hash without page reload
            history.replaceState(null, '', window.location.pathname);
        } catch (e) {
            console.error('Error setting session from URL hash:', e);
        }
    }
}

// ─── Session Check ───
async function checkSession() {
    try {
        const { data: { session } } = await window.supabaseClient.auth.getSession();
        return session;
    } catch (_) {
        return null;
    }
}

// ─── Load Profile Data ───
async function loadProfileData() {
    await initSessionFromHash();
    const session = await checkSession();
    const storedStudentId = sessionStorage.getItem('scholardoc_student_id') || localStorage.getItem('scholardoc_student_id');

    let studentRecord = null;
    let uid = session?.user?.id;

    // 1. Attempt lookup by authenticated user ID in student_grantees
    if (uid) {
        try {
            const { data, error } = await window.supabaseClient
                .from('student_grantees')
                .select('*')
                .eq('uid', uid)
                .limit(1);
            if (!error && data && data.length > 0) {
                studentRecord = data[0];
            }
        } catch (_) {}
    }

    // 2. Attempt lookup by student ID or email in student_grantees or school_students
    if (!studentRecord) {
        let queryTarget = storedStudentId;
        if (!queryTarget && session?.user?.email) {
            queryTarget = session.user.email
                .split('@')[0]
                .replace(/_(auth|r[0-9a-f]{6,})$/i, '');
        }
        if (queryTarget) {
            try {
                const { data } = await window.supabaseClient
                    .from('student_grantees')
                    .select('*')
                    .or(`student_no.eq.${queryTarget},studentId.eq.${queryTarget},email_address.eq.${session?.user?.email},email.eq.${session?.user?.email}`)
                    .limit(1);
                if (data && data.length > 0) {
                    studentRecord = data[0];
                    uid = studentRecord.uid;
                }
            } catch (_) {}
        }
    }

    // 3. Strict Check: If user is not found in student_grantees, deny access and sign out
    if (!studentRecord) {
        console.warn('Unauthorized access: User is not listed in student_grantees.');
        try {
            await window.supabaseClient.auth.signOut();
            localStorage.removeItem(STUDENT_STORAGE_KEY);
            sessionStorage.removeItem(STUDENT_STORAGE_KEY);
        } catch (_) {}
        alert('Access denied: Your account is not registered as an eligible student grantee in the scholarship database.');
        window.location.href = window.location.protocol === 'file:' ? '../admin_web/login.html' : '/login.html';
        return;
    }

    if (studentRecord) {
        // --- FIRST-LOGIN SECURITY GATE: Verify OTP completion (matches Mobile App AuthService.isFirstLoginRecordCompleted) ---
        // Under no circumstances allow access to the system until the OTP is successfully verified!
        const cleanStudentId = String(studentRecord.student_no || studentRecord.studentId || storedStudentId || '').trim();
        const docs = (studentRecord.documents && typeof studentRecord.documents === 'object') ? studentRecord.documents : null;
        const explicitlyReset = studentRecord.first_login_completed === false ||
            (docs !== null &&
                docs.first_login_completed === false &&
                docs.otp_verified_at == null &&
                docs.has_custom_password !== true);

        let isOtpCompleted = !explicitlyReset && (
            studentRecord.first_login_completed === true ||
            studentRecord.has_custom_password === true ||
            studentRecord.otp_verified_at != null ||
            (docs !== null && (
                docs.first_login_completed === true ||
                docs.has_custom_password === true ||
                docs.otp_verified_at != null
            ))
        );

        if (!isOtpCompleted && !explicitlyReset && cleanStudentId) {
            try {
                const statusRes = await fetch(`/api/auth/otp/status?studentId=${encodeURIComponent(cleanStudentId)}`);
                if (statusRes.ok) {
                    const statusData = await statusRes.json();
                    if (statusData.firstLoginCompleted) {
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
            window.location.href = '/login.html';
            return;
        }

        currentStudentProfile = studentRecord;
        window.currentStudentProfile = currentStudentProfile;
        window.currentStudentUid = uid || studentRecord.uid;

        // Update topbar profile
        const fullName = currentStudentProfile.fullName || 'Student';
        const firstName = fullName.split(' ')[0];
        if (profileName) profileName.textContent = firstName;
        if (profileInitial) profileInitial.textContent = firstName[0]?.toUpperCase() || 'S';

        // Profile picture
        const photoUrl = currentStudentProfile.profilePictureUrl;
        if (photoUrl && profileAvatar) {
            profileAvatar.innerHTML = `<img src="${photoUrl}" alt="Avatar">`;
        }
    }
}

// ─── Real-Time Notification Listener ───
async function setupNotificationListener() {
    const session = await window.supabaseClient.auth.getSession();
    const uid = session?.data?.session?.user?.id;
    if (!uid) return;

    // Initial fetch
    const { data: initialNotifs } = await window.supabaseClient
        .from('notifications')
        .select()
        .eq('studentId', uid)
        .order('timestamp', { ascending: false });

    if (initialNotifs) {
        updateNotificationBadge(initialNotifs);
        // Mark all current unread as "seen" to prevent startup spam
        initialNotifs.filter(n => !n.isRead).forEach(n => shownNotificationIds.add(n.id?.toString()));
        isInitialNotifLoad = false;
    }

    // Realtime subscription
    notificationSubscription = window.supabaseClient
        .channel('student-notifications')
        .on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: 'notifications',
            filter: `studentId=eq.${uid}`
        }, (payload) => {
            handleNotificationChange(payload, uid);
        })
        .subscribe();
}

async function handleNotificationChange(payload, uid) {
    // Re-fetch all notifications for count
    const { data } = await window.supabaseClient
        .from('notifications')
        .select()
        .eq('studentId', uid)
        .order('timestamp', { ascending: false });

    if (data) {
        updateNotificationBadge(data);

        // Show toast for new notifications
        if (!isInitialNotifLoad && payload.eventType === 'INSERT') {
            const newNotif = payload.new;
            if (newNotif && !shownNotificationIds.has(newNotif.id?.toString())) {
                shownNotificationIds.add(newNotif.id?.toString());
                showToast(
                    newNotif.title || 'Notification',
                    newNotif.message || '',
                    newNotif.type || 'info',
                    newNotif
                );
            }
        }
    }
}

function updateNotificationBadge(notifications) {
    const unreadCount = notifications.filter(n => !n.isRead).length;

    if (notificationCount) {
        notificationCount.textContent = unreadCount;
        notificationCount.classList.toggle('hidden', unreadCount === 0);
    }

    if (navNotifBadge) {
        navNotifBadge.textContent = unreadCount;
        navNotifBadge.classList.toggle('hidden', unreadCount === 0);
    }

    if (navNotifBadgeMobile) {
        navNotifBadgeMobile.textContent = unreadCount;
        navNotifBadgeMobile.classList.toggle('hidden', unreadCount === 0);
    }
}

// ─── Notification Target Resolver ───
function resolveNotificationTarget(item) {
    if (!item) return 'notifications';
    const text = `${item.title || ''} ${item.message || ''} ${item.type || ''}`.toLowerCase();
    if (item.announcementId || text.includes('announcement')) {
        return 'home';
    }
    if (text.includes('missing document') ||
        text.includes('missing requirements') ||
        text.includes('resubmission') ||
        text.includes('re-upload') ||
        text.includes('requires revision') ||
        text.includes('document submission') ||
        text.includes('upload document') ||
        text.includes('submit requirements')) {
        return 'submit';
    }
    if (text.includes('submitted successfully') ||
        text.includes('submission confirmed') ||
        text.includes('documents submitted') ||
        text.includes('submission history') ||
        text.includes('submitted documentary requirements')) {
        return 'history';
    }
    if (text.includes('sa verification') ||
        text.includes('sa number') ||
        text.includes('id validation') ||
        text.includes('school id') ||
        text.includes('status') ||
        text.includes('grantee') ||
        text.includes('approved') ||
        text.includes('rejected') ||
        text.includes('verified') ||
        text.includes('payout') ||
        text.includes('disbursement')) {
        return 'status';
    }
    if (text.includes('password') ||
        text.includes('security') ||
        text.includes('profile') ||
        text.includes('contact information')) {
        return 'profile';
    }
    return 'notifications';
}

// ─── Toast Helper ───
function showToast(title, message, type = 'info', notifData = null) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const iconMap = {
        'success': 'check-circle',
        'warning': 'alert-triangle',
        'error': 'x-circle',
        'info': 'bell-ring',
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.style.cursor = 'pointer';
    toast.innerHTML = `
        <div class="toast-icon">
            <i data-lucide="${iconMap[type] || 'bell-ring'}"></i>
        </div>
        <div class="toast-content">
            <div class="toast-title">${title}</div>
            <div class="toast-message">${message}</div>
        </div>
    `;

    toast.addEventListener('click', () => {
        toast.remove();
        const targetView = resolveNotificationTarget(notifData || { title, message, type });
        loadView(targetView);
    });

    container.appendChild(toast);
    if (window.lucide) window.lucide.createIcons();

    // Auto-dismiss after 5s
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 5000);
}

// Make globals available for views
window.loadView = loadView;
window.showToast = showToast;
window.resolveNotificationTarget = resolveNotificationTarget;

// ─── Initialize ───
(async () => {
    await loadProfileData();
    await setupNotificationListener();
    loadView('home');
})();
