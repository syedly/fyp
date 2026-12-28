import logging

from fastapi import APIRouter, Depends, Path
from pydantic import BaseModel, Field

from ..core.auth import verify_token
from ..core.config import settings
from ..core.errors import AIError
from ..core.rate_limit import RateLimiter
from ..services import email_skill, stored_files
from ..services.composio import ADMIN_TOOLKITS, TOOLKITS, composio, integrations_status, toolkit_slug

router = APIRouter(prefix="/integrations", tags=["integrations"])
log = logging.getLogger("edupulse.ai")
email_limiter = RateLimiter(window_seconds=3600)


class DisconnectRequest(BaseModel):
    connectedAccountId: str = Field(min_length=1, max_length=128)


class EmailAttachment(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    mimeType: str = Field(min_length=3, max_length=120, pattern=r"^[\w.+-]+/[\w.+-]+$")
    # Where the API keeps the file: /uploads/... on this app's server, or a Cloudinary URL.
    url: str = Field(min_length=1, max_length=500)


class EmailRequest(BaseModel):
    to: list[str] = Field(min_length=1, max_length=email_skill.MAX_RECIPIENTS)
    cc: list[str] = Field(default_factory=list, max_length=email_skill.MAX_RECIPIENTS)
    bcc: list[str] = Field(default_factory=list, max_length=email_skill.MAX_RECIPIENTS)
    subject: str = Field(default="", max_length=email_skill.MAX_SUBJECT_CHARS)
    body: str = Field(min_length=1, max_length=email_skill.MAX_BODY_CHARS)
    attachments: list[EmailAttachment] = Field(default_factory=list, max_length=email_skill.MAX_ATTACHMENTS)


def _toolkits_for(user):
    """Admins may connect a few more apps (Google Calendar, Slack) for the admin AI assistant."""
    return ADMIN_TOOLKITS if user.get("role") == "Admin" else TOOLKITS


def _allowed_toolkit(user, toolkit):
    toolkits = _toolkits_for(user)
    if toolkit not in toolkits:
        raise AIError(403, "INTEGRATION_ADMIN_ONLY", "Only admins can connect this app.")
    return toolkits


def _user_id(user):
    user_id = user.get("sub")
    if not isinstance(user_id, str) or not user_id:
        raise AIError(401, "INVALID_SESSION", "Your session is invalid. Please sign in again.")
    return user_id


@router.get("")
async def list_integrations(user=Depends(verify_token)):
    if not composio.configured:
        return {"configured": False, "providers": integrations_status([], _toolkits_for(user))}
    accounts = await composio.list_accounts(_user_id(user))
    return {"configured": True, "providers": integrations_status(accounts, _toolkits_for(user))}


@router.post("/{toolkit}/connect")
async def connect_integration(
    toolkit: str = Path(pattern="^(gmail|googledrive|googlesheets|notion|googlecalendar|slack)$"),
    user=Depends(verify_token),
):
    user_id = _user_id(user)
    toolkits = _allowed_toolkit(user, toolkit)
    if not composio.configured:
        raise AIError(503, "COMPOSIO_NOT_CONFIGURED", "Add COMPOSIO_API_KEY to ai-engine/.env and restart the AI service.")

    accounts = await composio.list_accounts(user_id)
    if any(toolkit_slug(account) == toolkit and str(account.get("status", "")).upper() == "ACTIVE" for account in accounts):
        raise AIError(409, "INTEGRATION_ALREADY_CONNECTED", f"{toolkits[toolkit]} is already connected.")

    session_id = await composio.create_session(user_id, [toolkit])
    try:
        redirect_url = await composio.create_link(
            session_id,
            toolkit,
            f"{settings.CLIENT_URL.rstrip('/')}{'/admin/connected-apps' if user.get('role') == 'Admin' else '/integrations'}?provider={toolkit}",
        )
    finally:
        await composio.delete_session(session_id)
    return {"redirectUrl": redirect_url}


@router.delete("/{toolkit}")
async def disconnect_integration(
    body: DisconnectRequest,
    toolkit: str = Path(pattern="^(gmail|googledrive|googlesheets|notion|googlecalendar|slack)$"),
    user=Depends(verify_token),
):
    user_id = _user_id(user)
    _allowed_toolkit(user, toolkit)
    if not composio.configured:
        raise AIError(503, "COMPOSIO_NOT_CONFIGURED", "Add COMPOSIO_API_KEY to ai-engine/.env and restart the AI service.")

    accounts = await composio.list_accounts(user_id)
    owned_account = next(
        (
            account for account in accounts
            if account.get("id") == body.connectedAccountId and toolkit_slug(account) == toolkit
        ),
        None,
    )
    if not owned_account:
        raise AIError(404, "INTEGRATION_NOT_FOUND", "That connection was not found for your account.")
    await composio.disconnect_account(body.connectedAccountId)
    return {"success": True}


async def _staged_attachments(attachments):
    """Reads each attached Workspace file from storage and stages it in Composio for GMAIL_SEND_EMAIL."""
    staged = []
    remaining = email_skill.MAX_ATTACHMENT_BYTES
    for attachment in attachments:
        url = stored_files.file_url(attachment.url)
        if not url:
            raise AIError(400, "EMAIL_ATTACHMENT_INVALID", f"{attachment.name} is not a Workspace file.")
        try:
            data = await stored_files.download(url, max_bytes=remaining)
        except AIError as exc:
            if exc.code == "FILE_TOO_LARGE":
                raise AIError(413, "EMAIL_ATTACHMENTS_TOO_LARGE", "Attachments must total 20 MB or less.") from exc
            raise AIError(502, "EMAIL_ATTACHMENT_UNAVAILABLE", f"{attachment.name} could not be read. Please try again.") from exc
        remaining -= len(data)
        staged.append(await composio.upload_file(
            toolkit_slug="gmail",
            tool_slug="GMAIL_SEND_EMAIL",
            filename=attachment.name,
            mimetype=attachment.mimeType,
            data=data,
        ))
    return staged


def _sent_message_id(data):
    if isinstance(data, dict):
        for value in (data.get("id"), (data.get("response_data") or {}).get("id") if isinstance(data.get("response_data"), dict) else None):
            if isinstance(value, str) and value:
                return value[:200]
    return None


@router.post("/gmail/send")
async def send_gmail(body: EmailRequest, user=Depends(verify_token)):
    """Sends an email the user reviewed and confirmed, from their own connected Gmail account.

    The EduPulse API calls this when the user clicks Send on a chat draft; the assistant has no tool
    that reaches it."""
    user_id = _user_id(user)
    if not composio.configured:
        raise AIError(503, "COMPOSIO_NOT_CONFIGURED", "Add COMPOSIO_API_KEY to ai-engine/.env and restart the AI service.")
    draft = email_skill.validate_draft(body.model_dump())
    accounts = await composio.list_accounts(user_id)
    gmail = next(
        (
            account for account in accounts
            if toolkit_slug(account) == "gmail" and str(account.get("status", "")).upper() == "ACTIVE"
        ),
        None,
    )
    if not gmail or not gmail.get("id"):
        raise AIError(409, "GMAIL_NOT_CONNECTED", "Connect Gmail on the Connected apps page before sending email.")
    if not email_limiter.allow(user_id, settings.EMAIL_SENDS_PER_HOUR):
        raise AIError(429, "EMAIL_RATE_LIMITED", "You've sent a lot of email this hour. Please wait and try again.")
    arguments = email_skill.gmail_arguments(draft)
    attachments = await _staged_attachments(body.attachments)
    if attachments:
        arguments["attachment"] = attachments[0] if len(attachments) == 1 else attachments
    result = await composio.execute_action(
        "GMAIL_SEND_EMAIL",
        user_id=user_id,
        connected_account_id=gmail["id"],
        arguments=arguments,
    )
    if result.get("successful") is not True:
        log.warning("Gmail send failed through Composio")
        detail = str(result.get("error") or "").strip()[:300]
        raise AIError(502, "GMAIL_SEND_FAILED", f"Gmail did not send the email{f': {detail}' if detail else '.'}")
    log.info("Email sent from a chat draft: recipients=%d", len(draft["to"]) + len(draft["cc"]) + len(draft["bcc"]))
    return {"status": "sent", "messageId": _sent_message_id(result.get("data"))}
