const AIProfile = require('../models/AIProfile');
const { decryptSecret } = require('./secretEncryption');

const PROVIDERS = ['gemini', 'openai', 'anthropic', 'openrouter', 'custom'];
const PROVIDER_LABELS = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  openrouter: 'OpenRouter',
  custom: 'custom provider',
};
const DEFAULTS = {
  gemini: 'default',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  openrouter: 'openai/gpt-4o-mini',
  custom: '',
};
const KEY_SELECT = [
  ...PROVIDERS.flatMap((provider) => [
    `+providerKeys.${provider}.ciphertext`,
    `+providerKeys.${provider}.iv`,
    `+providerKeys.${provider}.authTag`,
  ]),
  '+openRouterKeyEncrypted.ciphertext',
  '+openRouterKeyEncrypted.iv',
  '+openRouterKeyEncrypted.authTag',
].join(' ');

function configuredProviders(profile) {
  return PROVIDERS.filter((provider) => (
    profile?.providerKeys?.[provider]?.ciphertext
    || (provider === 'openrouter' && profile?.openRouterKeyEncrypted?.ciphertext)
  ));
}

function profileDto(profile) {
  const keys = configuredProviders(profile);
  const provider = profile?.provider || 'gemini';
  return {
    provider,
    model: profile?.model && profile.model !== 'default'
      ? profile.model
      : (DEFAULTS[provider] || 'default'),
    effort: profile?.effort || 'low',
    configuredProviders: keys,
    openRouterKeyConfigured: keys.includes('openrouter'),
    customBaseUrl: profile?.customBaseUrl || '',
  };
}

async function loadUserAISettings(userId) {
  const profile = await AIProfile.findOne({ userId }).select(KEY_SELECT);
  const provider = profile?.provider || 'gemini';
  const encrypted = profile?.providerKeys?.[provider]
    || (provider === 'openrouter' ? profile?.openRouterKeyEncrypted : null);
  if (!encrypted?.ciphertext && provider === 'gemini') {
    // No key of their own: the AI engine answers with the university's Gemini key.
    return { provider, apiKey: '', geminiApiKey: '', model: 'default', effort: profile?.effort || 'low', baseUrl: '' };
  }
  if (!encrypted?.ciphertext) {
    const err = new Error(`Add your ${PROVIDER_LABELS[provider] || 'AI provider'} API key in AI settings first.`);
    err.status = 400;
    err.code = 'AI_KEY_REQUIRED';
    throw err;
  }
  const model = profile?.model && profile.model !== 'default'
    ? profile.model
    : (DEFAULTS[provider] || 'default');
  if (!model) {
    const err = new Error('Enter the model ID required by your custom provider in AI settings.');
    err.status = 400;
    err.code = 'AI_MODEL_REQUIRED';
    throw err;
  }
  if (provider === 'custom' && !profile?.customBaseUrl) {
    const err = new Error('Add the custom provider base URL in AI settings first.');
    err.status = 400;
    err.code = 'AI_BASE_URL_REQUIRED';
    throw err;
  }
  const apiKey = decryptSecret(encrypted);
  const geminiKey = profile?.providerKeys?.gemini;
  return {
    provider,
    apiKey,
    geminiApiKey: provider === 'gemini'
      ? apiKey
      : (geminiKey?.ciphertext ? decryptSecret(geminiKey) : ''),
    model,
    effort: profile?.effort || 'low',
    baseUrl: provider === 'custom' ? profile.customBaseUrl : '',
  };
}

module.exports = {
  PROVIDERS,
  KEY_SELECT,
  DEFAULTS,
  configuredProviders,
  profileDto,
  loadUserAISettings,
};
