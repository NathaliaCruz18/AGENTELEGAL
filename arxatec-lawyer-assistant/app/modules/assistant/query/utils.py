from app.modules.assistant.query.context_policy import (
    MAX_SELECTION_TEXT_CHARS,
    normalize_agent_mode,
    truncate_text,
)
from app.modules.assistant.query.schemas import (
    FileDocument,
    FileMessageDocument,
    MessageDocument,
    QueryRequest,
)


def format_document(docs: FileDocument) -> str:
    content = docs.page_content
    page = docs.metadata.page
    name = docs.metadata.file_name
    mime_type = docs.metadata.mime_type
    chunk_index = docs.metadata.chunk_index

    return (
        f"[Documento]\n"
        f"Página: {page}\n"
        f"Nombre: {name}\n"
        f"Tipo: {mime_type}\n"
        f"Fragmento: {chunk_index}\n"
        f"Contenido: {content}\n"
    )


def format_message(message: MessageDocument) -> str:
    content = message.page_content
    role = message.metadata.role
    created_at = message.metadata.created_at

    return (
        f"[Mensaje]\n"
        f"Rol: {role}\n"
        f"Contenido: {content}\n"
        f"Creado el: {created_at}\n"
    )


def format_file_message(file_message: FileMessageDocument) -> str:
    content = file_message.page_content
    name = file_message.metadata.file_name
    mime_type = file_message.metadata.mime_type

    return (
        f"[Mensaje de archivo]\n"
        f"Nombre: {name}\n"
        f"Tipo: {mime_type}\n"
        f"Contenido: {content}\n"
    )


def build_selection_block(req: QueryRequest, *, skip_if_redundant: bool) -> str:
    if skip_if_redundant:
        return ""

    selection = truncate_text((req.selection_text or "").strip(), MAX_SELECTION_TEXT_CHARS)
    if not selection:
        return ""

    return (
        "\n[FRAGMENTO ACTIVO DEL DOCUMENTO]\n"
        f"{selection}\n"
    )


def build_answer_prompt(
    req: QueryRequest,
    documents_text: str,
    messages_text: str,
    file_messages_text: str,
    legal_documents_text: str = "",
    *,
    selection_already_in_chunks: bool = False,
) -> str:
    sections: list[str] = []

    sections.append(
        f"Pregunta del abogado: {req.question.strip()}\n"
    )

    selection_block = build_selection_block(
        req,
        skip_if_redundant=selection_already_in_chunks,
    )
    if selection_block:
        sections.append(selection_block)

    if documents_text.strip():
        sections.append(f"Documento indexado (RAG):\n{documents_text.strip()}\n")

    if messages_text.strip():
        sections.append(f"Historial de conversación:\n{messages_text.strip()}\n")

    if file_messages_text.strip():
        sections.append(f"Archivos de la conversación:\n{file_messages_text.strip()}\n")

    if legal_documents_text.strip():
        sections.append(
            f"Corpus legal (referencia normativa):\n{legal_documents_text.strip()}\n"
        )

    meta = _build_case_metadata_block(req)
    if meta:
        sections.append(meta)

    return "\n".join(sections).strip()


def _build_case_metadata_block(req: QueryRequest) -> str:
    parts: list[str] = []

    if req.lawyer:
        lawyer_line = f"Abogado: {req.lawyer.full_name}"
        if req.lawyer.speciality:
            lawyer_line += f", {req.lawyer.speciality}"
        parts.append(lawyer_line)

    if req.case_detail:
        parts.append(f"Caso: {req.case_detail.title}")

    if req.client:
        parts.append(f"Cliente: {req.client.full_name}")

    if req.events:
        parts.append(f"Eventos: {build_events_prompt(req)}")

    if req.notes:
        parts.append(f"Notas: {build_notes_prompt(req)}")

    if req.tasks:
        parts.append(f"Tareas: {build_tasks_prompt(req)}")

    return "\n".join(parts)


def build_events_prompt(req: QueryRequest) -> str:
    events_text = ""
    for event_index, event in enumerate(req.events or []):
        events_text += f"Evento {event_index}: {event.title}\n"
    return events_text


def build_notes_prompt(req: QueryRequest) -> str:
    notes_text = ""
    for note_index, note in enumerate(req.notes or []):
        notes_text += f"Nota {note_index}: {note.title or ''} — {note.content}\n"
    return notes_text


def build_tasks_prompt(req: QueryRequest) -> str:
    tasks_text = ""
    for task_index, task in enumerate(req.tasks or []):
        tasks_text += f"Tarea {task_index}: {task.title}\n"
    return tasks_text


def build_system_prompt(agent_mode: str | None = None) -> str:
    base = (
        "Eres el asistente interno de un abogado. No hablas con el cliente. "
        "Detectas riesgos y ayudas a decidir. Hablas directo, entre colegas."
    )
    mode = normalize_agent_mode(agent_mode)
    from app.modules.assistant.query.context_policy import get_agent_mode_profile

    suffix = get_agent_mode_profile(mode).system_prompt_suffix
    if suffix:
        return f"{base} {suffix}"
    return base
