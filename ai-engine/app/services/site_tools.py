"""The general chat assistant's website tool. It builds or changes the signed-in student's personal site through the
AI Site Studio on the server (POST /api/site-studio/ai-edit, as that student): the same strict harness, size and
rate limits, sanitizer, immutable version history, and admin approval before anything goes live. The chat never
writes site files itself."""
import re

import httpx

from ..core.config import settings

TOOL = {
    "name": "edit_my_site",
    "description": (
        "Create or change the signed-in student's personal website in the AI Site Studio: a static portfolio that "
        "shows their verified quizzes, results, achievements and blog posts. Saves a new draft version; it goes live "
        "only after the student submits it and an administrator approves it."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "instruction": {
                "type": "string",
                "description": (
                    "One complete design request for the site: what to create or change, in the student's words plus "
                    "any details from the conversation (style, colours, sections, order). At most 2000 characters."
                ),
            },
        },
        "required": ["instruction"],
    },
}

INSTRUCTIONS = (
    "edit_my_site builds or changes the student's own personal website (AI Site Studio). Use it when the student asks "
    "you to create, design, build, redesign or change their website, site, portfolio or homepage, with one complete "
    "instruction. It only saves a new DRAFT: tell the student what changed (from the tool's summary), that they can see "
    "and fine-tune it in the [AI Site Studio](/studio), and that it goes public only after they submit it and an "
    "administrator approves it. Never say the site is live unless the tool says so. The site's statistics always come "
    "from their verified records, so do not promise numbers. If the tool returns an error, explain it plainly."
)

_SITE_NOUN = r"(?:web\s?-?site|site|portfolio|home\s?page|landing\s+page|personal\s+page)"
_SITE_VERB = (
    r"(?:create|creat\w*|crate|make|build|design|redesign|generate|set\s+up|update|change|edit|improve|restyle|"
    r"rework|refresh|add|remove|put|show|bana\w*)"
)
_EXPLICIT = re.compile(
    rf"\b{_SITE_VERB}\b[^.?!\n]{{0,60}}\b(?:my|a|the|personal|own)\s+(?:[\w-]+\s+){{0,2}}?{_SITE_NOUN}\b"
    rf"|\bmy\s+(?:[\w-]+\s+){{0,2}}?{_SITE_NOUN}\b"
    rf"|\b{_SITE_NOUN}\s+(?:studio|builder)\b",
    re.IGNORECASE,
)
# A follow-up such as "make it darker" right after the assistant worked on the site.
_FOLLOW_UP_VERB = re.compile(
    r"\b(?:make|change|add|remove|move|use|put|turn|switch|try|show|hide|darker|lighter|bigger|smaller|instead)\b",
    re.IGNORECASE,
)


def site_request_is_explicit(message, history=()):
    """True when the student asks to create or change their own website (or follows up on that right away)."""
    text = message or ""
    if _EXPLICIT.search(text):
        return True
    if not history or getattr(history[-1], "role", None) != "assistant" or len(text) > 400:
        return False
    last_reply = getattr(history[-1], "text", "") or ""
    return bool(re.search(r"AI Site Studio|/studio\b", last_reply) and _FOLLOW_UP_VERB.search(text))


async def execute(arguments, authorization):
    instruction = " ".join(str((arguments or {}).get("instruction") or "").split())[:2000]
    if not instruction:
        return {"status": "error", "error": "Describe the website you want."}
    if not authorization:
        return {"status": "error", "error": "Sign in again before changing your website."}
    try:
        # The studio retries once inside, and each AI call has its own limit; this bounds the whole request.
        async with httpx.AsyncClient(timeout=90) as client:
            response = await client.post(
                f"{settings.EDUPULSE_API_URL.rstrip('/')}/site-studio/ai-edit",
                json={"prompt": instruction},
                headers={"Authorization": authorization},
            )
    except httpx.TimeoutException:
        return {"status": "error", "error": "Building the website took too long. Nothing was changed; please try again."}
    except httpx.RequestError:
        return {"status": "error", "error": "The AI Site Studio is not reachable right now."}
    try:
        data = response.json()
    except ValueError:
        data = {}
    if not response.is_success or not isinstance(data, dict):
        message = data.get("error") if isinstance(data, dict) else None
        if response.status_code == 404:
            message = "The AI Site Studio is not enabled yet."
        elif response.status_code == 403 and not message:
            message = "Only students can have a website in the AI Site Studio."
        return {"status": "error", "error": str(message or "The website could not be changed."), "code": (data or {}).get("code") if isinstance(data, dict) else None}
    site = data.get("site") or {}
    edit = data.get("edit") or {}
    return {
        "status": "updated",
        "versionNumber": edit.get("versionNumber"),
        "summary": edit.get("summary") or "",
        "siteStatus": site.get("status"),
        "isLive": bool(site.get("isLive")),
        "studioPath": "/studio",
        "livePath": site.get("livePath"),
        "note": "Saved as a new draft. It goes public only after the student submits it and an administrator approves it.",
    }
