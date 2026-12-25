"""Connect 50 concurrent WebSocket clients and verify <1s fan-out latency.

Usage (while backend server is running on port 8000):
    python scripts/ws_load_test.py --clients 50 --url ws://127.0.0.1:8000/ws?matchId=demo&since=0
"""

import argparse
import asyncio
import json
import time

try:
    import websockets
except ImportError as exc:
    raise SystemExit("Install websockets first: pip install websockets") from exc


async def client_worker(
    idx: int,
    url: str,
    target_seq_holder: dict[str, int],
    latencies_ms: list[float],
    ready: asyncio.Event,
    start_ts: dict[str, float],
    done_event: asyncio.Event,
) -> None:
    async with websockets.connect(url) as ws:
        # Drain any initial replay quickly before waiting for live tick.
        while True:
            try:
                raw = await asyncio.wait_for(ws.recv(), timeout=0.35)
                msg = json.loads(raw)
                if msg.get("type") == "ball":
                    seq = int(msg["seq"])
                    if seq > target_seq_holder["max_seen"]:
                        target_seq_holder["max_seen"] = seq
            except asyncio.TimeoutError:
                break

        ready.set()

        while not done_event.is_set():
            raw = await asyncio.wait_for(ws.recv(), timeout=10.0)
            msg = json.loads(raw)
            if msg.get("type") != "ball":
                continue
            now = time.perf_counter()
            seq = int(msg["seq"])
            if start_ts["first_recv"] == 0.0 and seq > target_seq_holder["max_seen"]:
                start_ts["first_recv"] = now
                start_ts["live_seq"] = float(seq)
            if seq == int(start_ts["live_seq"]):
                latencies_ms.append((now - start_ts["first_recv"]) * 1000.0)
                return


async def run(url: str, num_clients: int) -> None:
    holder = {"max_seen": 0}
    latencies: list[float] = []
    start_ts = {"first_recv": 0.0, "live_seq": -1.0}
    done_event = asyncio.Event()
    ready_events = [asyncio.Event() for _ in range(num_clients)]

    tasks = [
        asyncio.create_task(
            client_worker(i, url, holder, latencies, ready_events[i], start_ts, done_event)
        )
        for i in range(num_clients)
    ]

    await asyncio.gather(*(e.wait() for e in ready_events))
    print(f"All {num_clients} clients connected. Waiting for next live ball...")
    await asyncio.gather(*tasks)

    latencies.sort()
    p50 = latencies[len(latencies) // 2]
    p95 = latencies[int(len(latencies) * 0.95) - 1]
    worst = latencies[-1]
    print(f"Fan-out across {len(latencies)} clients for seq={int(start_ts['live_seq'])}:")
    print(f"  p50={p50:.1f}ms  p95={p95:.1f}ms  max={worst:.1f}ms")
    if worst >= 1000.0:
        raise SystemExit(f"FAIL: max fan-out latency {worst:.1f}ms >= 1000ms")
    print("PASS: <1s fan-out verified.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--url", default="ws://127.0.0.1:8000/ws?matchId=demo&since=0")
    args = parser.parse_args()
    asyncio.run(run(args.url, args.clients))
