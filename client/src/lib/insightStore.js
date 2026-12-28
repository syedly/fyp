import { apiJSON } from './api';

/** Early warning (at-risk students), course feedback and the GPA planner. */
function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') sp.set(k, v); });
  const s = sp.toString();
  return s ? `?${s}` : '';
}
const send = (method, body) => ({ method, body: JSON.stringify(body || {}) });

export const RISK_LEVELS = ['High', 'Watch', 'OK'];
export const RISK_STYLE = { High: 'risk-high', Watch: 'risk-watch', OK: 'risk-ok' };
export const RISK_LABEL = { High: 'At risk', Watch: 'Watch', OK: 'On track' };
export const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);

// Early warning
export const myStanding = () => apiJSON('/watch/me');
export const teacherWatch = (p) => apiJSON(`/watch/teacher${qs(p)}`);
export const adminWatch = (p) => apiJSON(`/watch/admin${qs(p)}`);
export const sendWarnings = (offeringId, studentIds) => apiJSON('/watch/warnings', send('POST', { offeringId, studentIds }));

// Course feedback
export const myFeedback = () => apiJSON('/feedback/me');
export const submitFeedback = (b) => apiJSON('/feedback', send('POST', b));
export const teacherFeedback = () => apiJSON('/feedback/teacher');
export const adminFeedback = (p) => apiJSON(`/feedback/admin${qs(p)}`);
export const feedbackSettings = (b) => apiJSON('/feedback/settings', send('PATCH', b));
export const SCALE_TEXT = ['', 'Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

// GPA planner
export const gpaPlanner = () => apiJSON('/gpa/planner');
export const gpaWhatIf = (b) => apiJSON('/gpa/what-if', send('POST', b));
