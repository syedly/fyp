// Admin AI assistant API (server: /api/admin-agent). The server checks role and permissions on every call.
import { aiJSON, apiJSON } from './api';

export const getProposal = (id) => apiJSON(`/admin-agent/proposals/${id}`);
export const confirmProposal = (id) => apiJSON(`/admin-agent/proposals/${id}/confirm`, { method: 'POST' });
export const cancelProposal = (id) => apiJSON(`/admin-agent/proposals/${id}/cancel`, { method: 'POST' });

export function listAudit({ action = '', status = '', limit = 50 } = {}) {
  const query = new URLSearchParams();
  if (action) query.set('action', action);
  if (status) query.set('status', status);
  query.set('limit', String(limit));
  return apiJSON(`/admin-agent/audit?${query}`);
}

export function listAllSchedules({ userId = '', status = '' } = {}) {
  const query = new URLSearchParams({ limit: '50' });
  if (userId) query.set('userId', userId);
  if (status) query.set('status', status);
  return apiJSON(`/admin-agent/schedules?${query}`);
}
export const createScheduleFor = (body) => apiJSON('/admin-agent/schedules', { method: 'POST', body: JSON.stringify({ operation: 'create', ...body }) });
export const changeSchedule = (id, body) => apiJSON(`/admin-agent/schedules/${id}`, { method: 'PATCH', body: JSON.stringify(body) });

export const searchPeople = (query) => apiJSON('/admin-agent/tools/search_users', { method: 'POST', body: JSON.stringify({ arguments: { query, limit: 8 } }) });

export const connectedAppsCatalog = () => apiJSON('/admin-agent/connected-apps/catalog');
export const testConnectedApp = (toolkit) => apiJSON(`/admin-agent/connected-apps/${toolkit}/test`, { method: 'POST' });
// Connecting and disconnecting go to the AI engine (Composio), as on the personal Connected Apps page.
export const listIntegrations = () => aiJSON('/integrations');
export const connectIntegration = (toolkit) => aiJSON(`/integrations/${toolkit}/connect`, { method: 'POST' });
export const disconnectIntegration = (toolkit, connectedAccountId) => aiJSON(`/integrations/${toolkit}`, {
  method: 'DELETE', body: JSON.stringify({ connectedAccountId }),
});
