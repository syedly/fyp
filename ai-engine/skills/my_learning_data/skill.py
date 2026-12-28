"""get_my_learning_data: the signed-in user's own EduPulse data, live, for questions about themself.

Every section is read through the same EduPulse API routes the app's own pages use, with the user's own token,
so the assistant sees exactly what the user may see in the app (role checks and scoping included) and nothing
else. The "memories" section is read here in the AI engine: what the assistant has saved about the user.
Results are compacted to fit one tool result, and secrets (passwords, tokens, keys, quiz access codes) are
removed before they reach the model.
"""
import asyncio
import json
import re
from datetime import datetime, timedelta, timezone

import httpx

from app.core.auth import verify_token
from app.core.config import settings
from app.core.errors import AIError

STUDENT, TEACHER = "Student", "Teacher"
ALL = "*"
# Asia/Karachi is UTC+5 all year (no daylight saving), the app's default timezone.
LOCAL_TZ = timezone(timedelta(hours=5), "Asia/Karachi")
CALENDAR_DAYS_AHEAD = 90
MAX_RESULT_CHARS = 15000  # below the chat's tool-result limit, so the result is never cut mid-way

# Section -> the API routes that answer it, per role ("*" = every role). {today}/{until} are filled in.
SECTIONS = {
    "profile": {ALL: ["/auth/me"]},
    "dashboard": {STUDENT: ["/dashboard/student"], TEACHER: ["/dashboard/teacher"]},
    "courses": {ALL: ["/courses"]},
    "quizzes": {ALL: ["/quizzes/mine", "/quizzes/shared-with-me"]},
    "calendar": {ALL: ["/calendar/events?from={today}&to={until}"]},
    "notifications": {ALL: ["/notifications"]},
    "announcements": {
        ALL: ["/announcements/feed"],
        STUDENT: ["/announcements/feed", "/announcements/course-feed?limit=20"],
        TEACHER: ["/announcements/feed", "/announcements/course-feed?limit=20"],
    },
    "assignments": {STUDENT: ["/assignments/mine"], TEACHER: ["/assignments/pending-grading"]},
    "timetable": {STUDENT: ["/timetable/my"], TEACHER: ["/timetable/my"]},
    "exams": {STUDENT: ["/exams/student/schedule", "/exams/student/results"], TEACHER: ["/exams/teacher/list"]},
    "record": {STUDENT: ["/records/me"], TEACHER: ["/records/classes"]},
    "messages": {ALL: ["/messages/unread", "/messages/conversations"]},
    "applications": {STUDENT: ["/applications/mine"]},
    "schedules": {ALL: ["/schedules"]},
    "workspace": {ALL: ["/artifacts"]},
    "memories": {},  # read in the AI engine, not through the API
}
SECTION_NAMES = list(SECTIONS)
OVERVIEW = ["profile", "dashboard", "notifications", "calendar", "memories"]
# The tool's earlier single "category" argument still works.
LEGACY_CATEGORIES = {
    "overview": OVERVIEW,
    "progress": ["profile"],
    "courses": ["courses"],
    "quizzes": ["quizzes"],
}
MAX_SECTIONS = 8

TOOL = {
    "name": "get_my_learning_data",
    "description": (
        "Read the currently signed-in user's own EduPulse data, live from their account: profile and study stats, "
        "dashboard summary, courses, quizzes they created or were sent, calendar events, notifications, "
        "announcements, assignments and deadlines, timetable, exams and results, academic record and attendance, "
        "messages, applications, schedules, Workspace items, and what the assistant has remembered about them. "
        "Read-only. Call it before answering any question about the user, their account, the platform, upcoming "
        "events, deadlines, or their memory."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "sections": {
                "type": "array",
                "items": {"type": "string", "enum": SECTION_NAMES},
                "minItems": 1,
                "maxItems": MAX_SECTIONS,
                "description": (
                    "The data to read, as few as answer the question. Examples: upcoming events -> calendar, "
                    "notifications; deadlines -> assignments, exams; 'who am I' or 'about me' -> profile, dashboard, "
                    "memories; grades -> exams, record; today's classes -> timetable."
                ),
            },
        },
        "required": ["sections"],
        "additionalProperties": False,
    },
}

# Keys never passed to the model, at any depth.
_SECRET_KEY = re.compile(
    r"(?i)password|secret|token|api[_-]?key|providerkeys|passwordhash|^hash$|^__v$|embedding|lock(token|until)"
    r"|^accesscode$|^otp|resetcode|verificationcode"
)
# Tighter and tighter limits until the result fits: (items per list, characters per text).
_COMPACTION_STEPS = [(25, 400), (12, 240), (6, 160), (3, 100)]


def _requested_sections(arguments):
    if not isinstance(arguments, dict):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Choose which of your EduPulse data to read.")
    sections = arguments.get("sections")
    if sections is None and arguments.get("category") in LEGACY_CATEGORIES:
        sections = LEGACY_CATEGORIES[arguments["category"]]
    if isinstance(sections, str):
        sections = [sections]
    if (
        not isinstance(sections, list) or not sections
        or any(section not in SECTIONS for section in sections)
    ):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", f"Choose sections from: {', '.join(SECTION_NAMES)}.")
    return list(dict.fromkeys(sections))[:MAX_SECTIONS]


