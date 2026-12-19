# 10 — Environment Configuration

Three `.env` files, one per service. None of these are committed to git — each service gets a `.env.example` with placeholder values, and the real `.env` is gitignored.

## `server/.env.example`

```
PORT=5000
MONGODB_URI=mongodb://localhost:27017/edupulse
JWT_SECRET=replace_with_a_long_random_string_min_32_chars
CLIENT_URL=http://localhost:5173
AI_ENGINE_URL=http://localhost:8000
AI_PROVIDER_ENCRYPTION_KEY=replace_with_64_hex_characters

# Stripe — test mode keys, supplied later by project owner
STRIPE_SECRET_KEY=sk_test_PLACEHOLDER
STRIPE_WEBHOOK_SECRET=whsec_PLACEHOLDER

# Email (for peer-to-peer quiz share notifications)
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=noreply@edupulse.app
```

## `ai-engine/.env.example`

```
PORT=8000
JWT_SECRET=replace_with_a_long_random_string_min_32_chars   # MUST match server's JWT_SECRET exactly
EDUPULSE_API_URL=http://localhost:5000/api
GEMINI_MODEL=gemini-2.5-flash
CHUNK_TOKEN_THRESHOLD=6000
CHUNK_SIZE_TOKENS=4000
CHUNK_OVERLAP_TOKENS=200
```

`EDUPULSE_API_URL` is the trusted server API base used by authenticated chatbot skills. Set the private HTTPS/internal URL for your deployment when services do not share a host.

## `client/.env.example`

```
VITE_API_URL=http://localhost:5000/api
VITE_AI_ENGINE_URL=http://localhost:8000
VITE_SOCKET_URL=http://localhost:5000
```

## Critical: `JWT_SECRET` must be identical across `server` and `ai-engine`

This is what lets `ai-engine` verify a token issued by `server` without a network call back to `server` (see doc 03). `AI_PROVIDER_ENCRYPTION_KEY` belongs only in the server environment and must remain stable; it encrypts each user's provider keys at rest. Users enter their own AI provider keys in the app; the AI engine does not require a global Gemini key.

## Running all three services locally

A root-level `package.json` with a `dev` script using `concurrently` is the simplest approach for local development:

```json
{
  "scripts": {
    "dev": "concurrently \"npm run dev --prefix server\" \"npm run dev --prefix client\" \"cd ai-engine && uvicorn app.main:app --reload --port 8000\""
  }
}
```

A `docker-compose.yml` covering MongoDB + the three services is worth adding once the app is feature-complete and you're preparing for deployment, but isn't necessary to build against during initial development — running directly with `concurrently` against a local or Atlas-hosted MongoDB instance is faster to iterate on.
