"""Art mirror behavior against a local filesystem and a simulated CDN."""
import asyncio
from base64 import b64decode
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import httpx
import pytest

from lib import card_art, cards
from models.schemas import DeckCard

PNG = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")


@pytest.fixture(autouse=True)
def volume(monkeypatch, tmp_path):
    monkeypatch.setattr(card_art, "ART_DIR", tmp_path)
    monkeypatch.setenv("CARD_ART_CONCURRENCY", "1")
    monkeypatch.delenv("CARD_ART_RENDERS", raising=False)


@pytest.fixture
def mock_http(monkeypatch):
    client = httpx.AsyncClient

    def install(handler):
        transport = httpx.MockTransport(handler)
        monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=transport, **kw))

    return install


async def test_priority_render_scope_missing_only_and_404(mock_http, monkeypatch, tmp_path, capsys):
    requests = []

    def serve(request):
        assert request.headers["Referer"] == "https://hsdeckstash.com"
        assert "HSDeckStash" in request.headers["User-Agent"]
        requests.append(request.url.path)
        if request.url.path.endswith("TOKEN.png"):
            return httpx.Response(404)
        return httpx.Response(200, content=PNG)

    mock_http(serve)
    batch = {"TOKEN": False, "EX1_001": True, "../escape": True}
    result = await card_art.sync_card_art(batch, "p1", None)
    assert result.downloaded == 2 and result.skipped == 1 and result.remaining == result.failed == 0
    assert requests == ["/v1/tiles/EX1_001.png", "/v1/tiles/TOKEN.png",
                        "/v1/render/latest/enUS/512x/EX1_001.png"]
    assert "downloaded=2 skipped=1 failed=0 remaining=0 seconds=" in capsys.readouterr().out
    requests.clear()
    await card_art.sync_card_art(batch, "p1", None)
    assert not requests
    (tmp_path / "tiles/EX1_001.png").unlink()
    monkeypatch.setenv("CARD_ART_RENDERS", "all")
    await card_art.sync_card_art(batch, "p1", None)
    assert requests == ["/v1/tiles/EX1_001.png", "/v1/render/latest/enUS/512x/TOKEN.png"]


async def test_patch_rechecks_conditionally_and_resumes(mock_http, tmp_path):
    requests = []
    batch = {"A": False, "B": False}

    async def serve(request):
        requests.append(request.url.path)
        if len(requests) <= 2:
            return httpx.Response(200, content=PNG, headers={"ETag": '"original"'})
        assert request.headers["If-None-Match"] == '"original"'
        if request.url.path.endswith("A.png"):
            return httpx.Response(304)
        if len(requests) == 4:
            await asyncio.Event().wait()
        return httpx.Response(200, content=PNG, headers={"ETag": '"new"'})

    mock_http(serve)
    await card_art.sync_card_art(batch, "p1", None)
    unchanged, changed = tmp_path / "tiles/A.png", tmp_path / "tiles/B.png"
    original = unchanged.stat().st_ino, changed.stat().st_ino
    result = await card_art.sync_card_art(batch, "p2", asyncio.get_running_loop().time() + 0.1)
    assert result.remaining == 1
    await card_art.sync_card_art(batch, "p2", None)
    await card_art.sync_card_art(batch, "p2", None)
    assert requests[2:] == ["/v1/tiles/A.png", "/v1/tiles/B.png", "/v1/tiles/B.png"]
    assert unchanged.stat().st_ino == original[0]
    assert changed.stat().st_ino != original[1]


async def test_concurrency_and_nonblocking_volume_lock(mock_http, monkeypatch):
    monkeypatch.setenv("CARD_ART_CONCURRENCY", "3")
    active = peak = 0
    reached_limit, release = asyncio.Event(), asyncio.Event()

    async def serve(request):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        if active == 3:
            reached_limit.set()
        await release.wait()
        active -= 1
        return httpx.Response(200, content=PNG)

    mock_http(serve)
    batch = {str(i): False for i in range(12)}
    async with asyncio.timeout(3):
        manual = asyncio.create_task(card_art.sync_card_art(batch, "p1", None))
        await reached_limit.wait()
        overlap = await card_art.sync_card_art(batch, "p1", asyncio.get_running_loop().time() + 240)
        assert overlap.remaining == len(batch) and overlap.downloaded == 0
        release.set()
        assert (await manual).downloaded == len(batch)
    assert peak == 3
    assert (await card_art.sync_card_art(batch, "p1", None)).remaining == 0


@pytest.mark.parametrize("status", [429, 503, "timeout"])
async def test_backoff_and_retry_after(mock_http, monkeypatch, status):
    clock = 0
    sleeps = []

    async def advance(seconds):
        nonlocal clock
        clock += seconds
        sleeps.append(seconds)

    monkeypatch.setattr(card_art, "monotonic", lambda: clock)
    monkeypatch.setattr(asyncio, "sleep", advance)
    calls = 0

    def serve(request):
        nonlocal calls
        calls += 1
        if calls < 3:
            if status == "timeout":
                raise httpx.ReadTimeout("slow")
            return httpx.Response(status, headers={"Retry-After": "7"} if calls == 1 else {})
        return httpx.Response(200, content=PNG)

    mock_http(serve)
    result = await card_art.sync_card_art({"A": False}, "p1", None)
    assert sum(sleeps) == (3 if status == "timeout" else 9)
    assert result.downloaded == 1 and result.failed == 0


