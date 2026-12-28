"""Connected-app actions for the admin AI assistant.

Only the API server calls this, with a 2-minute "admin_agent" AI token it issues after checking the admin's
permission and (for write actions) their Confirm in the app. The browser and the chat model cannot reach it:
an ordinary access token is refused, and the chat has no tool that calls it. The action must belong to the named
app and must not delete, trash or share anything; it runs on the admin's own connected account.
"""
import json
import logging
import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..core.auth import require_ai
from ..core.errors import AIError
from ..services.composio import ADMIN_TOOLKITS, composio, toolkit_slug

router = APIRouter(prefix="/admin-agent", tags=["admin-agent"])
log = logging.getLogger("edupulse.ai")

MAX_RESULT_CHARS = 12000
SLUG_PATTERN = re.compile(r"^[A-Z][A-Z0-9_]{2,80}$")
FORBIDDEN_WORDS = re.compile(r"(^|_)(DELETE|REMOVE|TRASH|PURGE|SHARE|PERMISSION|ADMIN)(_|$)")


class ComposioActionRequest(BaseModel):
    toolkit: str = Field(min_length=2, max_length=40)
    action: str = Field(min_length=3, max_length=80)
    arguments: dict = Field(default_factory=dict)


def _admin(payload):
    if payload.get("role") != "Admin" or not isinstance(payload.get("sub"), str):
        raise AIError(403, "ADMIN_ONLY", "Connected-app actions are for admins only.")
    return payload["sub"]


def _bounded(data):
    text = json.dumps(data, default=str)
    if len(text) <= MAX_RESULT_CHARS:
        return data
    return {"truncated": True, "preview": text[:MAX_RESULT_CHARS]}


@router.post("/composio/execute")
async def execute_composio_action(body: ComposioActionRequest, payload=Depends(require_ai("admin_agent"))):
    user_id = _admin(payload)
    if body.toolkit not in ADMIN_TOOLKITS:
        raise AIError(400, "UNKNOWN_APP", "That app cannot be used here.")
    prefix = f"{body.toolkit.upper()}_"
    if not SLUG_PATTERN.match(body.action) or not body.action.startswith(prefix) or FORBIDDEN_WORDS.search(body.action):
        raise AIError(400, "ACTION_NOT_ALLOWED", "That action is not allowed for this app.")
    if not composio.configured:
        raise AIError(503, "COMPOSIO_NOT_CONFIGURED", "Add COMPOSIO_API_KEY to ai-engine/.env and restart the AI service.")
    accounts = await composio.list_accounts(user_id)
    account = next(
        (a for a in accounts if toolkit_slug(a) == body.toolkit and str(a.get("status", "")).upper() == "ACTIVE"),
        None,
    )
    if not account or not account.get("id"):
        raise AIError(409, "APP_NOT_CONNECTED", f"Connect {ADMIN_TOOLKITS[body.toolkit]} on Admin → Connected Apps first.")
    result = await composio.execute_action(
        body.action, user_id=user_id, connected_account_id=account["id"], arguments=body.arguments,
    )
    if result.get("successful") is not True:
        detail = str(result.get("error") or "").strip()[:300]
        log.warning("Admin connected-app action failed: %s", body.action)
        raise AIError(502, "APP_ACTION_FAILED", f"{ADMIN_TOOLKITS[body.toolkit]} did not complete {body.action}{f': {detail}' if detail else '.'}")
    log.info("Admin connected-app action completed: %s", body.action)
    return {"status": "completed", "action": body.action, "data": _bounded(result.get("data"))}
