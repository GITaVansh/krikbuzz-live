import asyncio
import json
import logging
from typing import Any

from app.config import settings

logger = logging.getLogger("krikbuzz.hub")


class MatchHub:
    """In-memory per-match fan-out hub with optional Redis Pub/Sub relay."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}
        self._redis_client: Any = None
        self._redis_pubsub: Any = None
        self._listener_task: asyncio.Task[None] | None = None
        self._instance_id = f"node-{id(self)}"

    def subscribe(self, match_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._subscribers.setdefault(match_id, set()).add(queue)
        return queue

    def unsubscribe(self, match_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subscribers.get(match_id)
        if not subs:
            return
        subs.discard(queue)
        if not subs:
            self._subscribers.pop(match_id, None)

    def _fanout_local(self, match_id: str, payload: dict[str, Any]) -> None:
        subs = self._subscribers.get(match_id)
        if not subs:
            return
        for queue in list(subs):
            queue.put_nowait(payload)

    async def publish(self, match_id: str, payload: dict[str, Any]) -> None:
        self._fanout_local(match_id, payload)
        if self._redis_client is not None:
            envelope = json.dumps(
                {"origin": self._instance_id, "match_id": match_id, "payload": payload}
            )
            try:
                await self._redis_client.publish(f"krikbuzz:match:{match_id}", envelope)
            except Exception as exc:
                logger.warning("Redis publish failed; local fan-out only: %s", exc)

    async def start_redis(self) -> None:
        if not settings.redis_url:
            return
        try:
            import redis.asyncio as aioredis

            client = aioredis.from_url(settings.redis_url, decode_responses=True)
            await client.ping()
            pubsub = client.pubsub()
            await pubsub.psubscribe("krikbuzz:match:*")
            self._redis_client = client
            self._redis_pubsub = pubsub
            self._listener_task = asyncio.create_task(self._listen_redis())
            logger.info("Redis Pub/Sub enabled for MatchHub")
        except Exception as exc:
            logger.warning("Redis unavailable; using in-memory MatchHub: %s", exc)
            self._redis_client = None
            self._redis_pubsub = None

    async def _listen_redis(self) -> None:
        if self._redis_pubsub is None:
            return
        try:
            async for message in self._redis_pubsub.listen():
                if message.get("type") != "pmessage":
                    continue
                raw = message.get("data")
                if not isinstance(raw, str):
                    continue
                data = json.loads(raw)
                if data.get("origin") == self._instance_id:
                    continue
                match_id = data.get("match_id")
                payload = data.get("payload")
                if isinstance(match_id, str) and isinstance(payload, dict):
                    self._fanout_local(match_id, payload)
        except asyncio.CancelledError:
            return
        except Exception as exc:
            logger.warning("Redis listener stopped: %s", exc)

    async def stop_redis(self) -> None:
        if self._listener_task is not None:
            self._listener_task.cancel()
            try:
                await self._listener_task
            except asyncio.CancelledError:
                pass
            self._listener_task = None
        if self._redis_pubsub is not None:
            await self._redis_pubsub.close()
            self._redis_pubsub = None
        if self._redis_client is not None:
            await self._redis_client.close()
            self._redis_client = None


hub = MatchHub()