async def test_deadline_stops_backoff_and_new_requests(mock_http):
    requests = []

    def serve(request):
        requests.append(request.url.path)
        return httpx.Response(429, headers={"Retry-After": "3600"})

    mock_http(serve)
    async with asyncio.timeout(2):
        result = await card_art.sync_card_art({"A": False, "B": False}, "p1", asyncio.get_running_loop().time() + 0.1)
    assert requests == ["/v1/tiles/A.png"]
    assert result.remaining == 2


async def test_atomic_replacement_and_bad_response_keep_previous_copy(mock_http, monkeypatch, tmp_path):
    target = tmp_path / "tiles/A.png"
    original_replace = Path.replace
    replacements = []

    def observe_replace(source, destination):
        if destination == target:
            assert source != target and source.parent == target.parent
            assert source.read_bytes() == PNG
            assert not target.exists() or target.read_bytes() == PNG
            replacements.append(destination)
        return original_replace(source, destination)

    monkeypatch.setattr(Path, "replace", observe_replace)
    responses = iter([PNG, PNG[:20], PNG])
    mock_http(lambda request: httpx.Response(200, content=next(responses)))
    await card_art.sync_card_art({"A": False}, "p1", None)
    result = await card_art.sync_card_art({"A": False}, "p2", None)
    assert result.failed == result.remaining == 1
    assert target.read_bytes() == PNG and replacements == [target]
    await card_art.sync_card_art({"A": False}, "p2", None)
    assert replacements == [target, target] and not list(tmp_path.rglob("*.tmp"))


async def test_refresh_records_etag_and_startup_skips_images(mock_http, monkeypatch):
    db = Mock(cards=AsyncMock(), card_cache_meta=AsyncMock())
    db.cards.count_documents.return_value = 0
    monkeypatch.setattr(cards, "db", db)
    sync = AsyncMock()
    monkeypatch.setattr(cards, "sync_card_art", sync)
    mock_http(lambda request: httpx.Response(200, headers={"ETag": '"patch"'},
              json=[{"id": "A", "dbfId": 1, "collectible": True}, {"id": "B", "dbfId": 2, "type": "SPELL"}]))
    await cards.ensure_cards()
    sync.assert_not_awaited()
    start = asyncio.get_running_loop().time()
    assert await cards.refresh_cards() == 2
    assert db.card_cache_meta.update_one.await_args.args[1]["$set"]["etag"] == '"patch"'
    batch, patch, deadline = sync.await_args.args
    assert batch == {"A": True, "B": False} and patch == '"patch"'
    assert start + 240 <= deadline <= asyncio.get_running_loop().time() + 240
    await cards.refresh_cards(images_no_time_limit=True)
    sync.assert_awaited_with(batch, patch, None)


def test_local_urls_and_legacy_duel_snapshot(tmp_path):
    assert cards.tile_url("EX1_001") == "/card-art/tiles/EX1_001.png"
    assert cards.render_url("EX1_001") == "/card-art/render/EX1_001.png"
    card = DeckCard(dbf_id=1, card_id="EX1_001", name="Card", cost=1, count=1, rarity="FREE",
                    card_class="MAGE", type="SPELL", tile_url="https://old/tile", render_url="https://old/render")
    assert card.model_dump()["tile_url"] == card.model_dump()["render_url"] == ""
    for kind in ("tiles", "render"):
        (tmp_path / kind).mkdir()
        (tmp_path / kind / "EX1_001.png").write_bytes(PNG)
    assert card.model_dump()["tile_url"].startswith("/card-art/tiles/EX1_001.png?v=")
    assert card.model_dump()["render_url"].startswith("/card-art/render/EX1_001.png?v=")


async def test_adopt_existing_file_then_recheck_and_retry_404_on_patch(mock_http, tmp_path):
    (tmp_path / "tiles").mkdir()
    (tmp_path / "tiles/A.png").write_bytes(PNG)
    requests = []

    def serve(request):
        requests.append(request)
        if request.url.path.endswith("A.png"):
            assert request.headers["If-Modified-Since"]
            return httpx.Response(304)
        return httpx.Response(404 if len(requests) == 1 else 200, content=PNG)

    mock_http(serve)
    batch = {"A": False, "B": False}
    await card_art.sync_card_art(batch, "p1", None)
    await card_art.sync_card_art(batch, "p1", None)
    assert [r.url.path for r in requests] == ["/v1/tiles/B.png"]
    await card_art.sync_card_art(batch, "p2", None)
    assert [r.url.path for r in requests[1:]] == ["/v1/tiles/A.png", "/v1/tiles/B.png"]
    assert (tmp_path / "tiles/B.png").read_bytes() == PNG


async def test_exhausted_retries_do_not_block_other_cards(mock_http, monkeypatch):
    requests = []
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())

    def serve(request):
        requests.append(request.url.path)
        if request.url.path.endswith("A.png"):
            return httpx.Response(503)
        return httpx.Response(200, content=PNG)

    mock_http(serve)
    result = await card_art.sync_card_art({"A": False, "B": False}, "p1", None)
    assert result.failed == result.remaining == result.downloaded == 1
    assert requests == ["/v1/tiles/A.png"] * 3 + ["/v1/tiles/B.png"]
