"""The create_file tool: the assistant writes content and it becomes a downloadable file (PDF, Word,
Markdown, text, CSV, or JSON) saved to the user's Workspace through the EduPulse API."""
import asyncio
import csv
import io
import json
import re
import unicodedata

import httpx

from ..core.config import settings
from ..core.errors import AIError
from . import document_files

FORMATS = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "md": "text/markdown",
    "txt": "text/plain",
    "csv": "text/csv",
    "json": "application/json",
}
MAX_TITLE_CHARS = 160
# The Workspace keeps an item's text up to this length (server MAX_ARTIFACT_CONTENT_CHARS).
MAX_CONTENT_CHARS = 100_000
# More characters than this outside the PDF fonts' Latin set, and a PDF would be mostly "?".
MAX_UNSUPPORTED_PDF_CHARS = 20

TOOL = {
    "name": "create_file",
    "description": (
        "Create a downloadable file from content you write and save it to the user's EduPulse Workspace. "
        "Formats: pdf, docx (Word), md (Markdown), txt, csv, json. Use only when the user asks for a file, "
        "document, or export in one of these formats."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "title": {
                "type": "string",
                "description": "A short descriptive title; it also names the file.",
            },
            "format": {"type": "string", "enum": list(FORMATS)},
            "content": {
                "type": "string",
                "description": (
                    "The complete file content. For pdf, docx, and md: Markdown (headings, lists, tables, bold). "
                    "For txt: plain text. For csv: rows of comma-separated values with a header row. "
                    "For json: valid JSON."
                ),
            },
        },
        "required": ["title", "format", "content"],
    },
}

INSTRUCTIONS = """A file tool is available. When the user asks for a file or document (for example "make a PDF of these notes", "create a Markdown file", or "export this as a CSV"), write the complete content and call create_file with the format they asked for: pdf, docx, md, txt, csv, or json. If they ask for "a file" without a format, use pdf for documents and csv for tables.
- PDFs show Latin-script text only. For Urdu, Arabic, Chinese, or other scripts, use docx or md and say why.
- The file is saved to the user's Workspace and a link to it appears under your reply. After it succeeds, name the file and its format; never claim a file was created unless the tool result confirms it.
- To change a file, create a new one with the corrected content: files cannot be edited in place.
- If the user is asking how to read or write these formats in code, answer the question instead of creating a file."""

_FORMAT_WORDS = (
    r"(?:pdfs?|docx|word\s+(?:files?|documents?|docs?)|\.?md\b|markdown(?:\s+files?)?|text\s+files?|\.?txt|csv|json"
    r"|spreadsheet\s+files?)"
)
_FILE_REQUEST = re.compile(
    rf"\b(?:create|make|generate|export|save|convert|turn|give|prepare|produce|build|write|put|download|compile)\b"
    rf"[^.?!\n]{{0,80}}?\b{_FORMAT_WORDS}"
    rf"|\b(?:an?|the|this|that|my)\s+{_FORMAT_WORDS}\s+(?:files?|documents?|version|copy|export)\s+(?:of|for|with|about|from|containing)\b"
    rf"|\b(?:as|into|to|in)\s+(?:an?\s+)?{_FORMAT_WORDS}(?:\s+(?:files?|format|documents?))?\s*[.!?]?\s*$"
    r"|\bdownloadable\s+(?:files?|documents?|copy|version)\b"
    r"|\b(?:create|make|generate|give\s+me)\s+(?:me\s+)?an?\s+(?:files?|documents?)\b",
    re.IGNORECASE,
)
def file_request_is_explicit(message, history=()):
    """The user asks for a file in a supported format (the model still decides whether to make one)."""
    return bool(_FILE_REQUEST.search(message))


def _filename(title, extension):
    ascii_title = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii")
    stem = re.sub(r"[^A-Za-z0-9]+", "-", ascii_title).strip("-").lower()[:60].strip("-")
    return f"{stem or 'document'}.{extension}"


