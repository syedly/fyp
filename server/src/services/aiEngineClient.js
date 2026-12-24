const axios = require('axios');
const { loadUserAISettings } = require('./userAIProfile');

const AI_ENGINE_URL = process.env.AI_ENGINE_URL || 'http://localhost:8000';
// Must stay longer than the ai-engine's GEMINI_TOTAL_TIMEOUT_SECONDS (240 s) plus text extraction.
const AI_ENGINE_TIMEOUT_MS = Number(process.env.AI_ENGINE_TIMEOUT_MS) || 300000;

function aiError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

// A streamed (responseType: 'stream') request keeps its error body as a stream: read it so the real reason shows.
async function readStreamedError(err) {
  const body = err?.response?.data;
  if (body && typeof body.on === 'function') {
    const chunks = [];
    try { for await (const chunk of body) chunks.push(chunk); } catch { /* keep what was read */ }
    try { err.response.data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { err.response.data = {}; }
  }
  return err;
}

// Turns an axios failure into our { error, code } shape (via errorHandler) instead of a generic 500.
function toAiError(err) {
  if (err.response) {
    const { status, data } = err.response;
    const detail = data?.detail;
    if (detail && typeof detail === 'object' && !Array.isArray(detail) && detail.error) {
      return aiError(status, detail.error, detail.code || 'AI_ENGINE_ERROR');
    }
    if (Array.isArray(detail)) return aiError(422, 'The AI engine rejected the request input', 'AI_BAD_INPUT');
    if (typeof detail === 'string') return aiError(status, detail, 'AI_ENGINE_ERROR');
    return aiError(502, `AI engine error (HTTP ${status})`, 'AI_ENGINE_ERROR');
  }
  if (['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'EAI_AGAIN'].includes(err.code)) {
    return aiError(503, 'The AI engine is not running. Please try again later.', 'AI_ENGINE_DOWN');
  }
  if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
    return aiError(504, 'The AI engine took too long to respond. Please try again.', 'AI_TIMEOUT');
  }
  return err;
}

function aiHeaders(accessToken, aiSettings) {
  return {
    Authorization: `Bearer ${accessToken}`,
    'X-AI-Provider': aiSettings.provider,
    'X-AI-API-Key': aiSettings.apiKey,
    'X-AI-Model': aiSettings.model,
    'X-AI-Effort': aiSettings.effort,
    ...(aiSettings.baseUrl ? { 'X-AI-Base-URL': aiSettings.baseUrl } : {}),
  };
}

async function generateQuiz({ sourceType, accessToken, userId, body, file }) {
  const endpoint = `${AI_ENGINE_URL}/generate/${sourceType}`;
  const aiSettings = await loadUserAISettings(userId);
  let payload = body;
  if (sourceType === 'pdf') {
    // Node 22+ has FormData and Blob built in; axios sets the multipart boundary header itself.
    payload = new FormData();
    payload.append('pdfFile', new Blob([file.buffer], { type: file.mimetype || 'application/pdf' }), file.originalname || 'upload.pdf');
    payload.append('difficulty', body.difficulty);
    payload.append('num_questions', String(body.num_questions));
  }
  try {
    const res = await axios.post(endpoint, payload, {
      headers: aiHeaders(accessToken, aiSettings),
      timeout: AI_ENGINE_TIMEOUT_MS,
      maxBodyLength: Infinity,
    });
    return res.data;
  } catch (err) {
    throw toAiError(err);
  }
}

async function extractAssignmentPdf({ accessToken, file }) {
  const payload = new FormData();
  payload.append('pdfFile', new Blob([file.buffer], { type: file.mimetype || 'application/pdf' }), file.originalname);
  try {
    const res = await axios.post(`${AI_ENGINE_URL}/assignments/extract-pdf`, payload, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: AI_ENGINE_TIMEOUT_MS,
      maxBodyLength: Infinity,
    });
    return res.data.text;
  } catch (err) {
    throw toAiError(err);
  }
}

async function reviewAssignment({ accessToken, userId, title, instructions, content }) {
  const aiSettings = await loadUserAISettings(userId);
  try {
    const res = await axios.post(`${AI_ENGINE_URL}/assignments/review`, { title, instructions, content }, {
      headers: aiHeaders(accessToken, aiSettings),
      timeout: AI_ENGINE_TIMEOUT_MS,
    });
    return res.data;
  } catch (err) {
    throw toAiError(err);
  }
}

/** JSON call to a UMS AI engine endpoint (teacher assistant, My Reports) with a feature token from services/aiPolicy. */
async function callEngine(path, body, token) {
  try {
    const res = await axios.post(`${AI_ENGINE_URL}${path}`, body, { headers: { Authorization: `Bearer ${token}` }, timeout: AI_ENGINE_TIMEOUT_MS });
    return res.data;
  } catch (err) {
    throw toAiError(err);
  }
}

module.exports = { AI_ENGINE_URL, callEngine, aiHeaders, toAiError, readStreamedError, generateQuiz, extractAssignmentPdf, reviewAssignment };
