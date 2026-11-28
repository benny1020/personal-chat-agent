// The first delta is immediate; group subsequent tiny writes into 40 ms frames.
export function openTurnStream(res) {
  res.writeHead(200, {
    "Content-Type":"application/x-ndjson; charset=utf-8", "Cache-Control":"no-store, no-transform",
    "X-Accel-Buffering":"no",
  });
  res.flushHeaders();
  let queued = "", timer, lastWrite = 0;
  function write(frame) {
    if (res.destroyed || res.writableEnded) return;
    // A disconnected or stalled display must not hold up an approved action.
    if (res.writableLength > 256 * 1024) {res.destroy(); return;}
    res.write(JSON.stringify(frame)+"\n");
  }
  function flush() {
    clearTimeout(timer); timer = undefined;
    if (!queued) return;
    write({type:"text",delta:queued});
    queued = "";
    lastWrite = performance.now();
  }
  res.once("close",() => {clearTimeout(timer); queued = "";});
  return {
    progress(frame) {
      if (res.destroyed) return;
      if (frame.type === "reset") {flush(); write(frame); lastWrite = 0; return;}
      queued += frame.delta;
      const delay = lastWrite ? 40 - (performance.now() - lastWrite) : 0;
      if (delay <= 0 || queued.length >= 8192) flush();
      else timer ??= setTimeout(flush,delay);
    },
    finish(state) {
      flush();
      if (!res.destroyed) res.end(JSON.stringify({type:"state",state})+"\n");
    },
  };
}
