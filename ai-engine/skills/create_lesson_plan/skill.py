from app.core.errors import AIError


TOOL = {
    "name": "create_lesson_plan",
    "description": "Prepare a timed lesson-plan outline from a topic, grade level, and lesson duration.",
    "parameters": {
        "type": "object",
        "properties": {
            "topic": {
                "type": "string",
                "description": "The subject or lesson topic.",
                "minLength": 3,
                "maxLength": 500,
            },
            "gradeLevel": {
                "type": "string",
                "description": "Grade, age group, or learner level.",
                "minLength": 2,
                "maxLength": 100,
            },
            "durationMinutes": {
                "type": "integer",
                "description": "Total lesson duration in minutes.",
                "minimum": 15,
                "maximum": 180,
            },
            "objectives": {
                "type": "array",
                "description": "Optional learning objectives supplied by the teacher.",
                "items": {"type": "string", "minLength": 3, "maxLength": 200},
                "maxItems": 5,
            },
        },
        "required": ["topic", "gradeLevel", "durationMinutes"],
        "additionalProperties": False,
    },
}


async def execute(arguments, authorization):
    del authorization
    if not isinstance(arguments, dict):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Lesson-plan details must be provided as an object.")
    topic = arguments.get("topic")
    level = arguments.get("gradeLevel")
    duration = arguments.get("durationMinutes")
    objectives = arguments.get("objectives", [])
    if not isinstance(topic, str) or not 3 <= len(topic.strip()) <= 500:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide a lesson topic between 3 and 500 characters.")
    if not isinstance(level, str) or not 2 <= len(level.strip()) <= 100:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide a learner level between 2 and 100 characters.")
    if isinstance(duration, bool) or not isinstance(duration, int) or not 15 <= duration <= 180:
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Choose a lesson duration between 15 and 180 minutes.")
    if not isinstance(objectives, list) or len(objectives) > 5 or any(
        not isinstance(item, str) or not 3 <= len(item.strip()) <= 200 for item in objectives
    ):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Provide up to five valid learning objectives.")

    segments = [
        ("Warm-up and prior knowledge", 0.15),
        ("Explain and model the key ideas", 0.30),
        ("Guided practice", 0.25),
        ("Independent practice", 0.20),
        ("Check understanding and close", 0.10),
    ]
    minutes = [max(1, round(duration * share)) for _, share in segments]
    minutes[-1] += duration - sum(minutes)
    return {
        "type": "lesson_plan_outline",
        "topic": topic.strip(),
        "gradeLevel": level.strip(),
        "durationMinutes": duration,
        "objectives": [item.strip() for item in objectives],
        "segments": [
            {"activity": activity, "minutes": allotted}
            for (activity, _), allotted in zip(segments, minutes)
        ],
    }
