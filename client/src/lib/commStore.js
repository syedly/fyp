/** API helpers for UMS Phase 5: notifications, announcements, messaging, course forum, applications. */
import { apiJSON, apiDownload } from './api';

const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
const qs = (p = {}) => {
  const s = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  return s ? `?${s}` : '';
};

// Notifications
export const notifications = (p) => apiJSON(`/notifications${qs(p)}`);
export const readNotification = (id) => apiJSON(`/notifications/${id}/read`, { method: 'POST' });
export const readAllNotifications = () => apiJSON('/notifications/read-all', { method: 'POST' });

// Announcements
export const announcementFeed = () => apiJSON('/announcements/feed');
export const manageAnnouncements = (p) => apiJSON(`/announcements/manage${qs(p)}`);
export const createAnnouncement = (b) => apiJSON('/announcements', json('POST', b));
export const updateAnnouncement = (id, b) => apiJSON(`/announcements/${id}`, json('PATCH', b));
export const deleteAnnouncement = (id) => apiJSON(`/announcements/${id}`, { method: 'DELETE' });

// Messaging
export const contacts = (q) => apiJSON(`/messages/contacts${qs({ q })}`);
export const conversations = (p) => apiJSON(`/messages/conversations${qs(p)}`);
export const unreadMessages = () => apiJSON('/messages/unread');
export const startConversation = (b) => apiJSON('/messages/conversations', json('POST', b));
export const conversation = (id) => apiJSON(`/messages/conversations/${id}`);
export const replyConversation = (id, body) => apiJSON(`/messages/conversations/${id}`, json('POST', { body }));
export const setConversationStatus = (id, status) => apiJSON(`/messages/conversations/${id}`, json('PATCH', { status }));

// Forum
export const forumThreads = (courseId) => apiJSON(`/courses/${courseId}/forum`);
export const createThread = (courseId, b) => apiJSON(`/courses/${courseId}/forum`, json('POST', b));
export const forumThread = (id) => apiJSON(`/forum/threads/${id}`);
export const replyThread = (id, body) => apiJSON(`/forum/threads/${id}/replies`, json('POST', { body }));
export const moderateThread = (id, b) => apiJSON(`/forum/threads/${id}`, json('PATCH', b));
export const deleteThread = (id) => apiJSON(`/forum/threads/${id}`, { method: 'DELETE' });
export const deletePost = (id) => apiJSON(`/forum/posts/${id}`, { method: 'DELETE' });

// Applications
export const myApplications = () => apiJSON('/applications/mine');
export const submitApplication = (b) => apiJSON('/applications', json('POST', b));
// Leave letter (spec v2 Phase 11)
export const leaveForm = () => apiJSON('/applications/leave/form');
export const submitLeave = (formData) => apiJSON('/applications/leave', { method: 'POST', body: formData });
export const downloadLeavePdf = (id, no) => apiDownload(`/applications/${id}/pdf`, `leave-${no || id}.pdf`);
export const downloadAttachment = (id, index, name) => apiDownload(`/applications/${id}/attachments/${index}`, name || 'attachment');
export const withdrawApplication = (id) => apiJSON(`/applications/${id}/withdraw`, { method: 'POST' });
export const officeApplications = (p) => apiJSON(`/applications/office${qs(p)}`);
export const decideApplication = (id, b) => apiJSON(`/applications/${id}`, json('PATCH', b));

export const OFFICES = ['Admission', 'Examination', 'Student Affairs', 'Coordination', 'Accounts', 'HR', 'Academic', 'Library', 'IT'];
export const APP_STATUS_STYLE = {
  Submitted: 'bg-sky-100 text-sky-800',
  InReview: 'bg-amber-100 text-amber-800',
  Approved: 'bg-emerald-100 text-emerald-800',
  Rejected: 'bg-red-100 text-red-800',
  Withdrawn: 'bg-gray-100 text-gray-600',
};
export const statusLabel = (s) => (s === 'InReview' ? 'In review' : s);
export const when = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const ago = (d) => {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' });
};
export const announcementDepartments = () => apiJSON('/announcements/departments');
