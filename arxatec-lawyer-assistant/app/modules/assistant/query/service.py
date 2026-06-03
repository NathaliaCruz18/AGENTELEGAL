from collections.abc import AsyncGenerator
from typing import Any

from fastapi.responses import StreamingResponse
from loguru import logger

from app.infrastructure.llm.factory import get_llm_client
from app.utils.see.service import sse_event, sse_named_event
from app.utils.shared.schemas.ai_usage import BillableAIUsage

from .context_builder import build_assistant_context
from .context_policy import get_agent_mode_profile, normalize_agent_mode
from .schemas import QueryRequest
from .utils import build_answer_prompt, build_system_prompt


def _usage_to_sse_payload(usage: BillableAIUsage) -> dict[str, Any]:
    return {
        "action": usage.action,
        "provider": usage.provider,
        "model": usage.model,
        "input_tokens": usage.input_tokens,
        "output_tokens": usage.output_tokens,
        "total_tokens": usage.total_tokens,
    }


def _chat_usage_to_sse_payload(event: dict[str, Any]) -> dict[str, Any]:
    input_tokens = int(event.get("input_tokens", 0) or 0)
    output_tokens = int(event.get("output_tokens", 0) or 0)
    total_tokens = int(event.get("total_tokens", 0) or (input_tokens + output_tokens))

    return {
        "action": "chat",
        "provider": event.get("provider"),
        "model": event.get("model"),
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "total_tokens": total_tokens,
    }


async def get_query_service(req: QueryRequest) -> StreamingResponse:
    async def event_generator() -> AsyncGenerator[str, None]:
        try:
            yield sse_event("Pensando...", event="status")

            context = await build_assistant_context(req)
            mode = normalize_agent_mode(req.agent_mode)
            profile = get_agent_mode_profile(req.agent_mode)

            logger.info(
                "assistant_query_start | conversation_id={} workspace_id={} "
                "retrieval_source={} file_id={} effective_file_id={} agent_mode={} "
                "lightrag_enabled={} chunks_count={}",
                req.conversation_id,
                req.workspace_id,
                context.retrieval_source,
                req.file_id,
                context.effective_file_id,
                mode,
                context.lightrag_enabled,
                context.chunk_counts,
            )

            if context.lightrag_enabled:
                yield sse_event("Buscando referencias legales...", event="status")

            for usage in context.legal_search_usages:
                usage_payload = _usage_to_sse_payload(usage)
                yield sse_named_event("usage", usage_payload)

            prompt_question = build_answer_prompt(
                req,
                documents_text=context.documents_text,
                messages_text=context.messages_text,
                file_messages_text=context.file_messages_text,
                legal_documents_text=context.legal_documents_text,
                selection_already_in_chunks=_selection_present_in_documents(
                    req,
                    context.documents_text,
                ),
            )

            system_prompt = build_system_prompt(req.agent_mode)

            yield sse_event("Generando respuesta...", event="status")

            llm_client = get_llm_client(
                model=req.model,
                provider=req.provider,
                max_tokens=profile.max_tokens,
                temperature=profile.temperature,
            )

            async for event in llm_client.generate_stream(
                prompt_question,
                system_prompt,
            ):
                if isinstance(event, dict):
                    event_type = event.get("type")

                    if event_type == "token":
                        content = str(event.get("content", ""))
                        if content:
                            yield sse_event(content)
                        continue

                    if event_type == "usage":
                        usage_payload = _chat_usage_to_sse_payload(event)
                        yield sse_named_event("usage", usage_payload)
                        continue

                    continue

                chunk = str(event)
                if chunk:
                    yield sse_event(chunk)

            yield sse_named_event(
                "search_legal_documents",
                {
                    "reference_count": len(context.legal_document_references),
                    "references": context.legal_document_references,
                },
            )

            yield sse_named_event("done", "[DONE]")

        except Exception:
            logger.exception(
                "assistant_query_error | conversation_id={} workspace_id={} case_id={}",
                req.conversation_id,
                req.workspace_id,
                req.case_id,
            )

            yield sse_event(
                "Ocurrió un error al procesar la consulta del asistente.",
                event="error",
            )
            yield sse_named_event("done", "[DONE]")

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )


def _selection_present_in_documents(req: QueryRequest, documents_text: str) -> bool:
    selection = (req.selection_text or "").strip()
    if not selection or not documents_text:
        return False
    normalized_selection = " ".join(selection.split()).lower()
    normalized_docs = " ".join(documents_text.split()).lower()
    return normalized_selection in normalized_docs
