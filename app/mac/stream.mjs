function encodeFrame(frame) {
  // Foundation's AsyncLineSequence also treats Unicode line separators as delimiters.
  return (
    JSON.stringify(frame).replace(
      /[\u0085\u2028\u2029]/g,
      (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
    ) + "\n"
  );
}

// Send the first delta immediately and group subsequent writes for up to 40 ms.
export function openTurnStream(res) {
  res.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  let queued = "",
    timer,
    lastWrite = 0;
  function write(frame) {
    if (res.destroyed || res.writableEnded) return;
    // A disconnected or stalled display must not hold up an approved action.
    if (res.writableLength > 256 * 1024) {
      res.destroy();
      return;
    }
    res.write(encodeFrame(frame));
  }
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!queued) return;
    write({ type: "text", delta: queued });
    queued = "";
    lastWrite = performance.now();
  }
  res.once("close", () => {
    clearTimeout(timer);
    queued = "";
  });
  return {
    receipt(messageId, status) {
      write({ type: "receipt", messageId, status });
    },
    activity(label) {
      flush();
      write({ type: "activity", label });
    },
    progress(frame) {
      if (res.destroyed) return;
      if (frame.type === "reset") {
        flush();
        write(frame);
        lastWrite = 0;
        return;
      }
      queued += frame.delta;
      const delay = lastWrite ? 40 - (performance.now() - lastWrite) : 0;
      if (delay <= 0 || queued.length >= 8192) flush();
      else timer ??= setTimeout(flush, delay);
    },
    finish(state, stateETag) {
      flush();
      if (!res.destroyed) res.end(encodeFrame({ type: "state", state, stateETag }));
    },
  };
}
