"""Admin assistant: AI help with teacher allocation.

Thin bridge to the Feham server (/api/admin-ai/allocation). The server finds course offerings without a primary
teacher, ranks eligible teachers with the same rules as the Assign Teachers screen (department fit, specialties,
workload limit), and assigns through the same service, so every rule and permission still applies.
"""
import httpx

from app.core.config import settings
from app.core.errors import AIError

TOOL = {
    "name": "admin_teacher_allocation",
    "description": (
        "Admin only. Teacher course allocation. action='find_gaps' lists course offerings that have no primary "
        "teacher yet (optionally filtered by query: course code or title, program, section, department or term) "
        "with the best-ranked eligible teachers for each (specialty match, workload before/after, limit, available). "
        "action='assign' assigns one teacher to one offering (offeringId and teacherId from find_gaps). Only assign "
        "after the admin has confirmed that exact teacher for that exact course."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": ["find_gaps", "assign"]},
            "query": {"type": "string", "description": "Optional filter for find_gaps, e.g. 'BSCS 1', 'CS-101', 'Computer Science'."},
            "limit": {"type": "integer", "description": "How many open offerings to return (1-25, default 10)."},
            "offeringId": {"type": "string", "description": "For assign: offeringId from find_gaps."},
            "teacherId": {"type": "string", "description": "For assign: teacherId of the chosen candidate."},
            "instructorRole": {"type": "string", "enum": ["Primary", "Assistant"]},
            "overrideWorkload": {"type": "boolean", "description": "Only when the admin explicitly accepts going over the teacher's workload limit."},
            "overrideReason": {"type": "string", "description": "Reason the admin gave for the workload override."},
        },
        "required": ["action"],
        "additionalProperties": False,
    },
}


def _fail(response):
    try:
        body = response.json()
    except ValueError:
        body = {}
    if not isinstance(body, dict):
        body = {}
    return AIError(response.status_code if 400 <= response.status_code < 600 else 502,
                   body.get("code") or "ALLOCATION_FAILED", str(body.get("error") or "The allocation request failed."))


async def execute(arguments, authorization):
    if not isinstance(arguments, dict) or arguments.get("action") not in ("find_gaps", "assign"):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Use action find_gaps or assign.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before managing allocations.")
    base = settings.EDUPULSE_API_URL.rstrip("/")
    headers = {"Authorization": authorization}
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            if arguments["action"] == "find_gaps":
                params = {"limit": max(1, min(int(arguments.get("limit") or 10), 25))}
                if arguments.get("query"):
                    params["q"] = str(arguments["query"])[:80]
                response = await client.get(f"{base}/admin-ai/allocation/gaps", headers=headers, params=params)
            else:
                payload = {
                    "offeringId": str(arguments.get("offeringId") or ""),
                    "teacherId": str(arguments.get("teacherId") or ""),
                }
                if arguments.get("instructorRole") in ("Primary", "Assistant"):
                    payload["instructorRole"] = arguments["instructorRole"]
                if arguments.get("overrideWorkload") is True:
                    payload["overrideWorkload"] = True
                    payload["overrideReason"] = str(arguments.get("overrideReason") or "Approved by admin in Feham AI chat")[:300]
                response = await client.post(f"{base}/admin-ai/allocation/assign", headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        raise AIError(504, "ALLOCATION_TIMEOUT", "The allocation request took too long. Please try again.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "ALLOCATION_UNAVAILABLE", "The Feham server is unavailable.") from exc
    if not response.is_success:
        raise _fail(response)
    try:
        return response.json()
    except ValueError as exc:
        raise AIError(502, "ALLOCATION_BAD_RESPONSE", "The Feham server returned invalid data.") from exc
