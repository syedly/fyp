"""Admin assistant: find any student or teacher and read their complete Feham record.

Thin bridge to the Feham server (/api/admin-ai/people). The server does the search, builds the record and applies
the admin's permissions (department coordinators see only their department). Read-only.
"""
from urllib.parse import quote

import httpx

from app.core.config import settings
from app.core.errors import AIError

TOOL = {
    "name": "admin_people_records",
    "description": (
        "Admin only. Find students or teachers in the Feham database from anything the admin typed: a full or partial "
        "name, email, roll number, registration number, faculty id, employee id, CNIC, phone or admission application "
        "number. action='find' searches (and returns the full record when exactly one person matches); "
        "action='record' returns the complete record of one person by personId: account, academic details, personal "
        "and admission data, attendance, marks, GPA/CGPA, early-warning standing, applications and leave, record "
        "history; for teachers employment, qualifications, teaching load, course assignments and attendance. "
        "Every result has reportPage, an in-app page with the full report and a PDF download. Read-only."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": ["find", "record"], "description": "find = search; record = full record of personId."},
            "query": {"type": "string", "description": "Only the person's name or id as the admin wrote it, e.g. 'syed hassan' or 'BSCS-F27-12' (not the whole request). Needed for find."},
            "role": {"type": "string", "enum": ["Student", "Teacher", "Any"], "description": "Limit the search to students or teachers."},
            "personId": {"type": "string", "description": "The person's id (_id from a find result). Needed for record."},
        },
        "required": ["action"],
        "additionalProperties": False,
    },
}


async def _get(client, path, authorization):
    url = f"{settings.EDUPULSE_API_URL.rstrip('/')}{path}"
    try:
        response = await client.get(url, headers={"Authorization": authorization})
    except httpx.TimeoutException as exc:
        raise AIError(504, "ADMIN_DATA_TIMEOUT", "Loading the record took too long. Please try again.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "ADMIN_DATA_UNAVAILABLE", "The Feham server is unavailable.") from exc
    try:
        body = response.json()
    except ValueError:
        body = {}
    if not isinstance(body, dict):
        body = {}
    if not response.is_success:
        raise AIError(response.status_code if 400 <= response.status_code < 600 else 502,
                      body.get("code") or "ADMIN_DATA_FAILED", str(body.get("error") or "The record could not be loaded."))
    return body


async def execute(arguments, authorization):
    if not isinstance(arguments, dict) or arguments.get("action") not in ("find", "record"):
        raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Use action find (with query) or record (with personId).")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AIError(401, "SKILL_AUTH_REQUIRED", "Sign in again before looking up records.")

    async with httpx.AsyncClient(timeout=40) as client:
        if arguments["action"] == "record":
            person_id = str(arguments.get("personId") or "").strip()
            if len(person_id) != 24:
                raise AIError(400, "SKILL_INVALID_ARGUMENTS", "personId must be the 24-character id from a find result.")
            return await _get(client, f"/admin-ai/people/{quote(person_id)}", authorization)

        query = str(arguments.get("query") or "").strip()[:80]
        if len(query) < 2:
            raise AIError(400, "SKILL_INVALID_ARGUMENTS", "Give at least 2 characters to search for.")
        role = arguments.get("role")
        path = f"/admin-ai/people?q={quote(query)}&limit=10"
        if role in ("Student", "Teacher"):
            path += f"&role={role}"
        found = await _get(client, path, authorization)
        items = found.get("items") or []
        result = {"query": query, "count": len(items), "matches": items}
        if not items:
            result["note"] = ("Nobody in the admin's access matches. Say so and ask for the roll number, faculty id "
                              "or another spelling; never describe a person from memory.")
        elif any(item.get("match") == "close" for item in items):
            result["note"] = ("No exact match: these names are spelled close to the query. Show them and ask the admin "
                              "to confirm which person they mean before giving details.")
        if len(items) == 1:
            result["record"] = await _get(client, f"/admin-ai/people/{quote(str(items[0]['_id']))}", authorization)
        return result
