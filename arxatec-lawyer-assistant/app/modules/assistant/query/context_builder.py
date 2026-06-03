"""Ensamblado de contexto acotado para /assistant/query (Fase 3)."""

from __future__ import annotations

from dataclasses import dataclass, field

from loguru import logger

from .context_policy import (
    MAX_FILE_ID_CHUNKS,
    MAX_FILE_MESSAGE_CHUNKS,
    MAX_LIGHTRAG_CHARS_REDACTOR,
    MAX_MESSAGE_CHUNKS,
    MAX_SECTION_CHARS,
    MIN_CHUNK_SCORE,
    dedupe_by_content,
    get_agent_mode_profile,
    normalize_agent_mode,
    should_run_lightrag,
    truncate_text,
)
from .repository import (
    infer_active_file_id_from_conversation,
    search_file_by_id_for_assistant,
    search_file_messages_for_assistant,
    search_legal_documents_with_references,
    search_messages_for_assistant,
)
from .schemas import FileDocument, FileMessageDocument, MessageDocument, QueryRequest
from .utils import format_document, format_file_message, format_message


@dataclass
class AssistantContextBundle:
    effective_file_id: str | None
    retrieval_source: str
    documents_text: str = ""
    messages_text: str = ""
    file_messages_text: str = ""
    legal_documents_text: str = ""
    legal_document_references: list[dict[str, str | None]] = field(default_factory=list)
    legal_search_usages: list = field(default_factory=list)
    lightrag_enabled: bool = False
    dedup_stats: dict[str, dict[str, int]] = field(default_factory=dict)
    chunk_counts: dict[str, int] = field(default_factory=dict)


def resolve_effective_file_id(req: QueryRequest) -> str | None:
    if req.file_id:
        return req.file_id
    return infer_active_file_id_from_conversation(
        conversation_id=req.conversation_id,
        workspace_id=req.workspace_id,
    )


def _format_documents(docs: list[FileDocument]) -> str:
    parts = [format_document(doc) for doc in docs if (doc.page_content or "").strip()]
    return truncate_text("\n".join(parts), MAX_SECTION_CHARS)


def _format_messages(messages: list[MessageDocument]) -> str:
    parts = [format_message(msg) for msg in messages if (msg.page_content or "").strip()]
    return truncate_text("\n".join(parts), MAX_SECTION_CHARS)


def _format_file_messages(file_messages: list[FileMessageDocument]) -> str:
    parts = [
        format_file_message(item)
        for item in file_messages
        if (item.page_content or "").strip()
    ]
    return truncate_text("\n".join(parts), MAX_SECTION_CHARS)


async def build_assistant_context(req: QueryRequest) -> AssistantContextBundle:
    effective_file_id = resolve_effective_file_id(req)
    mode = normalize_agent_mode(req.agent_mode)
    profile = get_agent_mode_profile(req.agent_mode)

    if effective_file_id:
        retrieval_source = "file_id"
    elif req.case_id:
        retrieval_source = "case_id"
    else:
        retrieval_source = "conversation"

    bundle = AssistantContextBundle(
        effective_file_id=effective_file_id,
        retrieval_source=retrieval_source,
        lightrag_enabled=should_run_lightrag(file_id=effective_file_id, agent_mode=req.agent_mode),
    )

    if effective_file_id:
        raw_docs = search_file_by_id_for_assistant(
            query=req.question,
            file_id=effective_file_id,
            workspace_id=req.workspace_id,
            max_chunks=MAX_FILE_ID_CHUNKS,
            min_score=MIN_CHUNK_SCORE,
            k_multiplier=profile.retrieval_k_multiplier,
        )
        docs, stats = dedupe_by_content(
            raw_docs,
            content_getter=lambda d: d.page_content,
            id_getter=lambda d: f"{d.metadata.file_id}:{d.metadata.chunk_index}",
            max_items=MAX_FILE_ID_CHUNKS,
        )
        bundle.dedup_stats["file_id_chunks"] = stats
        bundle.documents_text = _format_documents(docs)
        bundle.chunk_counts["file_id_chunks"] = len(docs)
    elif req.case_id:
        from .repository import search_file_by_case

        case_docs = search_file_by_case(
            query=req.question,
            workspace_id=req.workspace_id,
            case_id=req.case_id,
        )
        docs, stats = dedupe_by_content(
            case_docs[: MAX_FILE_ID_CHUNKS * 2],
            content_getter=lambda d: d.page_content,
            id_getter=lambda d: f"{d.metadata.file_id}:{d.metadata.chunk_index}",
            max_items=MAX_FILE_ID_CHUNKS,
        )
        bundle.dedup_stats["case_file_chunks"] = stats
        bundle.documents_text = _format_documents(docs)
        bundle.chunk_counts["case_file_chunks"] = len(docs)

    msg_k = MAX_MESSAGE_CHUNKS if effective_file_id else MAX_MESSAGE_CHUNKS + 2
    raw_messages = search_messages_for_assistant(
        query=req.question,
        conversation_id=req.conversation_id,
        workspace_id=req.workspace_id,
        k=msg_k,
    )
    messages, msg_stats = dedupe_by_content(
        raw_messages,
        content_getter=lambda m: m.page_content,
        id_getter=lambda m: str(getattr(m.metadata, "id", "")),
        max_items=MAX_MESSAGE_CHUNKS,
    )
    bundle.dedup_stats["messages"] = msg_stats
    bundle.messages_text = _format_messages(messages)
    bundle.chunk_counts["messages"] = len(messages)

    raw_file_messages = search_file_messages_for_assistant(
        query=req.question,
        conversation_id=req.conversation_id,
        workspace_id=req.workspace_id,
        file_id=effective_file_id,
        k=MAX_FILE_MESSAGE_CHUNKS + 2,
    )
    file_messages, fm_stats = dedupe_by_content(
        raw_file_messages,
        content_getter=lambda m: m.page_content,
        id_getter=lambda m: f"{m.metadata.file_id}:{m.metadata.chunk_index}",
        max_items=MAX_FILE_MESSAGE_CHUNKS,
    )
    bundle.dedup_stats["file_messages"] = fm_stats
    bundle.file_messages_text = _format_file_messages(file_messages)
    bundle.chunk_counts["file_messages"] = len(file_messages)

    if bundle.lightrag_enabled:
        legal_text, refs, usages = await search_legal_documents_with_references(req.question)
        if mode == "redactor":
            legal_text = truncate_text(legal_text, MAX_LIGHTRAG_CHARS_REDACTOR)
        bundle.legal_documents_text = truncate_text(legal_text, MAX_SECTION_CHARS)
        bundle.legal_document_references = refs
        bundle.legal_search_usages = usages
    else:
        bundle.legal_documents_text = ""
        bundle.legal_document_references = []
        bundle.legal_search_usages = []

    logger.info(
        "assistant_context_built | retrieval_source={} file_id={} agent_mode={} "
        "lightrag={} chunks={} dedup_stats={}",
        bundle.retrieval_source,
        effective_file_id,
        mode,
        bundle.lightrag_enabled,
        bundle.chunk_counts,
        bundle.dedup_stats,
    )

    return bundle
