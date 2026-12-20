import io

import pdfplumber

from ..core.errors import AIError


def extract_text_from_pdf(file_bytes: bytes, max_chars: int | None = None) -> str:
    """Synchronous (CPU); call it with asyncio.to_thread. With max_chars, stops once that much text is read."""
    text_parts = []
    total_chars = 0
    try:
        with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
            for page in pdf.pages:
                text = page.extract_text()
                if text:
                    text_parts.append(text)
                    total_chars += len(text) + 2
                    if max_chars is not None and total_chars >= max_chars:
                        break
    except Exception as e:
        raise AIError(422, "INVALID_PDF", f"Could not read that PDF: {e}")
    return "\n\n".join(text_parts)
