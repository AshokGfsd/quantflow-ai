"""Resource-aware job queues for the AI server.

Each lane runs one job at a time (the model service, the research worker,
the sentiment worker). Jobs wait in priority order for a bounded time
instead of failing at once when the lane is busy, and a job that needs
memory is refused before it starts if the server does not have it.
"""
import asyncio
import heapq
import itertools
import os
import time
from contextlib import asynccontextmanager

from fastapi import HTTPException

INTERACTIVE, NORMAL, BATCH = 0, 1, 2
PRIORITY_NAMES = {INTERACTIVE: "interactive", NORMAL: "normal", BATCH: "batch"}
MAX_QUEUED = 4


def _read(path):
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return None


def memory_snapshot(meminfo="/proc/meminfo", cgroup=None):
    """Host memory in bytes (None when unknown). The gateway's own container limit is not the models' limit,
    so a cgroup directory is read only when one is given explicitly."""
    info = _read(meminfo)
    available = total = None
    if info:
        values = {}
        for line in info.splitlines():
            parts = line.split()
            if len(parts) >= 2 and parts[1].isdigit():
                values[parts[0].rstrip(":")] = int(parts[1]) * 1024
        available, total = values.get("MemAvailable"), values.get("MemTotal")
    limit, current = (_read(cgroup + "/memory.max"), _read(cgroup + "/memory.current")) if cgroup else (None, None)
    if limit and current and limit.strip().isdigit() and current.strip().isdigit():
        cap, used = int(limit), int(current)
        total = cap if total is None else min(total, cap)
        free = max(0, cap - used)
        available = free if available is None else min(available, free)
    return {"availableBytes": available, "totalBytes": total}


def load_snapshot():
    try:
        return {"load": [round(x, 2) for x in os.getloadavg()], "cpus": os.cpu_count()}
    except OSError:
        return {"load": None, "cpus": os.cpu_count()}


class Ticket:
    def __init__(self, queue, lane, kind, priority):
        self.queue, self.lane, self.kind, self.priority = queue, lane, kind, priority
        self.waited = 0.0
        self.released = False

    def release(self):
        """Idempotent, so a streamed response can release from both its generator and its background task."""
        if not self.released:
            self.released = True
            self.queue._release(self)


class JobQueue:
    def __init__(self, lanes, clock=time.time, memory=memory_snapshot):
        self.clock, self.memory = clock, memory
        self.running = {lane: None for lane in lanes}
        self.waiting = {lane: [] for lane in lanes}
        self.order = itertools.count()
        self.completed = {lane: 0 for lane in lanes}
        self.refused = {lane: 0 for lane in lanes}

    async def acquire(self, lane, kind, priority=NORMAL, max_wait=8.0):
        ticket = Ticket(self, lane, kind, priority)
        if self.running[lane] is None and not self.waiting[lane]:
            self._start(ticket)
            return ticket
        if len(self.waiting[lane]) >= MAX_QUEUED or max_wait <= 0:
            self.refused[lane] += 1
            raise HTTPException(429, "AI worker busy; queue full" if max_wait > 0 else "AI worker busy")
        future = asyncio.get_running_loop().create_future()
        entry = [priority, next(self.order), ticket, future, time.monotonic()]
        heapq.heappush(self.waiting[lane], entry)
        try:
            await asyncio.wait_for(asyncio.shield(future), timeout=max_wait)
        except (TimeoutError, asyncio.CancelledError) as exc:
            if future.done() and not future.cancelled():
                ticket.release()  # Started just as the wait ended; give the lane back.
            else:
                future.cancel()
                self.waiting[lane] = [e for e in self.waiting[lane] if e[2] is not ticket]
                heapq.heapify(self.waiting[lane])
            if isinstance(exc, asyncio.CancelledError):
                raise
            self.refused[lane] += 1
            raise HTTPException(429, "AI worker busy; try again shortly") from None
        return ticket

    @asynccontextmanager
    async def slot(self, lane, kind, priority=NORMAL, max_wait=8.0):
        ticket = await self.acquire(lane, kind, priority, max_wait)
        try:
            yield ticket
        finally:
            ticket.release()

    def _start(self, ticket, queued_at=None):
        ticket.waited = 0.0 if queued_at is None else time.monotonic() - queued_at
        self.running[ticket.lane] = {"kind": ticket.kind, "priority": PRIORITY_NAMES[ticket.priority], "startedAt": int(self.clock()), "ticket": ticket}

    def _release(self, ticket):
        current = self.running.get(ticket.lane)
        if current is None or current["ticket"] is not ticket:
            return
        self.running[ticket.lane] = None
        self.completed[ticket.lane] += 1
        heap = self.waiting[ticket.lane]
        while heap:
            _, _, nxt, future, queued_at = heapq.heappop(heap)
            if future.done():
                continue
            self._start(nxt, queued_at)
            future.set_result(None)
            return

    def busy(self, lane):
        return self.running[lane] is not None

    def require_memory(self, need_bytes, what):
        """Refuse before starting when the server clearly cannot hold the job. Unknown memory is not a refusal."""
        available = self.memory().get("availableBytes")
        if need_bytes and available is not None and available < need_bytes:
            raise HTTPException(503, f"Not enough free memory on the AI server for {what}: needs {need_bytes / 1024**3:.1f} GiB, {available / 1024**3:.1f} GiB free")

    def snapshot(self):
        lanes = {}
        for lane, job in self.running.items():
            queued = sorted(e for e in self.waiting[lane] if not e[3].done())
            lanes[lane] = {
                "running": None if job is None else {k: job[k] for k in ("kind", "priority", "startedAt")},
                "queued": [{"kind": e[2].kind, "priority": PRIORITY_NAMES[e[0]]} for e in queued],
                "completed": self.completed[lane],
                "refused": self.refused[lane],
            }
        return {"lanes": lanes, "memory": self.memory(), **load_snapshot(), "maxQueued": MAX_QUEUED}


def _cpu_times(stat="/proc/stat"):
    text = _read(stat)
    if not text or not text.startswith("cpu "):
        return None
    values = [int(v) for v in text.split("\n", 1)[0].split()[1:] if v.isdigit()]
    if len(values) < 4:
        return None
    idle = values[3] + (values[4] if len(values) > 4 else 0)
    return sum(values), idle


async def cpu_percent(stat="/proc/stat", interval=0.2):
    """Host CPU use over a short sample, 0–100. None when /proc/stat is unavailable."""
    import asyncio
    first = _cpu_times(stat)
    if first is None:
        return None
    await asyncio.sleep(interval)
    second = _cpu_times(stat)
    if second is None or second[0] <= first[0]:
        return None
    busy = (second[0] - first[0]) - (second[1] - first[1])
    return round(100 * busy / (second[0] - first[0]), 1)


def host_uptime(path="/proc/uptime"):
    text = _read(path)
    try:
        return int(float(text.split()[0])) if text else None
    except (ValueError, IndexError):
        return None


def disk_snapshot(path):
    import shutil
    try:
        u = shutil.disk_usage(path)
        return {"path": path, "totalBytes": u.total, "freeBytes": u.free}
    except OSError:
        return {"path": path, "totalBytes": None, "freeBytes": None}