def _render(title, file_format, content):
    if file_format == "pdf":
        return document_files.pdf_bytes(title, content)
    if file_format == "docx":
        return document_files.docx_bytes(title, content)
    if file_format == "json":
        try:
            value = json.loads(content)
        except ValueError as exc:
            raise AIError(400, "FILE_INVALID_JSON", f"The JSON content is not valid: {exc}.") from exc
        return (json.dumps(value, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    text = content.replace("\r\n", "\n").strip("\n") + "\n"
    if file_format == "csv":
        rows = list(csv.reader(io.StringIO(text)))
        if not rows or not any(cell.strip() for cell in rows[0]):
            raise AIError(400, "FILE_INVALID_CSV", "The CSV content needs a header row.")
    return text.encode("utf-8")


async def _save(data, filename, file_format, title, authorization, thread_id, source_text):
    form = {"title": title, "source": "ai"}
    if thread_id:
        form["threadId"] = thread_id
    if source_text:
        form["content"] = source_text
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(
                f"{settings.EDUPULSE_API_URL.rstrip('/')}/artifacts/upload",
                headers={"Authorization": authorization},
                data=form,
                files={"file": (filename, data, FORMATS[file_format])},
            )
    except httpx.TimeoutException as exc:
        raise AIError(504, "FILE_SAVE_TIMEOUT", "Saving the file took too long. Please try again.") from exc
    except httpx.RequestError as exc:
        raise AIError(503, "FILE_SAVE_UNAVAILABLE", "The Workspace is currently unavailable.") from exc
    try:
        result = response.json()
    except ValueError:
        result = {}
    if not response.is_success or not isinstance(result, dict) or not isinstance(result.get("artifact"), dict):
        detail = result.get("error") if isinstance(result, dict) else None
        code = result.get("code") if isinstance(result, dict) else None
        raise AIError(response.status_code if response.status_code >= 400 else 502,
                      code or "FILE_SAVE_FAILED", str(detail or "The file could not be saved to your Workspace."))
    return result["artifact"]


async def execute(arguments, authorization, *, thread_id=None):
    """Renders the file and saves it to the signed-in user's Workspace."""
    if not authorization:
        raise AIError(401, "FILE_AUTH_REQUIRED", "Sign in before creating files.")
    arguments = arguments or {}
    title = " ".join(str(arguments.get("title") or "").split())[:MAX_TITLE_CHARS]
    file_format = str(arguments.get("format") or "").lower().lstrip(".")
    file_format = {"markdown": "md", "word": "docx", "text": "txt"}.get(file_format, file_format)
    content = str(arguments.get("content") or "")
    if not title:
        raise AIError(400, "FILE_TITLE_REQUIRED", "Give the file a short title.")
    if file_format not in FORMATS:
        raise AIError(400, "FILE_FORMAT_UNSUPPORTED", "Use one of these formats: pdf, docx, md, txt, csv, json.")
    if not content.strip():
        raise AIError(400, "FILE_CONTENT_REQUIRED", "Write the file's content first.")
    if len(content) > MAX_CONTENT_CHARS:
        raise AIError(413, "FILE_TOO_LONG", f"Keep the content under {MAX_CONTENT_CHARS:,} characters.")
    if file_format == "pdf" and document_files.unsupported_pdf_chars(f"{title}\n{content}") > MAX_UNSUPPORTED_PDF_CHARS:
        raise AIError(
            422, "PDF_SCRIPT_UNSUPPORTED",
            "This text uses characters PDF files made here cannot show (such as Urdu, Arabic, or Chinese). "
            "Create a docx or md file instead.",
        )
    data = await asyncio.to_thread(_render, title, file_format, content)
    filename = _filename(title, file_format)
    # PDF and Word files keep their Markdown as the item's text, for search, previews, and "@" pins.
    source_text = content if file_format in ("pdf", "docx") else ""
    artifact = await _save(data, filename, file_format, title, authorization, thread_id, source_text)
    return {
        "status": "created",
        "artifact": {
            "id": artifact.get("_id"),
            "title": artifact.get("title"),
            "type": artifact.get("type"),
            "version": artifact.get("version"),
        },
        "filename": filename,
        "format": file_format,
        "note": "Saved to the user's Workspace; a link to the file appears under your reply.",
    }
