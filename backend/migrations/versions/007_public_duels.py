"""Indexes used by public duels and anonymous create rate limiting."""
from lib.db import db


async def upgrade() -> None:
    await db.duels.create_index("id", unique=True)
    await db.duels.create_index([("phase", 1), ("updated_at", -1)])
    await db.duels.create_index("updated_at")
    await db.duel_rate_limits.create_index("expires_at", expireAfterSeconds=0)
