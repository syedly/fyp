# 10 — Environment Configuration

Three `.env` files, one per service. None of these are committed to git — each service gets a `.env.example` with placeholder values, and the real `.env` is gitignored.

## `server/.env.example`

```
PORT=5000
MONGODB_URI=mongodb://localhost:27017/edupulse
JWT_SECRET=replace_with_a_long_random_string_min_32_chars
CLIENT_URL=http://localhost:5173
AI_ENGINE_URL=http://localhost:8000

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
GEMINI_API_KEY=PLACEHOLDER_REPLACE_WITH_REAL_KEY
GEMINI_MODEL=gemini-2.5-flash
CHUNK_TOKEN_THRESHOLD=6000
CHUNK_SIZE_TOKENS=4000
CHUNK_OVERLAP_TOKENS=200
```

## `client/.env.example`

```
VITE_API_URL=http://localhost:5000/api
VITE_AI_ENGINE_URL=http://localhost:8000
VITE_SOCKET_URL=http://localhost:5000
```

## Critical: `JWT_SECRET` must be identical across `server` and `ai-engine`

This is the one value that has to be copy-pasted exactly between the two `.env` files — it's what lets `ai-engine` verify a token issued by `server` without a network call back to `server` (see doc 03). If these ever drift, every direct-to-`ai-engine` request (the chatbot) will start failing with 401s while everything routed through `server` keeps working — that mismatch is the first thing to check if the chatbot breaks but nothing else does.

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
