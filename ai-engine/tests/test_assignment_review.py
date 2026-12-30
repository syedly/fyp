import json

import jwt
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.routers import assignment_review


CONTENT = (
    "This submission contains enough text to review writing style and safely validate evidence "
    "quoted by the model. Students should be treated fairly and writing style cannot prove authorship."
)


def assistant_token(**claims):
    return jwt.encode(
        {"sub": "teacher-1", "role": "Teacher", "type": "ai", "ai": "assistant", **claims},
        settings.JWT_SECRET,
        algorithm="HS256",
    )


def test_review_only_returns_verbatim_submission_evidence(monkeypatch):
    async def fake_generate(prompt, **kwargs):
        assert kwargs["purpose"] == "assignment-review"
        assert kwargs["provider"] == "gemini"
        assert kwargs["api_key"] == "test-provider-key"
        assert kwargs["model"] == "gemini-test"
        assert "must not decide or claim whether a person used AI" in prompt
        return json.dumps({
            "summary": "Use a neutral conversation.",
            "observations": [
                {"evidence": "This submission contains enough text", "note": "Observable wording."},
                {"evidence": "This quote is not in the submission", "note": "Unsupported."},
            ],
        }), "test-model"

    monkeypatch.setattr(assignment_review, "generate_text", fake_generate)
    with TestClient(app) as client:
        response = client.post(
            "/assignments/review",
            headers={
                "Authorization": f"Bearer {assistant_token()}",
                "X-AI-Provider": "gemini",
                "X-AI-API-Key": "test-provider-key",
                "X-AI-Model": "gemini-test",
                "X-AI-Effort": "low",
            },
            json={"title": "Short essay", "instructions": "Explain the topic.", "content": CONTENT},
        )

    assert response.status_code == 200
    result = response.json()
    assert result["status"] == "complete"
    assert result["reviewNeeded"] is True
    assert result["observations"] == [
        {"evidence": "This submission contains enough text", "note": "Observable wording."}
    ]
    assert "not an authorship detector" in result["caveat"]


def test_pdf_extraction_rejects_non_pdf_and_returns_extracted_text(monkeypatch):
    monkeypatch.setattr(assignment_review, "extract_text_from_pdf", lambda _: CONTENT)
    with TestClient(app) as client:
        headers = {"Authorization": f"Bearer {assistant_token()}"}
        invalid = client.post(
            "/assignments/extract-pdf",
            headers=headers,
            files={"pdfFile": ("submission.txt", b"not a pdf", "text/plain")},
        )
        valid = client.post(
            "/assignments/extract-pdf",
            headers=headers,
            files={"pdfFile": ("submission.pdf", b"test pdf bytes", "application/pdf")},
        )

    assert invalid.status_code == 400
    assert invalid.json()["detail"]["code"] == "INVALID_PDF"
    assert valid.status_code == 200
    assert valid.json()["text"] == CONTENT


def test_review_requires_token():
    with TestClient(app) as client:
        response = client.post(
            "/assignments/review",
            headers={"Authorization": "Basic not-a-token"},
            json={"title": "Short essay", "content": CONTENT},
        )

    assert response.status_code == 401


def test_review_refuses_ordinary_tokens_and_other_ai_features():
    with TestClient(app) as client:
        def status(**claims):
            return client.post(
                "/assignments/review",
                headers={"Authorization": f"Bearer {assistant_token(**claims)}"},
                json={"title": "Short essay", "content": CONTENT},
            ).status_code

        assert status(type="access") == 401
        assert status(role="Student", ai="practice") == 403


def test_review_requires_user_provider_key(monkeypatch):
    # Without the university's own key (a developer's .env may have one, and the test would then call Gemini).
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    with TestClient(app) as client:
        response = client.post(
            "/assignments/review",
            headers={"Authorization": f"Bearer {assistant_token()}"},
            json={"title": "Short essay", "content": CONTENT},
        )

    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "AI_KEY_REQUIRED"
