from pathlib import PurePath

from fastapi import APIRouter, Depends, File, UploadFile

from ..core.auth import verify_token
from ..core.errors import AIError
from ..services import knowledge_base

router = APIRouter(prefix="/knowledge", tags=["knowledge"])
MAX_PDF_BYTES = 20 * 1024 * 1024


def _user_id(user):
    user_id = user.get("sub")
    if not isinstance(user_id, str) or not user_id:
        raise AIError(401, "INVALID_SESSION", "Your session is invalid. Please sign in again.")
    return user_id


@router.get("/documents")
async def list_knowledge_documents(user=Depends(verify_token)):
    documents = await knowledge_base.list_documents(_user_id(user))
    return {"documents": documents}


@router.post("/documents", status_code=201)
async def upload_knowledge_document(
    file: UploadFile = File(...),
    user=Depends(verify_token),
):
    filename = PurePath((file.filename or "knowledge.pdf").replace("\\", "/")).name[:255]
    if not filename.lower().endswith(".pdf"):
        raise AIError(415, "UNSUPPORTED_KNOWLEDGE_FILE", "Upload a PDF file.")
    file_bytes = await file.read(MAX_PDF_BYTES + 1)
    if len(file_bytes) > MAX_PDF_BYTES:
        raise AIError(413, "KNOWLEDGE_FILE_TOO_LARGE", "PDF files must be 20 MB or smaller.")
    if not file_bytes:
        raise AIError(422, "INVALID_PDF", "The PDF file is empty.")
    document = await knowledge_base.add_pdf(_user_id(user), filename, file_bytes)
    return {"document": document}


@router.delete("/documents/{document_id}")
async def delete_knowledge_document(document_id: str, user=Depends(verify_token)):
    deleted = await knowledge_base.delete_document(_user_id(user), document_id)
    if not deleted:
        raise AIError(404, "KNOWLEDGE_FILE_NOT_FOUND", "That file was not found in your knowledge base.")
    return {"success": True}
