"""Generate safe educational visuals with the Nova Hugging Face Space."""
import asyncio
import logging
import re
import tempfile
from pathlib import Path

import httpx
from gradio_client import Client

from ..core.config import settings

log = logging.getLogger("edupulse.image")

IMAGE_SPACE = "hassanshah9153/nova-img-gen"
IMAGE_API = "/generate_image"
IMAGE_TIMEOUT_SECONDS = settings.IMAGE_GENERATION_TIMEOUT_SECONDS
MAX_PROMPT_CHARS = 2000
MAX_CAPTION_CHARS = 300
MAX_IMAGE_BYTES = 8 * 1024 * 1024

TOOL = {
    "name": "generate_educational_diagram",
    "description": (
        "Generates an educational diagram, chart, flowchart, visual sketch, or illustration "
        "only when the user explicitly asks for a visual."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "prompt": {
                "type": "string",
                "description": (
                    "Detailed prompt describing the educational diagram or visual needed, "
                    "including labels and layout where useful."
                ),
            },
            "caption_context": {
                "type": "string",
                "description": "A short, one-sentence context of what this visual explains.",
            },
        },
        "required": ["prompt", "caption_context"],
    },
}

INSTRUCTIONS = (
    "Use generate_educational_diagram only when the user explicitly asks for a drawing, diagram, "
    "chart, flowchart, sketch, illustration, picture, or other visual. Never use it just because the "
    "user asks to generate a quiz, write a summary, or explain a topic, and call it at most once per "
    "message. Keep the visual educational and focused on the user's requested concept. The prompt is "
    "sent to a third-party image service, so never include names, contact details, grades, or other "
    "personal information in it. After it succeeds, the app displays the image with your reply: "
    "explain what it shows, without pasting its URL or markdown image syntax. If it fails, say that "
    "the image could not be generated and continue helpfully."
)

