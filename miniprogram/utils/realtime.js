// database_v2 禁用 watch（EC_ERR_SYSTEM empty addr）；按活跃度退避轮询，busy 防重入
function start(page, fn, opts) {
  stop(page);
  const o = typeof opts === 'number' ? { activeMs: 4000, idleMs: 15000 } : (opts || {});
  const activeMs = o.activeMs || 4000;
  const idleMs = o.idleMs || 15000;
  const immediate = o.immediate !== false;
  let busy = false, timer = null;

  page._lastActivity = Date.now();
  const tick = () => {
    if (busy) return;
    busy = true;
    Promise.resolve(fn()).then(() => { busy = false; }, () => { busy = false; });
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    const idle = Date.now() - (page._lastActivity || 0);
    timer = setTimeout(() => {
      timer = null;
      tick();
      schedule();
    }, idle > 30000 ? idleMs : activeMs);
  };

  page._realtimeStop = () => { if (timer) { clearTimeout(timer); timer = null; } };
  if (immediate) tick();
  schedule();
}

function markActivity(page) {
  page._lastActivity = Date.now();
}

function stop(page) {
  if (page._realtimeStop) { page._realtimeStop(); page._realtimeStop = null; }
  if (page._pollTimer) { clearInterval(page._pollTimer); page._pollTimer = null; }
}

module.exports = { start, stop, markActivity };
