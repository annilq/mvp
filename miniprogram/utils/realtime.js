// database_v2 禁用 watch（EC_ERR_SYSTEM empty addr）；按活跃度退避轮询，busy 防重入
function start(page, fn, opts) {
  stop(page);
  const o = typeof opts === 'number' ? { activeMs: 4000, idleMs: 15000 } : (opts || {});
  const activeMs = o.activeMs || 4000;
  const idleMs = o.idleMs || 15000;
  const immediate = o.immediate !== false;
  let busy = false, timer = null;
  const stopRun = () => { if (timer) { clearTimeout(timer); timer = null; } };

  page._lastActivity = Date.now();
  const schedule = () => {
    if (timer) clearTimeout(timer);
    if (page._realtimeStop !== stopRun) return;
    const idle = Date.now() - (page._lastActivity || 0);
    timer = setTimeout(() => {
      timer = null;
      tick();
    }, idle > 30000 ? idleMs : activeMs);
  };
  const tick = () => {
    if (busy || page._realtimeStop !== stopRun) return;
    busy = true;
    Promise.resolve(fn()).then(() => { busy = false; }, () => { busy = false; }).then(() => {
      if (page._realtimeStop === stopRun) schedule();
    });
  };
  page._realtimeStop = stopRun;
  schedule();
  if (immediate) tick();
}

function markActivity(page) {
  page._lastActivity = Date.now();
}

function stop(page) {
  if (page._realtimeStop) { page._realtimeStop(); page._realtimeStop = null; }
  if (page._pollTimer) { clearInterval(page._pollTimer); page._pollTimer = null; }
}

module.exports = { start, stop, markActivity };
