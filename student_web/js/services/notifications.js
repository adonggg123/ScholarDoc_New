// ScholarDoc Student Web — Notification Service
// Mirrors lib/services/notification_service.dart & push_notification_service.dart

/**
 * Excludes admin/superadmin-scoped records that should never appear in a student's inbox.
 */
export function isAdminScopedNotification(n) {
    if (!n || typeof n !== 'object') return true;
    const sid = String(n.studentId || '').trim().toLowerCase();
    if (sid === 'admin' || sid === 'superadmin') return true;
    const type = String(n.type || '').trim().toLowerCase();
    if (type === 'admin_activity') return true;
    const title = String(n.title || '');
    if (
        title.startsWith('New Submission:') ||
        title.startsWith('Record Update:') ||
        title.startsWith('Status Change:')
    ) {
        return true;
    }
    return false;
}

/**
 * Classifies a student notification into UI categories for the Admin-style Activity Center.
 */
export function classifyNotificationCategory(n) {
    const text = `${n?.title || ''} ${n?.message || ''} ${n?.type || ''}`.toLowerCase();
    if (n?.announcementId || text.includes('announcement') || text.includes('deadline')) {
        return 'announcements';
    }
    if (
        text.includes('password') ||
        text.includes('security') ||
        text.includes('profile') ||
        text.includes('contact') ||
        text.includes('activity')
    ) {
        return 'account';
    }
    return 'documents';
}

/**
 * Maps a notification to its target Student Web view (matches PushNotificationService.navigateFromNotification).
 */
export function resolveNotificationTarget(item) {
    if (!item) return { view: 'notifications' };
    const text = `${item.title || ''} ${item.message || ''} ${item.type || ''}`.toLowerCase();

    if (item.announcementId) {
        return { view: 'home', announcementId: item.announcementId };
    }
    if (text.includes('announcement')) {
        return { view: 'home' };
    }
    if (
        text.includes('password') ||
        text.includes('otp verified') ||
        text.includes('password updated')
    ) {
        return { view: 'change_password' };
    }
    if (text.includes('activity log') || text.includes('login alert') || text.includes('security alert')) {
        return { view: 'activity_log' };
    }
    if (
        text.includes('missing document') ||
        text.includes('missing requirements') ||
        text.includes('resubmission') ||
        text.includes('re-upload') ||
        text.includes('requires revision') ||
        text.includes('needs correction') ||
        text.includes('action required') ||
        text.includes('document submission') ||
        text.includes('upload document') ||
        text.includes('submit requirements')
    ) {
        return { view: 'submit' };
    }
    if (
        text.includes('submitted successfully') ||
        text.includes('submission confirmed') ||
        text.includes('documents submitted') ||
        text.includes('submission history') ||
        text.includes('submitted documentary requirements')
    ) {
        return { view: 'history' };
    }
    if (
        text.includes('sa verification') ||
        text.includes('sa number') ||
        text.includes('id validation') ||
        text.includes('school id') ||
        text.includes('status') ||
        text.includes('grantee') ||
        text.includes('approved') ||
        text.includes('rejected') ||
        text.includes('verified') ||
        text.includes('payout') ||
        text.includes('disbursement')
    ) {
        return { view: 'status' };
    }
    if (
        text.includes('profile') ||
        text.includes('contact information') ||
        text.includes('security')
    ) {
        return { view: 'profile' };
    }
    return { view: 'notifications' };
}

export const NotificationService = {
    getClient() {
        return window.supabaseClient;
    },

    isAdminScopedNotification,
    classifyNotificationCategory,
    resolveNotificationTarget,

    /**
     * Fetches student notifications, filters out admin-scoped entries,
     * and optionally prunes orphaned announcement notifications (matching Mobile App).
     */
    async getNotifications(studentUid, { pruneOrphans = true } = {}) {
        const sb = this.getClient();
        if (!sb || !studentUid) return [];

        const { data, error } = await sb
            .from('notifications')
            .select('*')
            .eq('studentId', studentUid)
            .order('timestamp', { ascending: false });
        if (error) throw error;

        let list = (data || []).filter((n) => !isAdminScopedNotification(n));

        if (pruneOrphans && list.some((n) => n.announcementId)) {
            try {
                const { data: activeAnns } = await sb
                    .from('announcements')
                    .select('id')
                    .eq('isActive', true);
                if (Array.isArray(activeAnns)) {
                    const activeIds = new Set(activeAnns.map((a) => String(a.id)));
                    const orphanIds = list
                        .filter((n) => n.announcementId && !activeIds.has(String(n.announcementId)))
                        .map((n) => n.id);
                    if (orphanIds.length > 0) {
                        list = list.filter((n) => !orphanIds.includes(n.id));
                        sb.from('notifications').delete().in('id', orphanIds).then(() => {}).catch(() => {});
                    }
                }
            } catch (_) {}
        }

        return list;
    },

    async markAsRead(notificationId) {
        const sb = this.getClient();
        if (!sb || !notificationId) return;
        const { error } = await sb
            .from('notifications')
            .update({ isRead: true })
            .eq('id', notificationId);
        if (error) throw error;
    },

    async markAllAsRead(studentUid) {
        const sb = this.getClient();
        if (!sb || !studentUid) return;
        const { error } = await sb
            .from('notifications')
            .update({ isRead: true })
            .eq('studentId', studentUid)
            .eq('isRead', false);
        if (error) throw error;
    },

    async deleteNotification(notificationId) {
        const sb = this.getClient();
        if (!sb || !notificationId) return;
        const { error } = await sb
            .from('notifications')
            .delete()
            .eq('id', notificationId);
        if (error) throw error;
    },

    async clearAllNotifications(studentUid) {
        const sb = this.getClient();
        if (!sb || !studentUid) return;
        const { error } = await sb
            .from('notifications')
            .delete()
            .eq('studentId', studentUid);
        if (error) throw error;
    },

    /**
     * Inserts a notification row into Supabase `notifications`.
     */
    async sendNotification({ studentId, title, message, type = 'info', announcementId = null }) {
        const sb = this.getClient();
        if (!sb || !studentId) return;
        const payload = {
            studentId,
            title,
            message,
            type,
            isRead: false,
            timestamp: new Date().toISOString()
        };
        if (announcementId) payload.announcementId = announcementId;
        const { error } = await sb.from('notifications').insert(payload);
        if (error) console.warn('[NotificationService.sendNotification]', error.message);
    },

    /**
     * Best-effort SMS mirror matching Mobile App `/api/sms/send`.
     */
    async sendStudentSms({ studentId, uid, studentNo, phone, eventType, title, message }) {
        try {
            await fetch('/api/sms/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    studentId: studentId || studentNo || uid,
                    uid: uid || studentId,
                    studentNo: studentNo || studentId,
                    phone,
                    eventType: eventType || 'custom',
                    title: title || '',
                    message: message || ''
                })
            });
        } catch (_) {}
    },

    subscribeToNotifications(studentUid, callback, channelSuffix = '') {
        const sb = this.getClient();
        if (!sb || !studentUid) return null;
        return sb
            .channel(`notif-${studentUid}${channelSuffix ? `-${channelSuffix}` : ''}`)
            .on('postgres_changes', {
                event: '*',
                schema: 'public',
                table: 'notifications',
                filter: `studentId=eq.${studentUid}`
            }, callback)
            .subscribe();
    }
};

window.NotificationService = NotificationService;
export default NotificationService;
