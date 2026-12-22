// Examination module API (server: /api/exams).
import { apiJSON, apiDownload } from './api';

const qs = (p = {}) => {
  const e = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? `?${new URLSearchParams(e).toString()}` : '';
};
const json = (method, body) => ({ method, body: JSON.stringify(body) });

// Examination office
export const listExams = (p) => apiJSON(`/exams${qs(p)}`);
export const createExam = (b) => apiJSON('/exams', json('POST', b));
export const updateExam = (id, b) => apiJSON(`/exams/${id}`, json('PATCH', b));
export const deleteExam = (id) => apiJSON(`/exams/${id}`, { method: 'DELETE' });
export const examMarks = (id) => apiJSON(`/exams/${id}/marks`);
export const returnMarks = (id, remarks) => apiJSON(`/exams/${id}/return`, json('POST', { remarks }));
export const publishMarks = (id) => apiJSON(`/exams/${id}/publish`, { method: 'POST' });
export const resultsOverview = (p) => apiJSON(`/exams/results${qs(p)}`);
export const resultsPreview = (offeringId) => apiJSON(`/exams/results/${offeringId}`);
export const publishResults = (offeringId) => apiJSON(`/exams/results/${offeringId}/publish`, { method: 'POST' });
export const getGrading = () => apiJSON('/exams/grading');
export const saveGrading = (b) => apiJSON('/exams/grading', json('PUT', b));
export const searchTranscriptStudents = (search) => apiJSON(`/exams/transcripts/students${qs({ search })}`);
export const transcriptOf = (studentId) => apiJSON(`/exams/transcripts/${studentId}`);
export const downloadTranscriptOf = (studentId, name) => apiDownload(`/exams/transcripts/${studentId}/pdf`, `transcript-${name || 'student'}.pdf`);

// Teacher
export const teacherExams = () => apiJSON('/exams/teacher/list');
export const teacherMarks = (id) => apiJSON(`/exams/teacher/${id}/marks`);
export const saveTeacherMarks = (id, marks, submit = false) => apiJSON(`/exams/teacher/${id}/marks`, json('PUT', { marks, submit }));

// Student
export const studentSchedule = () => apiJSON('/exams/student/schedule');
export const studentResults = () => apiJSON('/exams/student/results');
export const myTranscript = () => apiJSON('/exams/student/transcript');
export const downloadMyTranscript = () => apiDownload('/exams/student/transcript/pdf', 'transcript.pdf');

export const EXAM_TYPES = ['Midterm', 'Final', 'Sessional', 'Quiz', 'Lab', 'Project', 'Viva'];
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const fmtNum = (n, d = 2) => (n == null ? '—' : Number(n).toFixed(d));
