from app.core.errors import AIError


TOOL = {
    "name": "build_study_plan",
    "description": "Create a bounded day-by-day study schedule from a goal, available days, and daily study time.",
    "parameters": {
        "type": "object",
        "properties": {
            "goal": {
                "type": "string",
                "description": "The subject, exam, or learning goal.",
                "minLength": 3,
                "maxLength": 500,
            },
            "days": {
                "type": "integer",
                "description": "Number of days available for study.",
                "minimum": 1,
                "maximum": 90,
            },
            "minutesPerDay": {
                "type": "integer",
                "description": "Realistic study minutes available each day.",
                "minimum": 10,
                "maximum": 480,
            },
        },
        "required": ["goal", "days", "minutesPerDay"],
        "additionalProperties": False,
    },
}

_ACTIVITIES = (
    "Learn or review the core ideas",
    "Practise recall without notes",
    "Work through examples or problems",
    "Review mistakes and explain the ideas aloud",
)


async def execute(arguments, authorization):
    del authorization
    if not isinstance(arguments, dict):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Study plan details must be provided as an object.")
    goal = arguments.get("goal")
    days = arguments.get("days")
    minutes = arguments.get("minutesPerDay")
    if not isinstance(goal, str) or not 3 <= len(goal.strip()) <= 500:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide a study goal between 3 and 500 characters.")
    if isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= 90:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Choose between 1 and 90 study days.")
    if isinstance(minutes, bool) or not isinstance(minutes, int) or not 10 <= minutes <= 480:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Choose between 10 and 480 minutes per day.")

    schedule = [
        {
            "day": day,
            "minutes": minutes,
            "focus": _ACTIVITIES[(day - 1) % len(_ACTIVITIES)],
        }
        for day in range(1, days + 1)
    ]
    return {"type": "study_plan", "goal": goal.strip(), "days": schedule}
