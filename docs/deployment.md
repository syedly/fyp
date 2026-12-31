# Feham in production

| Part | Host | Address |
|---|---|---|
| Website (`client/`) | Vercel, project `feham-university` | https://feham-university.vercel.app |
| API (`server/`) | Railway, project `feham-university`, service `server` | https://server-production-83d4847a.up.railway.app |
| AI engine (`ai-engine/`) | Railway, same project, service `ai-engine` | https://ai-engine-production-d9f4ec38.up.railway.app |
| Database | MongoDB Atlas, database `feham` | the cluster that is also used locally |

**The local server and the live server use the same database.** A change made at `localhost:5173` is live at once.

## How the parts talk

- The browser calls `/api/...` on the website's own address. `client/vercel.railway.json` sends those calls to the Railway server. The login cookie is `SameSite=Strict`, so it works only when website and API share an address. Do not set `VITE_API_URL` to the Railway address: users would be logged out on every page refresh.
- Live updates (socket.io) and the AI chat go straight to Railway.
- Every other address returns `index.html`, so a page can be refreshed or opened from a link.

## Variables

Set in the hosts' dashboards, never in the repository.

| Service | Variables |
|---|---|
| `server` | `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, `AI_ENGINE_URL`, `AI_ENGINE_TIMEOUT_MS`, `AI_PROVIDER_ENCRYPTION_KEY`, `TRUST_PROXY=2`, `PROXY_SECRET`, `UPLOADS_DIR=/data/uploads`, `STORAGE_DIR=/data/storage`, `EMAIL_FROM`; for photos `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER`; `SCHEDULES_ENABLED=true` to run the scheduled AI tasks; for emails `BREVO_API_KEY` and `BREVO_SENDER` (Railway blocks SMTP below the Pro plan; without these the admission form works without the email code) |
| `ai-engine` | `JWT_SECRET` (same as the server), `GEMINI_API_KEY`, `MONGODB_URI` (memory and knowledge base; on Railway the reference `${{server.MONGODB_URI}}`), the `GEMINI_*` and `CHUNK_*` settings of `.env.example`, `CORS_ORIGINS`, `CLIENT_URL`, `EDUPULSE_API_URL` (server address + `/api`), `CHAT_RATE_LIMIT_PER_MINUTE` |
| Vercel | `VITE_API_URL=/api`, `VITE_SERVER_URL`, `VITE_SOCKET_URL` (both the server address), `VITE_AI_ENGINE_URL`, `PROXY_SECRET` (same as the server; used by `vercel.railway.json` only, not part of the website's code) |

- `AI_PROVIDER_ENCRYPTION_KEY` must not change: the AI keys that users saved cannot be read with another one.
- The Cloudinary API key needs a role that may create and delete files. With less, Cloudinary answers 403 and the file stays in `UPLOADS_DIR`.
- Local and live use the same database. A photo that falls back to one machine's folder shows as initials on the other.
- The AI engine's `/health` says `"memory": "on"` or `"off"`. Deploy the code of 31 Dec 2026 or later before setting its `MONGODB_URI`: with older code two chats at the same moment can fail.
- `COMPOSIO_API_KEY` on the AI engine turns on Connected Apps; without it the page says that the apps are not configured.
- `VITE_*` values are public. Vercel builds them into the website, so a change needs a new deployment.

## Railway settings

`railway.json` is not read for new Railway projects, so these are set on the services:

| Service | Start command | Health check |
|---|---|---|
| `server` | `node src/index.js` | `/api/health/ready` (200 only when the database answers) |
| `ai-engine` | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` | `/health` |

The server has a volume at `/data` for uploaded files. Without it, every deployment would delete them.

## Visitor addresses

Login limits and the audit log need the visitor's IP address. A call through the website reaches the server from a Vercel machine. Vercel therefore sends `PROXY_SECRET` along, and `server/src/middleware/visitorIp.js` believes the visitor address only with that secret. Direct calls use `TRUST_PROXY=2` (Railway has two proxies).

## Deploying a new version

Nothing deploys by itself: the hosts are not connected to GitHub. Sign in once with `npx @railway/cli login` and `npx vercel login`, then deploy from a clean clone, so that `.env` files, uploads and backups are not sent.

```
npx @railway/cli up server --path-as-root --service server --environment production --project 44ff4064-c447-43f4-abe4-e61e9842bd08
npx @railway/cli up ai-engine --path-as-root --service ai-engine --environment production --project 44ff4064-c447-43f4-abe4-e61e9842bd08
cd client && cp vercel.railway.json vercel.json   # in the clean clone only: vercel.json in git belongs to the other Vercel project
npx vercel link --project feham-university && npx vercel deploy --prod
```

A server whose health check fails does not go live; the version before stays.
