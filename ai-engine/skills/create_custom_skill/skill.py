import httpx

from app.core.config import settings
from app.core.errors import AIError

_ACTIONS = {
    "none",
    "create_quiz",
    "get_my_learning_data",
    "build_study_plan",
    "create_lesson_plan",
}

TOOL = {
    "name": "create_custom_skill",
    "description": "Save a user-requested custom EduPulse skill with bounded instructions and a supported action.",
    "parameters": {
        "type": "object",
        "properties": {
            "name": {"type": "string", "minLength": 2, "maxLength": 60},
            "description": {"type": "string", "minLength": 5, "maxLength": 240},
            "instructions": {
                "type": "string",
                "description": "Plain-language workflow guidance. Never put executable code here.",
                "minLength": 20,
                "maxLength": 2000,
            },
            "action": {"type": "string", "enum": sorted(_ACTIONS)},
        },
        "required": ["name", "description", "instructions", "action"],
        "additionalProperties": False,
    },
}


async def execute(arguments, authorization):
    if not isinstance(arguments, dict):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Custom skill details must be provided as an object.")
    name = arguments.get("name")
    description = arguments.get("description")
    instructions = arguments.get("instructions")
    action = arguments.get("action")
    if not isinstance(name, str) or not 2 <= len(name.strip()) <= 60:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide a skill name between 2 and 60 characters.")
    if not isinstance(description, str) or not 5 <= len(description.strip()) <= 240:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide a skill description between 5 and 240 characters.")
    if not isinstance(instructions, str) or not 20 <= len(instructions.strip()) <= 2000:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide skill instructions between 20 and 2000 characters.")
    if action not in _ACTIONS:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Choose a supported EduPulse skill action.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before saving a custom skill.")

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(
                f"{settings.EDUPULSE_API_URL.rstrip('/')}/skills/custom",
                json={
                    "name": name.strip(),
                    "description": description.strip(),
                    "instructions": instructions.strip(),
                    "action": action,
                },
                headers={"Authorization": authorization},
            )
    except httpx.TimeoutException as exc:
        raise AIError(504, "SKILL_SAVE_TIMEOUT", "Saving the custom skill took too long. Please try again.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "SKILL_SAVE_UNAVAILABLE", "The EduPulse skill service is unavailable.") from exc

    try:
        payload = response.json()
    except ValueError as exc:
        raise AIError(502, "SKILL_SAVE_BAD_RESPONSE", "The EduPulse service returned an invalid response.") from exc
    if not response.is_success:
        if not isinstance(payload, dict):
            payload = {}
        raise AIError(
            response.status_code if 400 <= response.status_code < 600 else 502,
            payload.get("code") or "SKILL_SAVE_FAILED",
            str(payload.get("error") or "The custom skill could not be saved."),
        )
    skill = payload.get("skill") if isinstance(payload, dict) else None
    if not isinstance(skill, dict) or not skill.get("id"):
        raise AIError(502, "SKILL_SAVE_BAD_RESPONSE", "The EduPulse service returned an invalid custom skill.")
    return {
        "type": "custom_skill_created",
        "id": str(skill["id"]),
        "name": str(skill.get("name") or name.strip()),
        "description": str(skill.get("description") or description.strip()),
        "action": str(skill.get("action") or action),
    }
