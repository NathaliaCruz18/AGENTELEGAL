from typing import cast

from qdrant_client import models

from app.storage.files.v1.store import get_vector_store

from .schemas import FileDocument, FileMetadata


def search_file_by_id_with_scores(
    query: str,
    file_id: str,
    workspace_id: str,
    *,
    k: int = 12,
) -> list[tuple[FileDocument, float]]:
    vector_store = get_vector_store()

    must = cast(
        list[models.Condition],
        [
            models.FieldCondition(
                key="metadata.file_id",
                match=models.MatchValue(value=file_id),
            ),
            models.FieldCondition(
                key="metadata.workspace_id",
                match=models.MatchValue(value=workspace_id),
            ),
        ],
    )

    results = vector_store.similarity_search_with_score(
        query=query,
        k=k,
        filter=models.Filter(must=must),
    )

    return [
        (
            FileDocument(
                metadata=FileMetadata(**doc.metadata),
                page_content=doc.page_content,
            ),
            float(score),
        )
        for doc, score in results
    ]


def search_file_by_id(
    query: str,
    file_id: str,
    workspace_id: str,
) -> list[FileDocument]:
    return [doc for doc, _ in search_file_by_id_with_scores(query, file_id, workspace_id)]


def file_exists_in_workspace(file_id: str, workspace_id: str) -> bool:
    """Multi-tenant: al menos un chunk indexado para file_id en el workspace."""
    vector_store = get_vector_store()
    must = cast(
        list[models.Condition],
        [
            models.FieldCondition(
                key="metadata.file_id",
                match=models.MatchValue(value=file_id),
            ),
            models.FieldCondition(
                key="metadata.workspace_id",
                match=models.MatchValue(value=workspace_id),
            ),
        ],
    )
    results = vector_store.similarity_search(
        query="documento",
        k=1,
        filter=models.Filter(must=must),
    )
    return len(results) > 0
