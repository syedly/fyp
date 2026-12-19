"""Chat attachment parsing limits and text extraction, without calling an AI provider."""
import asyncio
import io

import pytest
from fastapi import UploadFile

from app.core.errors import AIError
from app.services.chat_attachments import prepare_chat_attachments


def upload(name, content):
    return UploadFile(filename=name, file=io.BytesIO(content))


def test_extracts_supported_text_file():
    files = asyncio.run(prepare_chat_attachments([upload("notes.md", b"# Study notes\nUse examples.")]))

    assert files[0].name == "notes.md"
    assert files[0].text == "# Study notes\nUse examples."


def test_rejects_unsupported_file_type():
    with pytest.raises(AIError) as error:
        asyncio.run(prepare_chat_attachments([upload("script.exe", b"no")]))

    assert error.value.code == "UNSUPPORTED_ATTACHMENT"


def test_rejects_file_over_size_limit():
    with pytest.raises(AIError) as error:
        asyncio.run(prepare_chat_attachments([upload("large.txt", b"x" * (10 * 1024 * 1024 + 1))]))

    assert error.value.code == "ATTACHMENT_TOO_LARGE"
