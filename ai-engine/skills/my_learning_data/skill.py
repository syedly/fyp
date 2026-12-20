import asyncio

import httpx

from app.core.config import settings
from app.core.errors import AIError

TOOL = {
    "name": "get_my_learning_data",
    "description": (
        "Read the currently signed-in user's EduPulse account data, including enrolled or "
        "teaching courses, quizzes they created, and study progress. Use for questions asking "
        "what is in the user's account or how many records they have. This tool is read-only."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "category": {
                "type": "string",
                "enum": ["overview", "courses", "quizzes", "progress"],
                "description": "Which personal EduPulse data category is needed.",
            },
        },
        "required": ["category"],
        "additionalProperties": False,
    },
}

_ENDPOINTS = {
    "courses": "/courses",
    "quizzes": "/quizzes/mine",
    "progress": "/auth/me",
}


async def _get_json(client, path, headers):
    url = f"{settings.EDUPULSE_API_URL.rstrip('/')}{path}"
    try:
        response = await client.get(url, headers=headers)
    except httpx.TimeoutException as exc:
        raise AIError(504, "SKILL_DATA_TIMEOUT", "Loading your EduPulse data took too long. Please try again.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "SKILL_DATA_UNAVAILABLE", "The EduPulse data service is unavailable.") from exc

    if not response.is_success:
        try:
            error_body = response.json()
        except ValueError:
            error_body = {}
        if not isinstance(error_body, dict):
            error_body = {}
        message = error_body.get("error") or error_body.get("message") or "Your EduPulse data could not be loaded."
        raise AIError(
            response.status_code if 400 <= response.status_code < 600 else 502,
            error_body.get("code") or "SKILL_DATA_REQUEST_FAILED",
            str(message),
        )

    try:
        payload = response.json()
    except ValueError as exc:
        raise AIError(502, "SKILL_DATA_BAD_RESPONSE", "The EduPulse service returned invalid data.") from exc
    if not isinstance(payload, dict):
        raise AIError(502, "SKILL_DATA_BAD_RESPONSE", "The EduPulse service returned invalid data.")
    return payload


def _items(payload, key):
    value = payload.get(key)
    if not isinstance(value, list):
        raise AIError(502, "SKILL_DATA_BAD_RESPONSE", "The EduPulse service returned invalid account data.")
    return value


def _course_data(payload, role):
    courses = _items(payload, "courses")
    relationship = "enrolled" if role == "Student" else "teaching" if role == "Teacher" else "available"
    return {
        "relationship": relationship,
        "count": len(courses),
        "items": [{
            "title": str(course.get("title") or "Untitled course"),
            "description": str(course.get("description") or "")[:500],
            "lectureCount": len(course.get("lectures") or []),
        } for course in courses[:50] if isinstance(course, dict)],
    }


def _quiz_data(payload):
    quizzes = _items(payload, "quizzes")
    return {
        "createdCount": len(quizzes),
        "items": [{
            "title": str(quiz.get("title") or "Untitled quiz"),
            "mode": quiz.get("mode"),
            "sourceType": quiz.get("sourceType"),
            "course": (quiz.get("course") or {}).get("title") if isinstance(quiz.get("course"), dict) else None,
            "questionCount": quiz.get("questionCount", 0),
            "submissionCount": quiz.get("submissionCount", 0),
            "isLive": bool(quiz.get("isLive")),
            "createdAt": quiz.get("createdAt"),
        } for quiz in quizzes[:50] if isinstance(quiz, dict)],
    }


def _progress_data(payload):
    stats = payload.get("stats")
    user = payload.get("user")
    if not isinstance(stats, dict) or not isinstance(user, dict):
        raise AIError(502, "SKILL_DATA_BAD_RESPONSE", "The EduPulse service returned invalid progress data.")
    return {
        "role": user.get("role"),
        "quizzesTaken": stats.get("quizzesTaken", 0),
        "streak": stats.get("streak", 0),
        "totalStudyMinutes": stats.get("totalStudyMinutes", 0),
    }


async def execute(arguments, authorization):
    if not isinstance(arguments, dict) or arguments.get("category") not in ("overview", *_ENDPOINTS):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Choose overview, courses, quizzes, or progress.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before loading your EduPulse data.")

    category = arguments["category"]
    paths = list(_ENDPOINTS.values()) if category == "overview" else [_ENDPOINTS[category]]
    headers = {"Authorization": authorization}
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            payloads = await asyncio.gather(*(_get_json(client, path, headers) for path in paths))
    except AIError:
        raise

    data = dict(zip(paths, payloads))
    profile_payload = data.get("/auth/me")
    user = profile_payload.get("user", {}) if isinstance(profile_payload, dict) else {}
    role = user.get("role") if isinstance(user, dict) else None
    result = {"category": category}
    if "/courses" in data:
        result["courses"] = _course_data(data["/courses"], role)
    if "/quizzes/mine" in data:
        result["quizzesCreated"] = _quiz_data(data["/quizzes/mine"])
    if profile_payload is not None:
        result["progress"] = _progress_data(profile_payload)
    return result
