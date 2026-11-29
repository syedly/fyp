import io

import pdfplumber

from ..core.errors import AIError


def extract_text_from_pdf(file_bytes: bytes) -> str:
    """Synchronous (CPU); call it with asyncio.to_thread."""
    text_parts = []
    try:
        with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
            for page in pdf.pages:
                text = page.extract_text()
                if text:
                    text_parts.append(text)
    except Exception as e:
        raise AIError(422, "INVALID_PDF", f"Could not read that PDF: {e}")
    return "\n\n".join(text_parts)
