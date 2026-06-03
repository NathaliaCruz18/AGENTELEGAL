from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from app.modules.users.dependencies import verify_assistant_token

from .schemas import DocumentSearchRequest, DocumentSearchResponse
from .document_search_service import get_document_search_service
from .schemas import QueryRequest
from .service import get_query_service

router = APIRouter()


@router.post(
    "/query/document-search",
    summary="Scoped document chunk retrieval",
    description=(
        "Retrieves indexed document chunks scoped by file_id and workspace_id. "
        "Used by agent-runtime for real RAG retrieval without full LLM turn."
    ),
    response_model=DocumentSearchResponse,
    tags=["assistant"],
)
async def document_search(
    req: DocumentSearchRequest,
    _service: str = Depends(verify_assistant_token),
) -> DocumentSearchResponse:
    return await get_document_search_service(req)


@router.post(
    "/query",
    summary="Query the assistant",
    description=(
        "Send a natural-language question to the legal assistant. "
        "The response is returned as a **stream** (Server-Sent Events). "
        "You may include optional context: case (case_id, case_detail), lawyer, "
        "client, tasks, notes, and events for more accurate answers."
    ),
    response_description="Text stream with the assistant's response (streaming).",
    tags=["assistant"],
)
async def query(req: QueryRequest) -> StreamingResponse:
    res = await get_query_service(req)
    return res
