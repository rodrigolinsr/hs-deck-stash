import os
from pathlib import Path
import runpy
from unittest.mock import AsyncMock, Mock

import pytest

from lib import cards, db


SCRIPT = Path(__file__).resolve().parents[1] / "update-cards"


@pytest.mark.parametrize("manual", [False, True])
@pytest.mark.parametrize("fails", [False, True])
def test_update_cards_refreshes_and_closes_client(monkeypatch, capsys, fails, manual):
    monkeypatch.setattr("sys.argv", [str(SCRIPT)] + (["--images-no-time-limit"] if manual else []))
    refresh = AsyncMock(return_value=123, side_effect=RuntimeError("download failed") if fails else None)
    client = Mock()
    monkeypatch.setattr(cards, "refresh_cards", refresh)
    monkeypatch.setattr(db, "client", client)

    assert os.access(SCRIPT, os.X_OK)
    if fails:
        with pytest.raises(RuntimeError, match="download failed"):
            runpy.run_path(str(SCRIPT), run_name="__main__")
    else:
        runpy.run_path(str(SCRIPT), run_name="__main__")
        assert capsys.readouterr().out == "Cards cached: 123\n"

    refresh.assert_awaited_once_with(images_no_time_limit=manual)
    client.close.assert_called_once_with()
