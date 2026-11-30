// ScholarDoc Student Web — Notifications View
// Full Mobile App Parity (notifications_screen.dart):
// Orphan announcement pruning, admin-scope filtering, zero fake fallback notices,
// per-card Delete + Clear All with confirmation dialogs, Mark All Read, filter chips,
// and direct AnnouncementDetailDialog routing.

import {
    NotificationService,
    classifyNotificationCategory
} from '../services/notifications.js';
import {
    escapeHtml,
    formatDateTime,
    formatRelativeTime
} from '../services/profile_sync.js';

const uid = window.currentStudentUid;
let items = [];
let activeFilter = 'all';

async function loadNotifications() {
    if (!uid) return;
    try {
        items = await NotificationService.getNotifications(uid, { pruneOrphans: true });
    } catch (e) {
        console.warn('[notifications view]', e?.message || e);
        items = [];
    }
    renderNotifications();
}

function renderNotifications() {
    const listEl = document.getElementById('notifs-feed-list');
    const unreadPill = document.getElementById('notifs-unread-pill');
    const markAllBtn = document.getElementById('notifs-mark-all-btn');
    const clearAllBtn = document.getElementById('notifs-clear-all-btn');

    const unreadCount = items.filter((n) => !n.isRead).length;
    if (unreadPill) {
        unreadPill.textContent = `${unreadCount} Unread`;
        unreadPill.className = unreadCount > 0 ? 'badge badge-info' : 'badge badge-neutral';
    }
    if (markAllBtn) markAllBtn.disabled = unreadCount === 0;
    if (clearAllBtn) clearAllBtn.disabled = items.length === 0;

    if (!listEl) return;

    const filtered = items.filter((n) => {
        if (activeFilter === 'unread') return !n.isRead;
        if (activeFilter !== 'all') return classifyNotificationCategory(n) === activeFilter;
        return true;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `
            <div class="empty-state" style="padding:40px 16px;">
                <div class="empty-state-icon"><i data-lucide="bell-off"></i></div>
                <h3>${items.length === 0 ? 'You’re All Caught Up!' : 'No Matching Notifications'}</h3>
                <p>${items.length === 0
                    ? 'You have no notifications right now. Document updates, verification results, and announcements will appear here automatically.'
                    : 'Switch filter chips above to view other notifications.'}</p>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
        return;
    }

    const typeCfg = {
        success: { icon: 'check-circle', bg: 'rgba(16,185,129,0.13)', color: '#059669' },
        warning: { icon: 'alert-triangle', bg: 'rgba(245,158,11,0.14)', color: '#D97706' },
        error: { icon: 'x-circle', bg: 'rgba(239,68,68,0.13)', color: '#DC2626' },
        info: { icon: 'bell', bg: 'rgba(37,99,235,0.12)', color: '#2563EB' }
    };

    const catLabels = {
        documents: 'Documents',
        announcements: 'Announcement',
        account: 'Account'
    };

    listEl.innerHTML = filtered.map((n) => {
        const style = typeCfg[(n.type || 'info').toLowerCase()] || typeCfg.info;
        const cat = classifyNotificationCategory(n);
        const dt = formatDateTime(n.timestamp);
        const rel = formatRelativeTime(n.timestamp);
        return `
            <article class="notif-row-card" data-id="${escapeHtml(n.id)}"
                style="display:flex;align-items:flex-start;gap:14px;padding:15px 16px;border-radius:14px;border:1px solid ${n.isRead ? 'var(--border-color)' : 'rgba(37,99,235,0.35)'};background:${n.isRead ? 'var(--surface-color)' : 'rgba(37,99,235,0.045)'};cursor:pointer;transition:border-color 0.15s ease;">
                <div style="width:40px;height:40px;border-radius:11px;background:${style.bg};color:${style.color};display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <i data-lucide="${style.icon}" style="width:19px;height:19px;"></i>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                        <div style="display:flex;align-items:center;gap:8px;">
                            ${!n.isRead ? '<span class="unread-dot"></span>' : ''}
                            <strong style="font-size:14px;color:var(--text-primary);">${escapeHtml(n.title || 'Notification')}</strong>
                            <span class="badge badge-neutral">${escapeHtml(catLabels[cat] || 'Update')}</span>
                        </div>
                        <span style="font-size:11.5px;color:var(--text-secondary);">${escapeHtml(rel || dt.date)}</span>
                    </div>
                    <p style="margin:6px 0 8px 0;font-size:13px;color:var(--text-secondary);line-height:1.5;white-space:pre-wrap;">${escapeHtml(n.message || '')}</p>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                        <span style="font-size:11px;color:var(--text-secondary);">${escapeHtml(dt.full)}</span>
                        <div style="display:flex;align-items:center;gap:6px;">
                            ${!n.isRead ? `
                                <button type="button" class="btn btn-secondary btn-sm btn-mark-single" data-id="${escapeHtml(n.id)}">
                                    <i data-lucide="check"></i> Mark Read
                                </button>
                            ` : ''}
                            <button type="button" class="btn btn-danger-outline btn-sm btn-delete-single" data-id="${escapeHtml(n.id)}" title="Delete notification">
                                <i data-lucide="trash-2"></i> Delete
                            </button>
                        </div>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    // Wire row clicks & action buttons
    listEl.querySelectorAll('.notif-row-card').forEach((card) => {
        card.addEventListener('click', async (e) => {
            if (e.target.closest('button')) return;
            const id = card.dataset.id;
            const item = items.find((n) => String(n.id) === String(id));
            if (!item) return;
            if (!item.isRead) {
                try {
                    await NotificationService.markAsRead(item.id);
                    item.isRead = true;
                    renderNotifications();
                    await window.refreshNotifications?.();
                } catch (_) {}
            }
            await window.navigateFromNotification?.(item);
        });
    });

    listEl.querySelectorAll('.btn-mark-single').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            try {
                await NotificationService.markAsRead(id);
                const found = items.find((n) => String(n.id) === String(id));
                if (found) found.isRead = true;
                renderNotifications();
                await window.refreshNotifications?.();
            } catch (err) {
                window.showToast?.('Error', err.message, 'error');
            }
        });
    });

    listEl.querySelectorAll('.btn-delete-single').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            const ok = await window.openConfirmModal?.({
                title: 'Delete Notification',
                message: 'Are you sure you want to permanently remove this notification?',
                confirmText: 'Delete',
                danger: true
            });
            if (!ok) return;
            try {
                await NotificationService.deleteNotification(id);
                items = items.filter((n) => String(n.id) !== String(id));
                renderNotifications();
                await window.refreshNotifications?.();
                window.showToast?.('Deleted', 'Notification removed.', 'info');
            } catch (err) {
                window.showToast?.('Delete Failed', err.message, 'error');
            }
        });
    });

    if (window.lucide) window.lucide.createIcons();
}

