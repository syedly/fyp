const axios = require('axios');
const AIProfile = require('../models/AIProfile');
const { encryptSecret, decryptSecret } = require('../services/secretEncryption');
const { AI_ENGINE_URL, toAiError } = require('../services/aiEngineClient');

const DEFAULT_PROFILE = { provider: 'gemini', model: 'default', effort: 'low' };
const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-4o-mini';
const ENCRYPTED_KEY_FIELDS = '+openRouterKeyEncrypted.ciphertext +openRouterKeyEncrypted.iv +openRouterKeyEncrypted.authTag';

function profileDto(profile, keyConfigured) {
  const provider = profile?.provider || DEFAULT_PROFILE.provider;
  return {
    provider,
    model: profile?.model && profile.model !== 'default'
      ? profile.model
      : (provider === 'openrouter' ? DEFAULT_OPENROUTER_MODEL : DEFAULT_PROFILE.model),
    effort: profile?.effort || DEFAULT_PROFILE.effort,
    openRouterKeyConfigured: keyConfigured ?? !!profile?.openRouterKeyEncrypted?.ciphertext,
  };
}

async function getProfile(req, res, next) {
  try {
    const profile = await AIProfile.findOne({ userId: req.user.sub })
      .select(ENCRYPTED_KEY_FIELDS);
    res.json(profileDto(profile));
  } catch (err) { next(err); }
}

async function updateProfile(req, res, next) {
  try {
    const updates = {};
    for (const field of ['provider', 'model', 'effort']) {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    }
    if (updates.provider && !updates.model) {
      updates.model = updates.provider === 'openrouter' ? DEFAULT_OPENROUTER_MODEL : DEFAULT_PROFILE.model;
    }
    if (Object.keys(updates).length) updates.updatedAt = new Date();
    const profile = await AIProfile.findOneAndUpdate(
      { userId: req.user.sub },
      { $set: updates, $setOnInsert: { userId: req.user.sub } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).select(ENCRYPTED_KEY_FIELDS);
    res.json(profileDto(profile));
  } catch (err) { next(err); }
}

async function saveOpenRouterKey(req, res, next) {
  try {
    const encrypted = encryptSecret(req.body.apiKey);
    const profile = await AIProfile.findOneAndUpdate(
      { userId: req.user.sub },
      { $set: { openRouterKeyEncrypted: encrypted, updatedAt: new Date() }, $setOnInsert: { userId: req.user.sub } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    res.json(profileDto(profile, true));
  } catch (err) { next(err); }
}

async function removeOpenRouterKey(req, res, next) {
  try {
    const profile = await AIProfile.findOneAndUpdate(
      { userId: req.user.sub },
      { $unset: { openRouterKeyEncrypted: 1 }, $set: { updatedAt: new Date() } },
      { new: true },
    );
    res.json(profileDto(profile, false));
  } catch (err) { next(err); }
}

function chatPayload(req) {
  if (!req.is('multipart/form-data')) return req.body;
  if (typeof req.body.payload !== 'string') {
    const err = new Error('A chat payload is required.');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }
  try { return JSON.parse(req.body.payload); } catch {
    const err = new Error('Chat payload must be valid JSON.');
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }
}

async function proxyChat(req, res, next) {
  try {
    const fileBytes = (req.files || []).reduce((total, file) => total + file.size, 0);
    if (fileBytes > 20 * 1024 * 1024) {
      return res.status(413).json({ error: 'All attachments together must be 20 MB or smaller.', code: 'ATTACHMENTS_TOO_LARGE' });
    }
    const profile = await AIProfile.findOne({ userId: req.user.sub })
      .select(ENCRYPTED_KEY_FIELDS);
    const provider = profile?.provider || DEFAULT_PROFILE.provider;
    let openRouterKey;
    if (provider === 'openrouter') {
      if (!profile?.openRouterKeyEncrypted?.ciphertext) {
        return res.status(400).json({ error: 'Add your OpenRouter API key in chat settings first.', code: 'OPENROUTER_KEY_REQUIRED' });
      }
      openRouterKey = decryptSecret(profile.openRouterKeyEncrypted);
    }

    const payload = {
      ...chatPayload(req),
      provider,
      model: profile?.model && profile.model !== 'default'
        ? profile.model
        : (provider === 'openrouter' ? DEFAULT_OPENROUTER_MODEL : DEFAULT_PROFILE.model),
      effort: profile?.effort || DEFAULT_PROFILE.effort,
    };
    const headers = {
      Authorization: req.headers.authorization,
      ...(openRouterKey ? { 'X-OpenRouter-Key': openRouterKey } : {}),
    };
    let upstreamBody = payload;
    if (req.files?.length) {
      const form = new FormData();
      form.append('payload', JSON.stringify(payload));
      for (const file of req.files) {
        form.append('attachments', new Blob([file.buffer], { type: file.mimetype }), file.originalname);
      }
      upstreamBody = form;
    }

    let upstream;
    try {
      upstream = await axios.post(`${AI_ENGINE_URL}/chat`, upstreamBody, {
        headers,
        responseType: 'stream',
        timeout: Number(process.env.AI_ENGINE_TIMEOUT_MS) || 300000,
        maxBodyLength: Infinity,
      });
    } catch (err) {
      throw toAiError(err);
    }
    res.status(upstream.status);
    res.set({
      'Content-Type': upstream.headers['content-type'] || 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    upstream.data.on('error', (err) => {
      if (!res.headersSent) return next(err);
      res.end();
    });
    res.on('close', () => upstream.data.destroy());
    upstream.data.pipe(res);
  } catch (err) { next(err); }
}

async function listMemories(req, res, next) {
  try {
    const result = await axios.get(`${AI_ENGINE_URL}/memories`, {
      headers: { Authorization: req.headers.authorization },
      timeout: 15000,
    });
    res.json(result.data);
  } catch (err) { next(toAiError(err)); }
}

async function chatOptions(req, res, next) {
  try {
    const result = await axios.get(`${AI_ENGINE_URL}/chat/options`, {
      headers: { Authorization: req.headers.authorization },
      timeout: 10000,
    });
    res.json(result.data);
  } catch (err) { next(toAiError(err)); }
}

async function deleteMemory(req, res, next) {
  try {
    const result = await axios.delete(`${AI_ENGINE_URL}/memories/${encodeURIComponent(req.params.memoryId)}`, {
      headers: { Authorization: req.headers.authorization },
      timeout: 15000,
    });
    res.json(result.data);
  } catch (err) { next(toAiError(err)); }
}

async function deleteAllMemories(req, res, next) {
  try {
    const result = await axios.delete(`${AI_ENGINE_URL}/memories`, {
      headers: { Authorization: req.headers.authorization },
      timeout: 15000,
    });
    res.json(result.data);
  } catch (err) { next(toAiError(err)); }
}

module.exports = { getProfile, updateProfile, saveOpenRouterKey, removeOpenRouterKey, proxyChat, chatOptions, listMemories, deleteMemory, deleteAllMemories };