# The trigger attaches the tool only when the message itself explicitly asks for a visual. Each
# pattern below is one way of asking; everything else (quizzes, summaries, questions about an
# attached image, idioms such as "draw a conclusion") must not attach it.
_VISUAL_NOUN = (
    r"(?:diagrams?|charts?|flow\s?charts?|mind\s?maps?|concept\s+maps?|infographics?|"
    r"illustrations?|pictures?|images?|visuals?|graphics?|sketch(?:es)?|drawings?|figures?)"
)
# "picture" and "image" usually name an attachment after a preposition ("as an image"), so the
# prepositional patterns only accept nouns that are rarely used that way.
_DIAGRAM_NOUN = (
    r"(?:diagrams?|charts?|flow\s?charts?|mind\s?maps?|concept\s+maps?|infographics?|"
    r"illustrations?|visuals?|sketch(?:es)?|drawings?)"
)
_CODING_TOOL = (
    r"(?:python|java(?:script)?|typescript|react|html|css|sql|matplotlib|seaborn|plotly|"
    r"chart\.?js|d3(?:\.js)?|excel|power\s?point|google\s+(?:sheets|docs|slides)|latex|tikz|"
    r"mermaid|graphviz|tkinter|pygame|turtle|opencv)"
)
# The noun must be a whole word that does not modify another noun ("image processing", "figure of
# speech"), does not refer to an existing file ("the image I uploaded"), and is not something the
# user wants written in code ("a bar chart in Python").
_NOUN_END = (
    r"(?![\w-])"
    r"(?!\s+(?:of\s+speech|out|processing|recognition|classification|descriptions?|captions?|"
    r"analysis|questions?|quiz(?:zes)?|notes|summary|based|cards?|files?|formats?|sizes?|"
    r"resolution|editor|editing|prompts?|data|types?)\b)"
    r"(?!\s+(?:that\s+|which\s+)?(?:i|you)\s+(?:uploaded|attached|sent|shared|gave|posted)\b)"
    rf"(?!(?:\s+[\w'.-]+){{0,4}}?\s+(?:in|using|with|via)\s+{_CODING_TOOL}\b)"
)
# Words allowed between a verb and its visual noun are determiners and modifiers; these words
# instead make the noun the object of a preposition or name a text artifact, as in
# "generate flashcards from this diagram".
_GAP_STOP = (
    r"(?:about|on|of|in|into|for|from|to|with|without|using|based|by|at|as|like|regarding|than|and|"
    r"or|this|that|these|those|my|your|our|his|her|their|its|you|u|which|what|how|why|where|when|it|"
    r"them|sure|help|feedback|comments?|examples?|attached|uploaded|quiz(?:zes)?|tests?|exams?|"
    r"summar(?:y|ies)|essays?|paragraphs?|notes?|explanations?|stor(?:y|ies)|reports?|lists?|"
    r"questions?|mcqs?|flashcards?|answers?|outlines?|tables?|descriptions?|captions?|plans?|"
    r"lessons?|assignments?|worksheets?|code|programs?|scripts?)"
)
_GAP = rf"(?:,?\s+(?!{_GAP_STOP}\b)[\w'-]+){{0,4}},?\s+"
_CREATE_VERB = (
    r"(?:generate|create|make|draw|sketch|illustrate|visuali[sz]e|render|produce|design|build|"
    r"prepare|give|show|provide|send\s+(?:me|us)|(?:need|want)(?=\s+(?:a|an|some|\d+)\b))"
)
_NOT_A_DRAWING = (
    r"(?:(?:a|an|the|some|any)\s+)?(?:conclusions?|attention|comparisons?|parallels?|"
    r"inferences?|lessons?|insights?|connections?|distinctions?|blanks?|lots|straws?|breath|"
    r"support|inspiration|criticism|interest|crowds?)\b"
    r"|(?:on|upon|up|out|from|in|into|near|back|to|of|for|about|with|and|or|is|was|are|were|that|"
    r"which|by|at|anything|nothing)\b"
)
_EXPLICIT_VISUAL_REQUESTS = [
    # "Draw mitosis", "Sketch the water cycle", "Visualize how bubble sort works".
    re.compile(
        rf"(?<!\ba )(?<!\bthe )\b(?:draw|sketch|visuali[sz]e)\b(?:\s+(?:me|us))?\s+(?!{_NOT_A_DRAWING})\w",
        re.IGNORECASE,
    ),
    # "Generate a binary tree diagram", "Show me a flowchart of …", "I need a diagram of …".
    re.compile(rf"\b{_CREATE_VERB}\b{_GAP}{_VISUAL_NOUN}{_NOUN_END}", re.IGNORECASE),
    # "Explain the Krebs cycle with a diagram".
    re.compile(
        r"\b(?:with|using|via|including)\s+(?:the\s+help\s+of\s+)?(?:a|an|some)\s+"
        rf"(?:[\w'-]+\s+){{0,3}}?{_VISUAL_NOUN}{_NOUN_END}",
        re.IGNORECASE,
    ),
    # "Turn these steps into a flowchart", "Show the TCP handshake as a flowchart".
    re.compile(
        r"\b(?:into|as|in\s+the\s+form\s+of)\s+(?:a|an)\s+"
        rf"(?:[\w'-]+\s+){{0,3}}?{_DIAGRAM_NOUN}{_NOUN_END}",
        re.IGNORECASE,
    ),
    # "Illustrate the layers of the earth in a diagram".
    re.compile(
        r"\b(?:show|explain|present|display|represent|depict|illustrate|summari[sz]e|teach)\b"
        rf"[^.?!]{{0,80}}?\bin\s+(?:a|an)\s+(?:[\w'-]+\s+){{0,3}}?{_DIAGRAM_NOUN}{_NOUN_END}",
        re.IGNORECASE,
    ),
]
# "Don't draw anything", "No need to make a diagram", "I can't visualize how …".
_NEGATED_BEFORE = re.compile(
    r"\b(?:don'?t|do\s+not|doesn'?t|does\s+not|didn'?t|can'?t|cannot|can\s+not|couldn'?t|won'?t|"
    r"wouldn'?t|shouldn'?t|never|not|no\s+need\s+to|without|instead\s+of|rather\s+than)"
    r"(?:\s+\w+){0,2}\s*$",
    re.IGNORECASE,
)
# "Write code to draw a house with turtle" asks for code, not an image.
_CODE_REQUEST = re.compile(r"\b(?:code|program|script|function)\s+(?:to|that|which)\b", re.IGNORECASE)
_BLOCKED_CONTENT = re.compile(
    r"\b(?:porn(?:ographic)?|explicit sexual|sexual fetish|nude|nudity|"
    r"self[- ]?harm|suicide method|graphic gore|torture)\b",
    re.IGNORECASE,
)


def image_request_is_explicit(message: str) -> bool:
    """True only when the message itself explicitly asks for a drawing, diagram, chart, or other visual."""
    text = " ".join((message or "").replace("\u2019", "'").split())
    if _CODE_REQUEST.search(text):
        return False
    return any(
        not _NEGATED_BEFORE.search(text[:match.start()])
        for pattern in _EXPLICIT_VISUAL_REQUESTS
        for match in pattern.finditer(text)
    )


# A short reply that accepts an offer or asks to retry: "yes", "plz try again", "ok do it", "retry".
_FOLLOW_UP = re.compile(
    r"^\W*(?:yes|yeah|yep|yup|ok(?:ay)?|sure|please|plz|pls|haan|han|ji|go\s+ahead|do\s+it|again|retry)\b"
    r"|\b(?:try\s+(?:it\s+|that\s+)?again|retry|one\s+more\s+time|do\s+it\s+again|regenerate)\b",
    re.IGNORECASE,
)
_DECLINED = re.compile(r"^\W*(?:no|nope|nah|nahi|nahin|stop|cancel|never\s*mind)\b", re.IGNORECASE)
_ASSISTANT_MENTIONS_VISUAL = re.compile(
    r"\b(?:images?|diagrams?|visuals?|pictures?|illustrations?|drawings?|sketch(?:es)?|charts?|flow\s?charts?)\b",
    re.IGNORECASE,
)


