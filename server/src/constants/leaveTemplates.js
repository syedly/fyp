/**
 * Leave application templates (spec v2 Phase 11). The student picks one; its letter text is filled with their
 * details and stays editable before submitting. Placeholders: {reason} {from} {to} {days} {name} {program}
 * {semester} {registrationNo}.
 */
const LEAVE_TEMPLATES = [
  {
    key: 'medical',
    title: 'Medical leave',
    description: 'Illness or a medical appointment. Attach a medical certificate if you have one.',
    leaveType: 'Sick',
    subject: 'Application for medical leave',
    attachmentHint: 'Medical certificate or doctor\'s prescription',
    body: 'With due respect, I state that I have been unwell ({reason}) and the doctor has advised me to rest. I am therefore unable to attend my classes from {from} to {to} ({days} day(s)).\n\nI request you to kindly grant me leave for this period. The supporting medical document is attached for your reference. I will cover the missed lectures and work.',
  },
  {
    key: 'family',
    title: 'Family event / marriage ceremony',
    description: 'A wedding or another important family occasion.',
    leaveType: 'Marriage ceremony',
    subject: 'Application for leave to attend a family event',
    attachmentHint: 'Invitation card (optional)',
    body: 'With due respect, I state that I have to attend a family event ({reason}). For this reason I will not be able to attend my classes from {from} to {to} ({days} day(s)).\n\nI request you to kindly grant me leave for these days. I will make up for the missed lectures and complete any pending work.',
  },
  {
    key: 'bereavement',
    title: 'Bereavement',
    description: 'The death of a relative.',
    leaveType: 'Bereavement',
    subject: 'Application for bereavement leave',
    attachmentHint: '',
    body: 'With due respect, I state that I have suffered a loss in my family ({reason}). I will be unable to attend my classes from {from} to {to} ({days} day(s)).\n\nI request you to kindly grant me leave for this period.',
  },
  {
    key: 'emergency',
    title: 'Urgent / emergency',
    description: 'An unexpected urgent situation.',
    leaveType: 'Emergency',
    subject: 'Application for emergency leave',
    attachmentHint: 'Any supporting document (optional)',
    body: 'With due respect, I state that due to an emergency ({reason}) I could not attend / will not be able to attend my classes from {from} to {to} ({days} day(s)).\n\nI request you to kindly grant me leave for this period.',
  },
  {
    key: 'personal',
    title: 'Personal / general',
    description: 'Any other reason. Write your own letter.',
    leaveType: 'Personal',
    subject: 'Application for leave',
    attachmentHint: '',
    body: 'With due respect, I state that {reason}. I will therefore not be able to attend my classes from {from} to {to} ({days} day(s)).\n\nI request you to kindly grant me leave for this period.',
  },
];

const templateOf = (key) => LEAVE_TEMPLATES.find((t) => t.key === key) || null;

module.exports = { LEAVE_TEMPLATES, templateOf, MAX_LEAVE_FILES: 3, MAX_LEAVE_FILE_MB: 5, LEAVE_FILE_EXTS: ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx'], MAX_LEAVE_DAYS: 60 };
