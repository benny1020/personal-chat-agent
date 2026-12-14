// Host link: the server -> Mac execution contract from the architecture
// pack (section 12), as transport-agnostic logic.
//
// The Mac is never polled and exposes no domain or open port. It opens one
// outbound connection to the server and registers; the server pushes
// asynchronous run requests down that channel, the Mac streams progress
// events back up it, and an approval decision resumes a paused run over
// the same channel. This module owns the contract only — run dispatch,
// idempotency, the offline queue, approval pause/resume, reconnect
// backoff and the fixed event vocabulary. A websocket (or any duplex
// transport) plugs in through `send`/`receive`; device credentials belong
// to that transport's auth and never appear in a payload here.
//
// There is no separate server yet: the Mac host still runs the scheduler
// itself. This is the contract a split server would speak, kept honest by
// golden tests instead of a pretend network.

import { sanitizeOrigin } from "./login-handoff.mjs";

/** Streaming event vocabulary, fixed at these nine types (pack section 3). */
export const EVENT_TYPES = Object.freeze([
  "message.delta",
  "message.done",
  "approval.request",
  "approval.decided",
  "browser.handoff",
  "browser.resumed",
  "task.progress",
  "task.done",
  "proactive.offer",
]);

export const HEARTBEAT_MS = 30 * 1000;
export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 60 * 1000;
export const DEFAULT_RUN_TIMEOUT_MS = 30 * 60 * 1000;

const RISK_LEVELS = new Set(["low", "high"]);

/**
 * Build one outbound event, refusing shapes the contract does not allow:
 * unknown types, an approval card without risk grade or expiry, a handoff
 * carrying more than an origin, a proactive offer without evidence.
 */
export function makeEvent(type, fields = {}) {
  if (!EVENT_TYPES.includes(type)) throw new Error(`알 수 없는 이벤트 타입: ${type}`);
  const event = { type, ...fields };
  if (type === "approval.request") {
    if (!event.summary) throw new Error("승인 카드에는 작업 설명이 필요해요.");
    if (!RISK_LEVELS.has(event.risk)) throw new Error("승인 카드에는 위험 등급(low/high)이 필요해요.");
    if (!Number.isFinite(event.expiresAt)) throw new Error("승인 카드에는 만료 시각이 필요해요.");
  }
  if (type === "browser.handoff") {
    const origin = sanitizeOrigin(event.origin || "");
    if (!origin) throw new Error("로그인 인계에는 사이트 origin이 필요해요.");
    event.origin = origin; // path, query and userinfo never survive
  }
  if (type === "proactive.offer" && !event.evidence) {
    throw new Error("먼저 제안에는 근거(evidence)가 필요해요.");
  }
  return Object.freeze(event);
}

/** Exponential reconnect backoff with a cap; jitter is the caller's choice. */
export function nextBackoffMs(attempt, jitterMs = 0) {
  const base = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempt));
  return base + Math.max(0, jitterMs);
}

/**
 * A heartbeat only proves the outbound channel is alive. It is not
 * polling: work is never fetched by asking, it is pushed by the server.
 */
export function heartbeatDue(lastBeatAt, now) {
  return now - lastBeatAt >= HEARTBEAT_MS;
}

const TERMINAL = new Set(["completed", "failed", "missed"]);

/**
 * What the user sees for a run while the Mac is unreachable: still queued
 * inside its deadline is "대기 중", past it is "놓쳤음" — never silently
 * dropped and never shown as running.
 */
export function runStatusLabel(run, now) {
  if (run.status === "queued") return now > run.deadlineAt ? "놓쳤음" : "대기 중";
  return {
    running: "실행 중",
    approval_needed: "승인 대기",
    completed: "완료",
    failed: "실패",
    missed: "놓쳤음",
  }[run.status];
}

/**
 * The Mac side of the link.
 *
 * - connect() registers over the outbound channel and flushes the queue.
 * - receive({type:"run.dispatch", ...}) accepts asynchronously (202-style
 *   receipt) and executes when connected; while disconnected the request
 *   waits in the queue instead of being lost.
 * - run_id is the idempotency key: a re-sent dispatch after reconnect
 *   returns the existing run and never executes twice.
 * - An executor pauses with ctx.requestApproval(...); receive of
 *   {type:"run.resume", runId, decision} resolves it. If the approval
 *   expires first (tick), the pause resolves as "expired" — a decision
 *   that arrives late changes nothing.
 */
