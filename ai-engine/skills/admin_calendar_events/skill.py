"""Admin assistant: add events to the university calendar from a chat prompt.

Thin bridge to the existing Feham calendar API (/api/calendar/events): the server validates the event and checks
the University Calendar permission. Every reply carries today's date (Pakistan time) so relative dates such as
"next Monday" can be worked out.
"""
from datetime import datetime, timedelta, timezone

import httpx

from app.core.config import settings
from app.core.errors import AIError

PKT = timezone(timedelta(hours=5))  # Pakistan Standard Time (no daylight saving)
EVENT_TYPES = ["Midterm Exam", "Final Exam", "Semester Start", "Semester End", "Holiday", "Announcement", "Event", "Deadline", "Other"]
AUDIENCES = ["All", "Students", "Teachers", "Staff"]

TOOL = {
    "name": "admin_calendar_events",
    "description": (
        "Admin only. The university calendar shown on every dashboard. action='list' returns today's date and the "
        "events between from and to (YYYY-MM-DD; default: the next 60 days). action='create' adds one event. "
        "Dates are YYYY-MM-DD, times HH:MM (24-hour). Call list first when the admin used a relative date "
        "(tomorrow, next Friday) or to check that the event does not already exist."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": ["list", "create"]},
            "from": {"type": "string", "description": "list: first day, YYYY-MM-DD."},
            "to": {"type": "string", "description": "list: last day, YYYY-MM-DD."},
            "title": {"type": "string", "description": "create: short event title (max 150 characters)."},
            "type": {"type": "string", "enum": EVENT_TYPES},
            "startDate": {"type": "string", "description": "create: YYYY-MM-DD."},
            "endDate": {"type": "string", "description": "create: YYYY-MM-DD for multi-day events; omit for one day."},
            "startTime": {"type": "string", "description": "Optional HH:MM."},
            "endTime": {"type": "string", "description": "Optional HH:MM."},
            "location": {"type": "string"},
            "description": {"type": "string"},
            "audience": {"type": "string", "enum": AUDIENCES, "description": "Who sees it; default All."},
            "notify": {"type": "boolean", "description": "Also send a notification to the audience."},
        },
        "required": ["action"],
        "additionalProperties": False,
    },
}


def _today():
    now = datetime.now(PKT)
    return {"date": now.strftime("%Y-%m-%d"), "weekday": now.strftime("%A")}


def _fail(response):
    try:
        body = response.json()
    except ValueError:
        body = {}
    if not isinstance(body, dict):
        body = {}
    message = body.get("error") or "The calendar request failed."
    return AIError(response.status_code if 400 <= response.status_code < 600 else 502, body.get("code") or "CALENDAR_FAILED", str(message))


async def execute(arguments, authorization):
    if not isinstance(arguments, dict) or arguments.get("action") not in ("list", "create"):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Use action list or create.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before changing the calendar.")
    base = settings.EDUPULSE_API_URL.rstrip("/")
    headers = {"Authorization": authorization}
    today = _today()
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            if arguments["action"] == "list":
                start = datetime.now(PKT).date()
                params = {
                    "from": str(arguments.get("from") or start.isoformat())[:10],
                    "to": str(arguments.get("to") or (start + timedelta(days=60)).isoformat())[:10],
                }
                response = await client.get(f"{base}/calendar/events", headers=headers, params=params)
            else:
                payload = {k: arguments[k] for k in (
                    "title", "type", "startDate", "endDate", "startTime", "endTime", "location", "description", "audience", "notify",
                ) if arguments.get(k) not in (None, "")}
                if not payload.get("title") or not payload.get("startDate"):
                    raise AIError(400, "SKILL_INVALID_ARGUMENTS", "An event needs a title and a startDate (YYYY-MM-DD).")
                response = await client.post(f"{base}/calendar/events", headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        raise AIError(504, "CALENDAR_TIMEOUT", "The calendar took too long to respond.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "CALENDAR_UNAVAILABLE", "The Feham server is unavailable.") from exc
    if not response.is_success:
        raise _fail(response)
    try:
        body = response.json()
    except ValueError as exc:
        raise AIError(502, "CALENDAR_BAD_RESPONSE", "The Feham server returned invalid data.") from exc
    if arguments["action"] == "create":
        return {"today": today, "created": body.get("item"), "notified": body.get("notified", 0), "calendarPage": "/calendar"}
    items = body.get("items") if isinstance(body, dict) else None
    return {"today": today, "events": (items or [])[:60]}
