// 优先使用云数据库实时推送；不可用时按活跃度退避轮询
function start(page, fn, opts) {
  stop(page);
  const o = typeof opts === 'number'
    ? { activeMs: 4000, idleMs: 15000 }
    : (opts || {});
  const activeMs = o.activeMs || 4000;
  const idleMs = o.idleMs || 15000;
  let busy = false, watcher = null, timer = null, stopped = false, established = false;

  page._lastActivity = Date.now();
  const tick = () => {
    if (stopped || busy) return;
    busy = true;
    Promise.resolve(fn()).then(() => { busy = false; }, () => { busy = false; });
  };
  const schedule = () => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    const idle = Date.now() - (page._lastActivity || 0);
    timer = setTimeout(() => {
      timer = null;
      tick();
      schedule();
    }, idle > 30000 ? idleMs : activeMs);
  };
  // 基础库 3.18.x 在 watch 初始化期间 close() 后，initWatchFail 会抛不可捕获的状态机异常；
  // 只在首个 onChange 确认建立后再关闭，未建立时等它自己成功/失败再收尾。
  const closeWatcher = () => {
    if (!watcher || !established) return;
    const w = watcher;
    watcher = null;
    try { w.close(); } catch (e) {}
  };

  if (o.watch && wx.cloud && wx.cloud.database) {
    try {
      watcher = wx.cloud.database().collection(o.watch.collection).doc(o.watch.docId).watch({
        onChange: () => {
          established = true;
          if (stopped) { closeWatcher(); return; }
          tick();
        },
        onError: () => {
          watcher = null;
          if (!stopped) schedule();
        }
      });
    } catch (e) {
      watcher = null;
      schedule();
    }
  } else {
    schedule();
  }

  page._realtimeTick = tick;
  page._realtimeStop = () => {
    stopped = true;
    closeWatcher();
    if (timer) { clearTimeout(timer); timer = null; }
  };
  tick();
}

function markActivity(page) {
  page._lastActivity = Date.now();
}

function stop(page) {
  if (page._realtimeStop) { page._realtimeStop(); page._realtimeStop = null; }
  if (page._pollTimer) { clearInterval(page._pollTimer); page._pollTimer = null; }
}

module.exports = { start, stop, markActivity };
