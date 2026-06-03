from app.modules.assistant.query.schemas import QueryRequest
from app.modules.assistant.query.utils import build_answer_prompt, build_system_prompt


def test_build_answer_prompt_prioritizes_selection_block():
    req = QueryRequest(
        question="Revisa la cláusula",
        conversation_id="conv-1",
        workspace_id="ws-1",
        selection_text="Texto seleccionado en Word",
    )
    prompt = build_answer_prompt(
        req,
        documents_text="",
        messages_text="",
        file_messages_text="",
        legal_documents_text="",
    )
    assert "[FRAGMENTO ACTIVO DEL DOCUMENTO]" in prompt
    assert "Texto seleccionado en Word" in prompt
    assert prompt.index("Pregunta del abogado") < prompt.index("[FRAGMENTO ACTIVO DEL DOCUMENTO]")


def test_build_system_prompt_corrector_suffix():
    prompt = build_system_prompt("corrector")
    assert "Modo corrector" in prompt