export function createHostLink({ deviceId, send, execute, now = Date.now } = {}) {
  if (!deviceId) throw new Error("기기 식별자가 필요해요.");
  if (typeof send !== "function" || typeof execute !== "function") {
    throw new Error("send와 execute 함수가 필요해요.");
  }
  let connected = false;
  let reconnectAttempt = 0;
  let lastBeatAt = null;
  const runs = new Map(); // runId -> run record
  const queue = []; // runIds waiting for a connection, FIFO

  function emit(type, fields) {
    if (connected) send(makeEvent(type, fields));
  }

  function start(run) {
    run.status = "running";
    run.startedAt = now();
    emit("task.progress", { runId: run.runId, state: "started" });
    const ctx = {
      emit: (type, fields = {}) => emit(type, { runId: run.runId, ...fields }),
      requestApproval({ summary, risk, expiresAt }) {
        run.status = "approval_needed";
        run.approval = { summary, risk, expiresAt, decision: null };
        emit("approval.request", { runId: run.runId, summary, risk, expiresAt });
        return new Promise((resolve) => {
          run.approval.resolve = resolve;
        });
      },
    };
    Promise.resolve()
      .then(() => execute(run.request, ctx))
      .then((result) => {
        run.status = "completed";
        run.result = result ?? null;
        run.finishedAt = now();
        emit("task.done", { runId: run.runId, state: "completed", result: run.result });
      })
      .catch((error) => {
        run.status = "failed";
        run.error = String(error?.message || error);
        run.finishedAt = now();
        emit("task.done", { runId: run.runId, state: "failed", error: run.error });
      });
  }

  function flushQueue() {
    while (connected && queue.length) {
      const run = runs.get(queue.shift());
      if (run && run.status === "queued") start(run);
    }
  }

  function dispatch(request) {
    const { runId } = request || {};
    if (!runId || !request.instruction) throw new Error("실행 요청에는 run_id와 instruction이 필요해요.");
    const existing = runs.get(runId);
    if (existing) return { status: 202, runId, duplicate: true, state: existing.status };
    const run = {
      runId,
      request: Object.freeze({ ...request }),
      status: "queued",
      queuedAt: now(),
      deadlineAt: now() + (request.timeoutMs || DEFAULT_RUN_TIMEOUT_MS),
      startedAt: null,
      finishedAt: null,
      approval: null,
      result: null,
      error: null,
    };
    runs.set(runId, run);
    queue.push(runId);
    flushQueue();
    return { status: 202, runId, duplicate: false, state: run.status };
  }

  function resume(runId, decision) {
    const run = runs.get(runId);
    if (!run || run.status !== "approval_needed" || !run.approval || run.approval.decision) {
      return null; // unknown, not paused, or already decided: late signals are inert
    }
    if (decision !== "approved" && decision !== "rejected") return null;
    run.approval.decision = decision;
    run.status = "running";
    emit("approval.decided", { runId, decision });
    run.approval.resolve(decision);
    return { runId, decision };
  }

  return {
    connect() {
      connected = true;
      reconnectAttempt = 0;
      lastBeatAt = now();
      // Registration carries identity only; the device credential is the
      // transport's auth header, never a payload field.
      send(Object.freeze({ type: "host.register", deviceId }));
      flushQueue();
    },
    disconnect() {
      connected = false;
      return nextBackoffMs(reconnectAttempt++);
    },
    receive(message) {
      if (!message || typeof message.type !== "string") return null;
      if (message.type === "run.dispatch") return dispatch(message.request || message);
      if (message.type === "run.resume") return resume(message.runId, message.decision);
      if (message.type === "ping") {
        lastBeatAt = now();
        return { type: "pong" };
      }
      return null;
    },
    /** Advance time-based transitions: missed runs, expired approvals. */
    tick(at = now()) {
      for (const run of runs.values()) {
        if (run.status === "queued" && at > run.deadlineAt) {
          run.status = "missed";
          run.finishedAt = at;
          const index = queue.indexOf(run.runId);
          if (index >= 0) queue.splice(index, 1);
          emit("task.done", { runId: run.runId, state: "missed" });
        }
        if (
          run.status === "approval_needed" &&
          run.approval &&
          !run.approval.decision &&
          at > run.approval.expiresAt
        ) {
          run.approval.decision = "expired";
          run.status = "running";
          emit("approval.decided", { runId: run.runId, decision: "expired" });
          run.approval.resolve("expired");
        }
      }
    },
    view(runId, at = now()) {
      const run = runs.get(runId);
      if (!run) return null;
      return {
        runId: run.runId,
        status: run.status,
        label: runStatusLabel(run, at),
        queuedAt: run.queuedAt,
        deadlineAt: run.deadlineAt,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        result: run.result,
        error: run.error,
      };
    },
    get connected() {
      return connected;
    },
    get lastBeatAt() {
      return lastBeatAt;
    },
    isTerminal: (runId) => TERMINAL.has(runs.get(runId)?.status),
  };
}
