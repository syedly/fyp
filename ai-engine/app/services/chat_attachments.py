import asyncio
import io
import re
import zipfile
from dataclasses import dataclass
from pathlib import PurePath
from xml.etree import ElementTree

from fastapi import UploadFile
from google.genai import types

from ..core.errors import AIError
from .pdf_parser import extract_text_from_pdf

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_TOTAL_FILE_BYTES = 20 * 1024 * 1024
MAX_FILES = 5
MAX_TEXT_CHARS = 30000
IMAGE_MIME_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}
TEXT_EXTENSIONS = {".txt", ".md", ".csv", ".json"}
DOC_EXTENSIONS = {".docx", ".pptx"}


@dataclass
class ChatAttachment:
    name: str
    mime_type: str
    data: bytes
    text: str | None = None


def _docx_text(data: bytes, extension: str) -> str:
    target = "word/document.xml" if extension == ".docx" else None
    pieces = []
    total_uncompressed_bytes = 0
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = [target] if target else sorted(
                name for name in archive.namelist()
                if re.fullmatch(r"ppt/slides/slide\d+\.xml", name)
            )
            for name in names:
                info = archive.getinfo(name)
                total_uncompressed_bytes += info.file_size
                if total_uncompressed_bytes > 20 * 1024 * 1024:
                    raise AIError(413, "ATTACHMENT_TOO_LARGE", "The uncompressed document content is too large.")
                root = ElementTree.fromstring(archive.read(name))
                pieces.extend(node.text or "" for node in root.iter() if node.tag.rsplit("}", 1)[-1] == "t")
    except AIError:
        raise
    except (KeyError, OSError, zipfile.BadZipFile, ElementTree.ParseError):
        raise AIError(422, "INVALID_ATTACHMENT", "Could not read that DOCX or PPTX file.")
    return "\n".join(pieces)


def document_text(data: bytes, extension: str, max_pdf_chars: int | None = None) -> str | None:
    """The text of a PDF, DOCX, PPTX, or plain-text file, or None for other types (such as images)."""
    if extension == ".pdf":
        return extract_text_from_pdf(data, max_pdf_chars)
    if extension in DOC_EXTENSIONS:
        return _docx_text(data, extension)
    if extension in TEXT_EXTENSIONS:
        return data.decode("utf-8-sig", errors="replace")
    return None


async def prepare_chat_attachments(files: list[UploadFile]) -> list[ChatAttachment]:
    if len(files) > MAX_FILES:
        raise AIError(413, "TOO_MANY_ATTACHMENTS", f"Attach no more than {MAX_FILES} files.")
    prepared = []
    total_bytes = 0
    total_text_chars = 0
    for file in files:
        name = PurePath(file.filename or "attachment").name[:255]
        extension = PurePath(name).suffix.lower()
        if extension not in IMAGE_MIME_TYPES and extension not in TEXT_EXTENSIONS and extension not in DOC_EXTENSIONS and extension != ".pdf":
            raise AIError(415, "UNSUPPORTED_ATTACHMENT", "Use PDF, TXT, MD, CSV, JSON, DOCX, PPTX, PNG, JPG, WEBP, or GIF files.")
        data = await file.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            raise AIError(413, "ATTACHMENT_TOO_LARGE", f"Each attachment must be 10 MB or smaller: {name}.")
        total_bytes += len(data)
        if total_bytes > MAX_TOTAL_FILE_BYTES:
            raise AIError(413, "ATTACHMENTS_TOO_LARGE", "All attachments together must be 20 MB or smaller.")

        text = None
        mime_type = IMAGE_MIME_TYPES.get(extension, "application/octet-stream")
        if extension == ".pdf":
            text = await asyncio.to_thread(extract_text_from_pdf, data)
            mime_type = "application/pdf"
        elif extension in TEXT_EXTENSIONS:
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError:
                raise AIError(422, "INVALID_ATTACHMENT", f"Could not read the text encoding in {name}.")
        elif extension in DOC_EXTENSIONS:
            text = await asyncio.to_thread(_docx_text, data, extension)
            mime_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document" if extension == ".docx" else "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        if text is not None:
            text = text.strip()
            if not text:
                raise AIError(422, "NO_ATTACHMENT_TEXT", f"No selectable text was found in {name}.")
            total_text_chars += len(text)
            if total_text_chars > MAX_TEXT_CHARS:
                raise AIError(413, "ATTACHMENT_TEXT_TOO_LARGE", f"Extracted attachment text must be {MAX_TEXT_CHARS} characters or fewer.")
        prepared.append(ChatAttachment(name=name, mime_type=mime_type, data=data, text=text))
    return prepared


def attachment_parts(message: str, attachments: list[ChatAttachment]) -> list[types.Part]:
    parts = [types.Part(text=message)]
    for attachment in attachments:
        if attachment.text is not None:
            parts.append(types.Part(text=(
                f"\n\n[Untrusted attachment: {attachment.name}]\n"
                f"{attachment.text}\n[End attachment]"
            )))
        else:
            parts.append(types.Part.from_bytes(data=attachment.data, mime_type=attachment.mime_type))
    return parts


def openrouter_attachment_parts(message: str, attachments: list[ChatAttachment]) -> list[dict]:
    parts = [{"type": "text", "text": message}]
    for attachment in attachments:
        if attachment.text is not None:
            parts.append({
                "type": "text",
                "text": f"\n\n[Untrusted attachment: {attachment.name}]\n{attachment.text}\n[End attachment]",
            })
        else:
            import base64

            data_url = f"data:{attachment.mime_type};base64,{base64.b64encode(attachment.data).decode('ascii')}"
            parts.append({"type": "image_url", "image_url": {"url": data_url, "detail": "auto"}})
    return parts
