/**
 * Calls from the server to the AI engine for admin actions that need a connected app (Composio): sending an
 * email from the admin's Gmail and running an allow-listed Composio action. Only run after the server has checked
 * the admin's permission (and, for risky actions, their Confirm in the app).
 */
const axios = require('axios');
const jwt = require('jsonwebtoken');
const { AI_ENGINE_URL } = require('../aiEngineClient');
const { aiToken } = require('../aiPolicy');
const { AgentError } = require('./common');

const TIMEOUT_MS = 30000;

/** A 2-minute access token for this admin, accepted by the engine's /integrations endpoints. */
function accessTokenFor(user) {
  return jwt.sign({ sub: String(user._id), role: user.role, type: 'access' }, process.env.JWT_SECRET, { expiresIn: '2m' });
}

function engineError(err, fallback) {
  const detail = err.response?.data?.detail;
  const message = (detail && typeof detail === 'object' ? detail.error : detail) || err.response?.data?.error;
  const code = (detail && typeof detail === 'object' && detail.code) || 'ENGINE_ERROR';
  if (err.code === 'ECONNREFUSED' || err.code === 'ECONNABORTED' || !err.response) {
    return new AgentError(503, 'The AI engine is not reachable right now, so the connected app could not be used.', 'ENGINE_UNAVAILABLE');
  }
  return new AgentError(err.response.status >= 500 ? 502 : err.response.status, String(message || fallback).slice(0, 500), code);
}

/** Sends one email from the admin's connected Gmail. Resolves { messageId }. */
async function sendGmail(user, { to, subject, body }) {
  try {
    const { data } = await axios.post(`${AI_ENGINE_URL}/integrations/gmail/send`, { to: [to], subject, body }, {
      headers: { Authorization: `Bearer ${accessTokenFor(user)}` }, timeout: TIMEOUT_MS,
    });
    if (data?.status !== 'sent') throw new AgentError(502, 'Gmail did not confirm that the email was sent.', 'EMAIL_NOT_SENT');
    return { messageId: data.messageId || null };
  } catch (err) {
    if (err instanceof AgentError) throw err;
    throw engineError(err, 'Gmail could not send the email.');
  }
}

/** Runs one allow-listed Composio action on the admin's connected account. Resolves the action's data. */
async function runComposioAction(user, { toolkit, action, arguments: args }) {
  try {
    const { data } = await axios.post(`${AI_ENGINE_URL}/admin-agent/composio/execute`, { toolkit, action, arguments: args || {} }, {
      headers: { Authorization: `Bearer ${aiToken(user, 'admin_agent', 2)}` }, timeout: TIMEOUT_MS,
    });
    return data;
  } catch (err) {
    throw engineError(err, 'The connected app could not run that action.');
  }
}

module.exports = { sendGmail, runComposioAction, accessTokenFor };
