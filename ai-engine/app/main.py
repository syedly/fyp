import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
load_dotenv()

from .core.config import settings
from .core.errors import AIError
from .core import mongo
from .routers import quiz_generation, chatbot, integrations, assignment_review, knowledge, academic, site_agent, admin_agent

# Our own log lines (model failures, which model answered). Kept separate from uvicorn's loggers.
_log = logging.getLogger("edupulse.ai")
for _logger in (_log, logging.getLogger("feham.ai")):  # both names are used in the code
    if not _logger.handlers:
        _handler = logging.StreamHandler()
        _handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
        _logger.addHandler(_handler)
        _logger.setLevel(logging.INFO)
        _logger.propagate = False

app = FastAPI(title="Feham AI Engine")

# Only the client app may call the AI engine from a browser (the server calls it server-to-server).
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins(),
    allow_credentials=False,  # auth is a Bearer header, not cookies
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.exception_handler(AIError)
async def ai_error_handler(request: Request, exc: AIError):
    return JSONResponse(status_code=exc.status, content={"detail": {"error": exc.message, "code": exc.code}})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", []) if p not in ("body", "query", "form"))
    message = f"Invalid {field}: {first.get('msg', 'bad value')}" if field else "Invalid request"
    return JSONResponse(status_code=422, content={"detail": {"error": message, "code": "AI_BAD_INPUT"}})


if not mongo.configured():
    _log.warning("MONGODB_URI is not set: chat memory, the learning profile and the knowledge base are OFF.")


@app.get("/health")
def health():
    # "memory" tells at a glance whether this copy of the engine was given a database.
    return {"status": "ok", "memory": "on" if mongo.configured() else "off"}


app.include_router(quiz_generation.router)
app.include_router(chatbot.router)
app.include_router(integrations.router)
app.include_router(assignment_review.router)
app.include_router(knowledge.router)
app.include_router(academic.router)  # UMS: teacher assistant + student My Reports
app.include_router(site_agent.router)  # AI Site Studio: the student site agent (no tools, text only)
app.include_router(admin_agent.router)  # admin AI assistant: confirmed connected-app actions (server only)
