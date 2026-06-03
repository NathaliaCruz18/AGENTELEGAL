import pytest

from app.modules.assistant.query.document_search_service import _build_retrieval_query
from app.modules.assistant.query.schemas import DocumentSearchRequest


def test_build_retrieval_query_includes_selection_text():
    req = DocumentSearchRequest(
        workspace_id="ws-1",
        conversation_id="conv-1",
        file_id="6ba7b810-9dad-11d1-80b4-00c04fd430c8",
        query="corrige cláusula",
        selection_text="texto seleccionado",
    )
    q = _build_retrieval_query(req)
    assert "Fragmento activo seleccionado por el abogado" in q
    assert "texto seleccionado" in q


def test_build_retrieval_query_without_selection():
    req = DocumentSearchRequest(
        workspace_id="ws-1",
        conversation_id="conv-1",
        file_id="6ba7b810-9dad-11d1-80b4-00c04fd430c8",
        query="corrige cláusula",
    )
    assert _build_retrieval_query(req) == "corrige cláusula"
