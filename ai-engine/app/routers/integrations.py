from fastapi import APIRouter, Depends, Path
from pydantic import BaseModel, Field

from ..core.auth import verify_token
from ..core.config import settings
from ..core.errors import AIError
from ..services.composio import TOOLKITS, composio, integrations_status, toolkit_slug

router = APIRouter(prefix="/integrations", tags=["integrations"])


class DisconnectRequest(BaseModel):
    connectedAccountId: str = Field(min_length=1, max_length=128)


def _user_id(user):
    user_id = user.get("sub")
    if not isinstance(user_id, str) or not user_id:
        raise AIError(401, "INVALID_SESSION", "Your session is invalid. Please sign in again.")
    return user_id


@router.get("")
async def list_integrations(user=Depends(verify_token)):
    if not composio.configured:
        return {"configured": False, "providers": integrations_status([])}
    accounts = await composio.list_accounts(_user_id(user))
    return {"configured": True, "providers": integrations_status(accounts)}


@router.post("/{toolkit}/connect")
async def connect_integration(
    toolkit: str = Path(pattern="^(gmail|googledrive|googlesheets|notion)$"),
    user=Depends(verify_token),
):
    user_id = _user_id(user)
    if not composio.configured:
        raise AIError(503, "COMPOSIO_NOT_CONFIGURED", "Add COMPOSIO_API_KEY to ai-engine/.env and restart the AI service.")

    accounts = await composio.list_accounts(user_id)
    if any(toolkit_slug(account) == toolkit and str(account.get("status", "")).upper() == "ACTIVE" for account in accounts):
        raise AIError(409, "INTEGRATION_ALREADY_CONNECTED", f"{TOOLKITS[toolkit]} is already connected.")

    session_id = await composio.create_session(user_id, [toolkit])
    try:
        redirect_url = await composio.create_link(
            session_id,
            toolkit,
            f"{settings.CLIENT_URL.rstrip('/')}/integrations?provider={toolkit}",
        )
    finally:
        await composio.delete_session(session_id)
    return {"redirectUrl": redirect_url}


@router.delete("/{toolkit}")
async def disconnect_integration(
    body: DisconnectRequest,
    toolkit: str = Path(pattern="^(gmail|googledrive|googlesheets|notion)$"),
    user=Depends(verify_token),
):
    user_id = _user_id(user)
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