// ─── Header Controls ────────────────────────────────────────────────────────
document.querySelectorAll('#notifs-filter-chips .filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
        document.querySelectorAll('#notifs-filter-chips .filter-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        activeFilter = chip.dataset.filter || 'all';
        renderNotifications();
    });
});

document.getElementById('notifs-mark-all-btn')?.addEventListener('click', async () => {
    if (!uid) return;
    try {
        await NotificationService.markAllAsRead(uid);
        items = items.map((n) => ({ ...n, isRead: true }));
        renderNotifications();
        await window.refreshNotifications?.();
        window.showToast?.('Marked Read', 'All notifications marked as read.', 'success');
    } catch (err) {
        window.showToast?.('Error', err.message, 'error');
    }
});

document.getElementById('notifs-clear-all-btn')?.addEventListener('click', async () => {
    if (!uid || items.length === 0) return;
    const ok = await window.openConfirmModal?.({
        title: 'Clear All Notices?',
        message: 'This will permanently delete all notifications in your inbox. This action cannot be undone.',
        confirmText: 'Clear All',
        danger: true
    });
    if (!ok) return;
    try {
        await NotificationService.clearAllNotifications(uid);
        items = [];
        renderNotifications();
        await window.refreshNotifications?.();
        window.showToast?.('Cleared', 'All notifications have been cleared.', 'info');
    } catch (err) {
        window.showToast?.('Clear Failed', err.message, 'error');
    }
});

document.getElementById('notifs-refresh-btn')?.addEventListener('click', async () => {
    await loadNotifications();
    await window.refreshNotifications?.();
    window.showToast?.('Refreshed', 'Notifications inbox synchronized.', 'success');
});

const onNotifsUpdated = (e) => {
    if (Array.isArray(e.detail)) {
        items = e.detail;
        renderNotifications();
    }
};
window.addEventListener('scholardoc:notifications-updated', onNotifsUpdated);
window.registerViewCleanup?.(() => {
    window.removeEventListener('scholardoc:notifications-updated', onNotifsUpdated);
});

// Init
loadNotifications();
