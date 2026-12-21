"""Resumable, single-writer HearthstoneJSON art mirror for the scheduled refresh."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
from email.utils import formatdate, parsedate_to_datetime
import fcntl
import json
import logging
import os
from pathlib import Path
import re
from time import monotonic, time

import httpx

ART_DIR = Path("/srv/card-art")
CDN = "https://art.hearthstonejson.com/v1"
SOURCES = {"tiles": "tiles", "render": "render/latest/enUS/512x"}
HEADERS = {"User-Agent": "HSDeckStash/1.0 (https://hsdeckstash.com)", "Referer": "https://hsdeckstash.com"}
CARD_ID = re.compile(r"[A-Za-z0-9_-]+")
logger = logging.getLogger(__name__)


def tile_url(card_id: str) -> str:
    return f"/card-art/tiles/{card_id}.png"


def render_url(card_id: str) -> str:
    return f"/card-art/render/{card_id}.png"


def available_url(url: str) -> str:
    """Use the existing no-art UI on a miss. Bust browser caches on replacement."""
    if not re.fullmatch(r"/card-art/(tiles|render)/[A-Za-z0-9_-]+\.png", url):
        return ""
    try:
        version = (ART_DIR / url.removeprefix("/card-art/")).stat().st_mtime_ns
    except FileNotFoundError:
        return ""
    return f"{url}?v={version}"


@dataclass
class Progress:
    remaining: int
    downloaded: int = 0
    skipped: int = 0
    failed: int = 0

    def summary(self, seconds: float) -> str:
        return (f"Card art: downloaded={self.downloaded} skipped={self.skipped} "
                f"failed={self.failed} remaining={self.remaining} seconds={seconds:.1f}")


def _replace(path: Path, content: bytes) -> None:
    # One writer per path under the volume lock. Reuse any temp left by SIGKILL.
    temp = path.with_suffix(".tmp")
    try:
        temp.write_bytes(content)
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def _retry_after(value: str | None) -> float:
    if not value:
        return 0
    try:
        return float(value) if value.isdigit() else parsedate_to_datetime(value).timestamp() - time()
    except (TypeError, ValueError, OverflowError):
        return 0


@dataclass
class _Downloads:
    client: httpx.AsyncClient
    resume_at: float = 0

    async def get(self, url: str, headers: dict) -> httpx.Response:
        for attempt in range(3):
            # A rate limit applies to the shared client, including new requests.
            while (wait := self.resume_at - monotonic()) > 0:
                await asyncio.sleep(wait)
            delay = 2 ** attempt
            try:
                response = await self.client.get(url, headers=headers)
            except httpx.TransportError:
                if attempt == 2:
                    raise
            else:
                if response.status_code in (200, 304, 404):
                    return response
                retry_after = _retry_after(response.headers.get("Retry-After"))
                if response.status_code == 429 or retry_after > 0:
                    self.resume_at = max(self.resume_at, monotonic() + max(delay, retry_after))
                if attempt == 2 or not (response.status_code == 429 or response.is_server_error):
                    response.raise_for_status()
                    raise ValueError(f"unexpected status {response.status_code}")
            await asyncio.sleep(delay)
        raise AssertionError("unreachable")


async def _sync_one(downloads: _Downloads, index: dict, patch: str | None,
                    kind: str, card_id: str) -> bool:
    key = f"{kind}/{card_id}.png"
    path = ART_DIR / key
    entry = index.get(key, {})
    headers = {}
    if path.is_file():
        if not entry:
            # A previous process may have exited between publishing the PNG
            # and saving its validator. Adopt it without an ordinary CDN hit.
            index[key] = {"patch": patch}
            return False
        if not patch or entry.get("patch") == patch:
            return False
        if entry.get("etag"):
            headers["If-None-Match"] = entry["etag"]
        else:
            headers["If-Modified-Since"] = entry.get("modified") or formatdate(path.stat().st_mtime, usegmt=True)
    elif entry.get("missing") and (not patch or entry.get("patch") == patch):
        return False

    response = await downloads.get(f"{CDN}/{SOURCES[kind]}/{card_id}.png", headers)
    if response.status_code == 404:
        # Keep serving the last good copy if the CDN temporarily loses a file.
        index[key] = {**entry, "patch": patch, "missing": True}
        return False
    if response.status_code == 304 and headers:
        index[key] = {**entry, "patch": patch, "missing": False}
        return False
    if not response.content.startswith(b"\x89PNG\r\n\x1a\n") or not response.content.endswith(b"IEND\xaeB`\x82"):
        raise ValueError("invalid or incomplete PNG")
    _replace(path, response.content)
    index[key] = {"patch": patch, "etag": response.headers.get("ETag"),
                  "modified": response.headers.get("Last-Modified")}
    return True


async def sync_card_art(cards: dict[str, bool], patch: str | None, deadline: float | None) -> Progress:
    """Mirror tiles first, then renders. Each value marks a collectible card."""
    loop = asyncio.get_running_loop()
    start = loop.time()
    concurrency = max(1, min(32, int(os.getenv("CARD_ART_CONCURRENCY", "16"))))
    include_all = os.getenv("CARD_ART_RENDERS", "collectible") == "all"
    ordered = sorted((key for key in cards if CARD_ID.fullmatch(key)), key=lambda key: not cards[key])
    renders = ordered if include_all else [key for key in ordered if cards[key]]
    progress = Progress(len(ordered) + len(renders))
    work = ((kind, key) for kind, keys in (("tiles", ordered), ("render", renders)) for key in keys)

    ART_DIR.mkdir(parents=True, exist_ok=True)
    with (ART_DIR / ".lock").open("a") as lock:
        # Kernel ownership expires on close or process death, including a job timeout.
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(progress.summary(loop.time() - start), "locked")
            return progress

        for kind in SOURCES:
            (ART_DIR / kind).mkdir(exist_ok=True)
        manifest = ART_DIR / ".index.json"
        previous = json.loads(manifest.read_bytes()) if manifest.exists() else {}
        # Each entry records the cards.json ETag last checked for this file.
        # Comparing per file lets even a partial patch pass resume next hour.
        index = previous.copy()

        async def worker() -> None:
            # Shared iterator, advanced synchronously only when a worker is free.
            while deadline is None or loop.time() < deadline:
                item = next(work, None)
                if item is None:
                    return
                kind, card_id = item
                try:
                    if await _sync_one(downloads, index, patch, kind, card_id):
                        progress.downloaded += 1
                    else:
                        progress.skipped += 1
                    progress.remaining -= 1
                except (httpx.HTTPError, ValueError) as exc:
                    if progress.failed < 3:
                        logger.warning("Card art %s/%s: %s", kind, card_id, exc)
                    progress.failed += 1

        try:
            async with asyncio.timeout_at(deadline), httpx.AsyncClient(
                headers=HEADERS, follow_redirects=True, timeout=15,
                limits=httpx.Limits(max_connections=concurrency, max_keepalive_connections=concurrency),
            ) as client:
                downloads = _Downloads(client)
                async with asyncio.TaskGroup() as group:
                    for _ in range(concurrency):
                        group.create_task(worker())
        except TimeoutError:
            pass  # In-flight work, including long Retry-After waits, resumes next hour.
        finally:
            if index != previous:
                _replace(manifest, json.dumps(index, separators=(",", ":")).encode())
            print(progress.summary(loop.time() - start))
    return progress