def image_follow_up_is_needed(message: str, history) -> bool:
    """True for a short "yes" / "try again" right after the assistant offered, made, or failed to make a
    visual that the user explicitly asked for a few turns earlier. Without this the follow-up has no image
    tool, and the model wrongly tells the user it cannot make images."""
    text = " ".join((message or "").replace("\u2019", "'").split())
    if not history or getattr(history[-1], "role", None) != "assistant" or len(text) > 200:
        return False
    if _DECLINED.search(text) or not any(
        not _NEGATED_BEFORE.search(text[:match.start()]) for match in _FOLLOW_UP.finditer(text)
    ):
        return False
    last_reply = getattr(history[-1], "text", "") or ""
    if not _ASSISTANT_MENTIONS_VISUAL.search(last_reply):
        return False
    if "?" in last_reply:  # the assistant offered a visual ("Want me to draw a diagram?"): "yes" accepts it
        return True
    return any(
        getattr(turn, "role", None) == "user" and image_request_is_explicit(getattr(turn, "text", ""))
        for turn in history[-6:]
    )


def extract_image_path(result):
    """Find a local image path in common Gradio output shapes."""
    if isinstance(result, (str, Path)):
        return str(result)
    if isinstance(result, dict):
        for key in ("image", "path", "filepath", "file", "url"):
            if key in result:
                path = extract_image_path(result[key])
                if path:
                    return path
        for value in result.values():
            path = extract_image_path(value)
            if path:
                return path
    elif isinstance(result, (tuple, list)):
        for value in result:
            path = extract_image_path(value)
            if path:
                return path
    return None


def image_format(data: bytes):
    """(extension, MIME type) from the file signature, matching the server's upload check."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg", "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp", "image/webp"
    return None


def _predict_image(prompt: str) -> bytes | None:
    """Run the Space and return the generated image's bytes, or None if it returned no image."""
    with tempfile.TemporaryDirectory(prefix="edupulse-image-", ignore_cleanup_errors=True) as download_dir:
        client = Client(IMAGE_SPACE, verbose=False, download_files=download_dir)
        try:
            job = client.submit(prompt, api_name=IMAGE_API)
            try:
                result = job.result(timeout=IMAGE_TIMEOUT_SECONDS)
            except TimeoutError:
                job.cancel()  # Drops the request if it is still queued on the Space.
                raise
        finally:
            client.close()  # Stops the client's heartbeat thread and its open connection.
        image_path = extract_image_path(result)
        if not image_path:
            return None
        path = Path(image_path).resolve()
        # Read only the file downloaded for this request, never another path the Space names.
        if not path.is_file() or not path.is_relative_to(Path(download_dir).resolve()):
            return None
        with path.open("rb") as image_file:
            return image_file.read(MAX_IMAGE_BYTES + 1)


async def execute(arguments, authorization: str | None):
    prompt = str((arguments or {}).get("prompt") or "").strip()
    caption = " ".join(str((arguments or {}).get("caption_context") or "").split())
    if not prompt or len(prompt) > MAX_PROMPT_CHARS or not caption or len(caption) > MAX_CAPTION_CHARS:
        return {
            "status": "error",
            "error": "Provide a concise educational visual prompt and a one-sentence caption.",
        }
    if _BLOCKED_CONTENT.search(f"{prompt}\n{caption}"):
        return {
            "status": "error",
            "error": "I can only generate safe educational visuals. Please revise the visual prompt.",
        }
    if not authorization:
        return {"status": "error", "error": "Sign in before generating and saving an educational visual."}

    try:
        image_bytes = await asyncio.wait_for(
            asyncio.to_thread(_predict_image, prompt),
            timeout=IMAGE_TIMEOUT_SECONDS,
        )
    except TimeoutError:
        return {"status": "error", "error": "The image service timed out. Please try again."}
    except Exception as exc:
        log.warning("Hugging Face image generation failed: %s", type(exc).__name__)
        return {"status": "error", "error": "The image service could not generate that visual. Please try again."}

    if not image_bytes:
        return {"status": "error", "error": "The image service returned no image file."}
    if len(image_bytes) > MAX_IMAGE_BYTES:
        return {"status": "error", "error": "The generated image exceeds the 8 MB limit."}
    detected = image_format(image_bytes)
    if not detected:
        return {"status": "error", "error": "The image service returned an unsupported image format."}
    extension, content_type = detected

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(
                f"{settings.EDUPULSE_API_URL.rstrip('/')}/media/upload",
                headers={"Authorization": authorization},
                files={"imageFile": (f"educational-visual.{extension}", image_bytes, content_type)},
            )
    except httpx.TimeoutException:
        return {"status": "error", "error": "Saving the generated image timed out. Please try again."}
    except httpx.RequestError:
        return {"status": "error", "error": "The EduPulse server could not save the generated image."}

    try:
        uploaded = response.json()
    except ValueError:
        uploaded = {}
    if not isinstance(uploaded, dict):
        uploaded = {}
    if not response.is_success or not uploaded.get("imageUrl"):
        return {
            "status": "error",
            "error": uploaded.get("error") or "The EduPulse server could not save the generated image.",
        }
    return {
        "status": "success",
        "imageUrl": uploaded["imageUrl"],
        "caption": caption,
    }
