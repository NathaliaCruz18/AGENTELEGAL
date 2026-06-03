from unittest.mock import patch

import pytest
from fastapi import HTTPException

from app.modules.assistant.query.document_search_service import get_document_search_service
from app.modules.assistant.query.schemas import DocumentSearchRequest

FILE_ID = "6ba7b810-9dad-11d1-80b4-00c04fd430c8"


@pytest.mark.asyncio
async def test_document_search_blocks_unknown_file_in_workspace():
    req = DocumentSearchRequest(
        workspace_id="ws-1",
        conversation_id="conv-1",
        file_id=FILE_ID,
        query="test",
    )

    with patch(
        "app.modules.assistant.query.document_search_service.is_assistant_query_file_id_enabled",
        return_value=True,
    ), patch(
        "app.modules.assistant.query.document_search_service.file_exists_in_workspace",
        return_value=False,
    ):
        with pytest.raises(HTTPException) as exc:
            await get_document_search_service(req)

    assert exc.value.status_code == 403
