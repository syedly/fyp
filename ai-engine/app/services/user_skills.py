import httpx

from ..core.config import settings
from ..core.errors import AIError

_ALLOWED_ACTIONS = {
    "none",
    "create_quiz",
    "get_my_learning_data",
    "build_study_plan",
    "create_lesson_plan",
}


async def get_active_user_skills(authorization):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before loading your enabled skills.")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                f"{settings.EDUPULSE_API_URL.rstrip('/')}/skills/active",
                headers={"Authorization": authorization},
            )
    except httpx.TimeoutException as exc:
        raise AIError(504, "SKILL_CONFIG_TIMEOUT", "Loading your enabled skills took too long.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "SKILL_CONFIG_UNAVAILABLE", "Your enabled skills could not be loaded.") from exc

    try:
        payload = response.json()
    except ValueError as exc:
        raise AIError(502, "SKILL_CONFIG_BAD_RESPONSE", "The EduPulse service returned invalid skill settings.") from exc
    if not response.is_success or not isinstance(payload, dict):
        message = payload.get("error") if isinstance(payload, dict) else None
        code = payload.get("code") if isinstance(payload, dict) else None
        raise AIError(
            response.status_code if not response.is_success else 502,
            code or "SKILL_CONFIG_FAILED",
            str(message or "Your enabled skills could not be loaded."),
        )

    enabled = payload.get("enabledBuiltIns")
    custom_skills = payload.get("customSkills")
    if not isinstance(enabled, list) or not isinstance(custom_skills, list):
        raise AIError(502, "SKILL_CONFIG_BAD_RESPONSE", "The EduPulse service returned invalid skill settings.")
    if any(not isinstance(skill_id, str) for skill_id in enabled):
        raise AIError(502, "SKILL_CONFIG_BAD_RESPONSE", "The EduPulse service returned invalid built-in skills.")

    cleaned_custom = []
    for skill in custom_skills[:20]:
        if not isinstance(skill, dict):
            raise AIError(502, "SKILL_CONFIG_BAD_RESPONSE", "The EduPulse service returned an invalid custom skill.")
        name = skill.get("name")
        description = skill.get("description")
        instructions = skill.get("instructions")
        action = skill.get("action")
        if (
            not isinstance(name, str) or len(name) > 60
            or not isinstance(description, str) or len(description) > 240
            or not isinstance(instructions, str) or len(instructions) > 2000
            or action not in _ALLOWED_ACTIONS
        ):
            raise AIError(502, "SKILL_CONFIG_BAD_RESPONSE", "The EduPulse service returned an invalid custom skill.")
        cleaned_custom.append({
            "name": name,
            "description": description,
            "instructions": instructions,
            "action": action,
        })
    return {
        "enabledBuiltIns": list(dict.fromkeys(enabled)),
        "customSkills": cleaned_custom,
    }
