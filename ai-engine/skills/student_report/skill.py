"""Student Report skill (admins only): a full, downloadable PDF progress report of one student.

The API server gathers every record live, writes the PDF and saves it to the admin's Workspace; it checks the
caller's role and permissions on every call (students and teachers are refused, and an admin only sees the
students their permissions cover). This skill is only offered to an Admin's chat.
"""
import re

import httpx

from app.core.config import settings

AGENT_HEADER = "X-Feham-Agent"
OBJECT_ID = re.compile(r"^[a-f0-9]{24}$", re.IGNORECASE)

TOOL = {
    "name": "generate_student_report",
    "description": (
        "Make a full, detailed, downloadable PDF progress report of ONE student from live data: profile, quiz "
        "attempts with scores, chart and trend, quizzes created, courses, results and CGPA, attendance by course, "
        "assignments and exams, timetable, activity, AI Site Studio, record history, and strengths and concerns. "
        "Saves it to the admin's Workspace and shows a download card. Use it when the admin asks for a report, a "
        "progress report, full details, a profile export or anything to download about a student."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "userId": {"type": "string", "description": "The student's account id (from search_users)."},
            "email": {"type": "string", "description": "Or the student's email, personal email or roll number."},
        },
    },
}


async def execute(arguments, authorization, context=None):
    arguments = arguments if isinstance(arguments, dict) else {}
    body = {key: str(arguments[key]).strip() for key in ("userId", "email") if arguments.get(key)}
    if not body:
        return {"error": "Say which student: their id from search_users, or their email or roll number.", "code": "TARGET_REQUIRED"}
    thread_id = (context or {}).get("threadId")
    if isinstance(thread_id, str) and OBJECT_ID.match(thread_id):
        body["threadId"] = thread_id
    url = f"{settings.EDUPULSE_API_URL.rstrip('/')}/admin-agent/tools/generate_student_report"
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(
                url, json={"arguments": body},
                headers={"Authorization": authorization, AGENT_HEADER: "chat"},
            )
    except httpx.TimeoutException:
        return {"error": "Making the report took too long. Please try again.", "code": "REPORT_TIMEOUT"}
    except httpx.RequestError:
        return {"error": "The Feham server is not reachable right now.", "code": "REPORT_UNAVAILABLE"}
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code >= 400 or not isinstance(data, dict):
        detail = data.get("error") if isinstance(data, dict) else None
        code = data.get("code") if isinstance(data, dict) else None
        return {"error": str(detail or f"The report could not be made (HTTP {response.status_code})."), "code": code or "REPORT_FAILED"}
    return data