def _paths(section, role, today, until):
    routes = SECTIONS[section]
    paths = routes.get(role, routes.get(ALL))
    return [path.format(today=today, until=until) for path in paths] if paths else None


_ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:$|T(\d{2}):(\d{2}))")
_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _with_weekday(text):
    """'2026-12-31' -> '2026-12-31 (Thursday)': the model otherwise guesses weekdays, and sometimes gets them wrong.
    A time of day is shown in Asia/Karachi time, as the app shows it."""
    match = _ISO_DATE.match(text)
    if not match:
        return text
    try:
        year, month, day = (int(match.group(n)) for n in (1, 2, 3))
        if match.group(4) is None:
            return f"{text} ({_WEEKDAYS[datetime(year, month, day).weekday()]})"
        moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        utc = moment.astimezone(timezone.utc)
        if (utc.hour, utc.minute, utc.second) == (0, 0, 0):  # a day stored as UTC midnight: no time of day
            return f"{text} ({_WEEKDAYS[utc.weekday()]})"
        local = moment.astimezone(LOCAL_TZ)
        return f"{text} ({local.strftime('%A %d %B %Y, %H:%M')} Asia/Karachi)"
    except ValueError:
        return text


def compact(value, list_limit, text_limit, depth=0):
    """A smaller copy without secret keys: long lists and texts are shortened, and say so; dates get weekdays."""
    if depth > 7:
        return "…"
    if isinstance(value, dict):
        return {
            key: compact(item, list_limit, text_limit, depth + 1)
            for key, item in value.items() if not _SECRET_KEY.search(str(key))
        }
    if isinstance(value, list):
        items = [compact(item, list_limit, text_limit, depth + 1) for item in value[:list_limit]]
        if len(value) > list_limit:
            items.append(f"… {len(value) - list_limit} more not shown")
        return items
    if isinstance(value, str):
        if len(value) > text_limit:
            return value[:text_limit] + "…"
        return _with_weekday(value)
    return value


def _fit(result):
    for list_limit, text_limit in _COMPACTION_STEPS:
        compacted = compact(result, list_limit, text_limit)
        if len(json.dumps(compacted, ensure_ascii=True, default=str)) <= MAX_RESULT_CHARS:
            return compacted
    compacted["note"] = "Shortened to fit: ask about fewer sections at once for more detail."
    return compacted


async def _get_json(client, path, headers):
    url = f"{settings.EDUPULSE_API_URL.rstrip('/')}{path}"
    try:
        response = await client.get(url, headers=headers)
    except httpx.TimeoutException:
        return {"error": "Loading this took too long."}
    except httpx.RequestError:
        return {"error": "The EduPulse service is unavailable."}
    try:
        payload = response.json()
    except ValueError:
        payload = None
    if response.status_code in (401,):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before loading your EduPulse data.")
    if response.status_code == 403:
        return {"error": "Not available for this account."}
    if not response.is_success:
        message = payload.get("error") if isinstance(payload, dict) else None
        return {"error": str(message or "This could not be loaded.")}
    return payload if isinstance(payload, (dict, list)) else {"error": "The EduPulse service returned invalid data."}


async def _memories(user_id):
    # Imported here: the app's services import the skill harness, which loads this file.
    from app.services.automatic_memories import get_user_memories
    from app.services.memories import get_memories

    result = {}
    try:
        result["learningProfile"] = [
            {"category": row.get("category"), "content": row.get("content"), "updatedAt": row.get("updatedAt")}
            for row in await get_user_memories(user_id)
        ]
    except Exception:
        result["learningProfile"] = {"error": "The learning profile could not be loaded."}
    try:
        result["savedMemories"] = [
            {"memory": row.get("memory"), "savedAt": row.get("updated_at") or row.get("created_at")}
            for row in await get_memories(user_id)
        ]
    except Exception:
        result["savedMemories"] = {"error": "Saved memories could not be loaded."}
    return result


async def execute(arguments, authorization):
    sections = _requested_sections(arguments)
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before loading your EduPulse data.")
    try:
        token = verify_token(authorization)
    except Exception as exc:
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before loading your EduPulse data.") from exc
    user_id, role = str(token.get("sub") or ""), token.get("role")

    now = datetime.now(LOCAL_TZ)
    today = now.date().isoformat()
    until = (now.date() + timedelta(days=CALENDAR_DAYS_AHEAD)).isoformat()
    headers = {"Authorization": authorization}
    results = {}
    async with httpx.AsyncClient(timeout=20) as client:
        async def read(section):
            if section == "memories":
                return section, await _memories(user_id)
            paths = _paths(section, role, today, until)
            if not paths:
                return section, {"error": f"Not available for a {role or 'signed-in'} account."}
            payloads = await asyncio.gather(*(_get_json(client, path, headers) for path in paths))
            if len(paths) == 1:
                return section, payloads[0]
            return section, {path.split("?")[0]: payload for path, payload in zip(paths, payloads)}

        for section, data in await asyncio.gather(*(read(section) for section in sections)):
            results[section] = data

    return _fit({
        "now": now.strftime("%A %d %B %Y, %H:%M") + " (Asia/Karachi, UTC+5)",
        "role": role,
        "sections": results,
    })
