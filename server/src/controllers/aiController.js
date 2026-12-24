const axios = require('axios');
const AIProfile = require('../models/AIProfile');
const { encryptSecret } = require('../services/secretEncryption');
const { AI_ENGINE_URL, toAiError, readStreamedError } = require('../services/aiEngineClient');
const { pinnedRefs } = require('../services/pinnedArtifacts');
const {
  DEFAULTS,
  KEY_SELECT,
  profileDto,
  loadUserAISettings,
} = require('../services/userAIProfile');

async function getProfile(req, res, next) {
  try {
    const profile = await AIProfile.findOne({ userId: req.user.sub })
      .select(KEY_SELECT);
    res.json(profileDto(profile));
  } catch (err) { next(err); }
}

async function updateProfile(req, res, next) {
  try {
    const updates = {};
    for (const field of ['provider', 'model', 'effort', 'customBaseUrl']) {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    }
    if (updates.provider && !updates.model) {
      updates.model = DEFAULTS[updates.provider] || 'default';
    }
    if (Object.keys(updates).length) updates.updatedAt = new Date();
    const profile = await AIProfile.findOneAndUpdate(
      { userId: req.user.sub },
      { $set: updates, $setOnInsert: { userId: req.user.sub } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).select(KEY_SELECT);
    res.json(profileDto(profile));
  } catch (err) { next(err); }
}

async function saveProviderKey(req, res, next) {
  try {
    const { provider } = req.params;
    const encrypted = encryptSecret(req.body.apiKey);
    const updatePath = `providerKeys.${provider}`;
    const profile = await AIProfile.findOneAndUpdate(
      { userId: req.user.sub },
      {
        $set: { [updatePath]: encrypted, updatedAt: new Date() },
        $setOnInsert: { userId: req.user.sub },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).select(KEY_SELECT);
    res.json(profileDto(profile));
  } catch (err) { next(err); }
}

async function removeProviderKey(req, res, next) {
  try {
    const { provider } = req.params;
    const unset = { [`providerKeys.${provider}`]: 1 };
    if (provider === 'openrouter') unset.openRouterKeyEncrypted = 1;
    const profile = await AIProfile.findOneAndUpdate(
      { userId: req.user.sub },
      { $unset: unset, $set: { updatedAt: new Date() } },
      { new: true },
    ).select(KEY_SELECT);
    res.json(profileDto(profile));
  } catch (err) { next(err); }
}

async function saveOpenRouterKey(req, res, next) {
  try {
    const encrypted = encryptSecret(req.body.apiKey);
    const profile = await AIProfile.findOneAndUpdate(
      { userId: req.user.sub },
      {
        $set: { openRouterKeyEncrypted: encrypted, updatedAt: new Date() },
        $setOnInsert: { userId: req.user.sub },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).select(KEY_SELECT);
    res.json(profileDto(profile));
  } catch (err) { next(err); }
}

function removeOpenRouterKey(req, res, next) {
  req.params.provider = 'openrouter';
  return removeProviderKey(req, res, next);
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
    const aiSettings = await loadUserAISettings(req.user.sub);
    const { provider, model, effort, apiKey, baseUrl } = aiSettings;

    const requested = chatPayload(req);
    const payload = {
      ...requested,
      // Only the user's own Workspace items reach the AI engine, which then reads them as that user.
      pinnedArtifactIds: (await pinnedRefs(req.user.sub, requested.pinnedArtifactIds)).map(({ id }) => id),
      provider,
      model,
      effort,
    };
    const headers = {
      Authorization: req.headers.authorization,
      'X-AI-Provider': provider,
      'X-AI-API-Key': apiKey,
      'X-AI-Model': model,
      'X-AI-Effort': effort,
      ...(aiSettings.geminiApiKey ? { 'X-AI-Gemini-API-Key': aiSettings.geminiApiKey } : {}),
      ...(baseUrl ? { 'X-AI-Base-URL': baseUrl } : {}),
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
      throw toAiError(await readStreamedError(err));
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

module.exports = {
  getProfile,
  updateProfile,
  saveProviderKey,
  removeProviderKey,
  saveOpenRouterKey,
  removeOpenRouterKey,
  proxyChat,
  chatOptions,
  listMemories,
  deleteMemory,
  deleteAllMemories,
};
