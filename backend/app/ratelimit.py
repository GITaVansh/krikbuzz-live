from collections import defaultdict, deque
import time


class SlidingWindowRateLimiter:
    def __init__(self, max_events: int = 5, window_seconds: float = 10.0) -> None:
        self.max_events = max_events
        self.window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str) -> tuple[bool, float]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        events = self._buckets[key]

        while events and events[0] <= cutoff:
            events.popleft()

        if len(events) >= self.max_events:
            retry_after = max(0.1, self.window_seconds - (now - events[0]))
            return False, retry_after

        events.append(now)
        return True, 0.0

    def reset(self) -> None:
        self._buckets.clear()
