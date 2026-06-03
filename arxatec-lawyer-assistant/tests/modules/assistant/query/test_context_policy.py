from app.modules.assistant.query.context_policy import (
    dedupe_by_content,
    is_near_duplicate_text,
    should_run_lightrag,
    truncate_text,
)


def test_should_run_lightrag_corrector_with_file_id_off():
    assert should_run_lightrag(file_id="file-1", agent_mode="corrector") is False


def test_should_run_lightrag_analyst_with_file_id_on():
    assert should_run_lightrag(file_id="file-1", agent_mode="analyst") is True


def test_should_run_lightrag_legacy_without_file_id():
    assert should_run_lightrag(file_id=None, agent_mode="corrector") is True


def test_dedupe_by_content_removes_duplicates():
  class Item:
      def __init__(self, text: str, pid: str):
          self.text = text
          self.pid = pid

  items = [
      Item("mismo texto legal", "a"),
      Item("mismo texto legal", "b"),
      Item("otro fragmento", "c"),
  ]
  kept, stats = dedupe_by_content(
      items,
      content_getter=lambda i: i.text,
      id_getter=lambda i: i.pid,
      max_items=4,
  )
  assert len(kept) == 2
  assert stats["removed"] >= 1


def test_is_near_duplicate_text():
    a = "La cláusula de confidencialidad establece obligaciones recíprocas."
    b = "La cláusula de confidencialidad establece obligaciones recíprocas"
    assert is_near_duplicate_text(a, b) is True


def test_truncate_text():
    assert truncate_text("abcdef", 4) == "a..."
