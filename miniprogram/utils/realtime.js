function start(page, fn, interval) {
  stop(page);
  let busy = false;
  const tick = () => {
    if (busy) return;
    busy = true;
    Promise.resolve(fn()).then(() => { busy = false; }, () => { busy = false; });
  };
  tick();
  page._pollTimer = setInterval(tick, interval || 1500);
}

function stop(page) {
  if (page._pollTimer) {
    clearInterval(page._pollTimer);
    page._pollTimer = null;
  }
}

module.exports = { start, stop };
