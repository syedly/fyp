const axios = require('axios');

const AI_ENGINE_URL = process.env.AI_ENGINE_URL || 'http://localhost:8000';

async function generateQuiz({ sourceType, accessToken, body }) {
  const endpoint = `${AI_ENGINE_URL}/generate/${sourceType}`;
  const res = await axios.post(endpoint, body, {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: 120000,
  });
  return res.data;
}

module.exports = { generateQuiz };
