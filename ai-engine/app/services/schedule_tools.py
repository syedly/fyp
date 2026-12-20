"""Authenticated schedule-management tools exposed to the chat model."""
import httpx

from ..core.config import settings
from ..core.errors import AIError

SCHEDULE_TOOLS = [
    {
        "name": "create_schedule",
        "description": "Create a recurring user schedule and save it to EduPulse.",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "minLength": 1, "maxLength": 160},
                "prompt": {"type": "string", "minLength": 1, "maxLength": 4000},
                "cron_expression": {"type": "string", "minLength": 9, "maxLength": 100},
                "timezone": {"type": "string", "default": "Asia/Karachi"},
            },
            "required": ["title", "prompt", "cron_expression"],
        },
    },
    {
        "name": "list_schedules",
        "description": "List the signed-in user's schedules and their recent run statuses.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "update_schedule",
        "description": "Edit a schedule or pause/resume it by changing its status.",
        "parameters": {
            "type": "object",
            "properties": {
                "schedule_id": {"type": "string"},
                "title": {"type": "string", "maxLength": 160},
                "prompt": {"type": "string", "maxLength": 4000},
                "cron_expression": {"type": "string", "maxLength": 100},
                "timezone": {"type": "string", "maxLength": 100},
                "status": {"type": "string", "enum": ["active", "paused"]},
            },
            "required": ["schedule_id"],
        },
    },
    {
        "name": "delete_schedule",
        "description": "Delete a schedule while preserving its dedicated chat transcript.",
        "parameters": {
            "type": "object",
            "properties": {"schedule_id": {"type": "string"}},
            "required": ["schedule_id"],
        },
    },
]

_SCHEDULE_INSTRUCTIONS = """Schedule-management tools are available for recurring reminders and study tasks.
Use them only when the user asks to create, inspect, edit, pause/resume, or delete a schedule.
For recurring times, convert the user's request into a standard five-field cron expression (minute hour day-of-month month day-of-week).
Use Asia/Karachi unless the user specifies another timezone. If the time or recurrence is ambiguous, ask a follow-up instead of guessing.
Use list_schedules before editing or deleting when the user has not identified a schedule; match the title, then pass its schedule_id.
Use status "paused" to pause and "active" to resume. Never claim a change succeeded unless the tool returns success.
After creation or editing, confirm the saved title, recurrence, local time, and timezone in a concise sentence.
One-time reminders are not supported; explain this and ask whether a recurring schedule would work."""


def has_tool(name):
    return any(tool["name"] == name for tool in SCHEDULE_TOOLS)


def tools():
    return list(SCHEDULE_TOOLS)


def instructions():
    return _SCHEDULE_INSTRUCTIONS


async def execute(name, arguments, authorization):
    if not has_tool(name):
        raise AIError(400, "SCHEDULE_TOOL_NOT_FOUND", "That schedule action is not available.")
    if not authorization:
        raise AIError(401, "SCHEDULE_AUTH_REQUIRED", "Sign in before managing schedules.")

    base_url = f"{settings.EDUPULSE_API_URL.rstrip('/')}/schedules"
    payload = dict(arguments or {})
    schedule_id = payload.pop("schedule_id", None)
    if name == "create_schedule":
        method, url, body = "POST", base_url, {
            "title": payload.get("title"),
            "prompt": payload.get("prompt"),
            "cronExpression": payload.get("cron_expression"),
            "timezone": payload.get("timezone") or "Asia/Karachi",
            "createdBy": "ai_tool",
        }
    elif name == "list_schedules":
        method, url, body = "GET", base_url, None
    elif name == "update_schedule":
        if not schedule_id:
            raise AIError(400, "SCHEDULE_ID_REQUIRED", "Choose a schedule before updating it.")
        method, url = "PATCH", f"{base_url}/{schedule_id}"
        body = {
            key: payload[source]
            for source, key in (
                ("title", "title"),
                ("prompt", "prompt"),
                ("cron_expression", "cronExpression"),
                ("timezone", "timezone"),
                ("status", "status"),
            )
            if source in payload
        }
    else:
        if not schedule_id:
            raise AIError(400, "SCHEDULE_ID_REQUIRED", "Choose a schedule before deleting it.")
        method, url, body = "DELETE", f"{base_url}/{schedule_id}", None

    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.request(
                method,
                url,
                json=body,
                headers={"Authorization": authorization},
            )
    except httpx.TimeoutException as exc:
        raise AIError(504, "SCHEDULE_API_TIMEOUT", "The schedule service took too long to respond.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "SCHEDULE_API_UNAVAILABLE", "The schedule service is currently unavailable.") from exc

    try:
        result = response.json()
    except ValueError:
        result = {}
    if not response.is_success:
        detail = result.get("error") or result.get("detail") or "The schedule request was rejected."
        if isinstance(detail, dict):
            detail = detail.get("error") or "The schedule request was rejected."
        raise AIError(response.status_code, result.get("code", "SCHEDULE_REQUEST_FAILED"), str(detail))
    return result
