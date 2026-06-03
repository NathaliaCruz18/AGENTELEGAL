"""Scoped document chunk retrieval for agent-runtime (Fase 5)."""

from fastapi import HTTPException, status
from loguru import logger

from app.modules.files.query.repository import file_exists_in_workspace

from .context_policy import (
    MAX_FILE_ID_CHUNKS,
    MIN_CHUNK_SCORE,
    is_assistant_query_file_id_enabled,
)
from .repository import (
    infer_active_file_id_from_conversation,
    search_file_by_id_scored_for_document_search,
)
from .schemas import (
    DocumentSearchChunk,
    DocumentSearchChunkMetadata,
    DocumentSearchRequest,
    DocumentSearchResponse,
)


def _build_retrieval_query(req: DocumentSearchRequest) -> str:
    base = req.query.strip()
    selection = (req.selection_text or "").strip()
    if not selection:
        return base
    return (
        f"{base}\n\nFragmento activo seleccionado por el abogado:\n{selection[:2000]}"
    )


def _validate_file_conversation_scope(req: DocumentSearchRequest) -> None:
    """
    Best-effort: si la conversación ya tiene file_id activo distinto, log warning.
    """
    active = infer_active_file_id_from_conversation(
        req.conversation_id,
        req.workspace_id,
    )
    if active and active != req.file_id:
        logger.warning(
            "document_search file_id mismatch | conversation_id={} requested={} active={}",
            req.conversation_id,
            req.file_id,
            active,
        )


def _assert_file_workspace_ownership(req: DocumentSearchRequest) -> None:
    if not file_exists_in_workspace(req.file_id, req.workspace_id):
        logger.warning(
            "document_search cross_workspace_or_unknown_file | workspace_id={} file_id={}",
            req.workspace_id,
            req.file_id,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El archivo no pertenece al workspace indicado.",
        )


async def get_document_search_service(
    req: DocumentSearchRequest,
) -> DocumentSearchResponse:
    if not is_assistant_query_file_id_enabled():
        logger.info(
            "document_search disabled by ASSISTANT_QUERY_FILE_ID | file_id={}",
            req.file_id,
        )
        return DocumentSearchResponse(
            chunks=[],
            file_id=req.file_id,
            workspace_id=req.workspace_id,
            conversation_id=req.conversation_id,
        )

    _assert_file_workspace_ownership(req)
    _validate_file_conversation_scope(req)

    limit = min(req.limit, MAX_FILE_ID_CHUNKS)
    query = _build_retrieval_query(req)

    scored = search_file_by_id_scored_for_document_search(
        query=query,
        file_id=req.file_id,
        workspace_id=req.workspace_id,
        max_chunks=limit,
        min_score=MIN_CHUNK_SCORE,
    )

    chunks: list[DocumentSearchChunk] = []
    for doc, norm_score in scored:
        meta = doc.metadata
        paragraph_index = getattr(meta, "paragraph_index", None)
        range_id = getattr(meta, "range_id", None)
        if range_id is None and paragraph_index is not None:
            range_id = f"p-{paragraph_index}"

        chunks.append(
            DocumentSearchChunk(
                chunk_id=str(getattr(meta, "id", "") or ""),
                file_id=str(meta.file_id),
                content=doc.page_content,
                score=float(norm_score),
                metadata=DocumentSearchChunkMetadata(
                    paragraph_index=paragraph_index,
                    range_id=range_id,
                    page=getattr(meta, "page", None),
                ),
            )
        )

    logger.info(
        "document_chunk_retrieval | file_id={} chunks_found={} used_selection_text={} retrieval_source=file_id_scoped",
        req.file_id,
        len(chunks),
        bool((req.selection_text or "").strip()),
    )

    return DocumentSearchResponse(
        chunks=chunks,
        file_id=req.file_id,
        workspace_id=req.workspace_id,
        conversation_id=req.conversation_id,
    )
