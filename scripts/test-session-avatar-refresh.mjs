import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let pending = null;
let currentState = {};
const calls = [];
const realtime = require('../miniprogram/utils/realtime.js');
globalThis.wx = {
  cloud: {
    getTempFileURL({ fileList }) {
      return new Promise(resolve => {
        pending = () => resolve({ fileList: fileList.map(fileID => ({
          fileID, status: 0, tempFileURL: currentState.urls[fileID] || ''
        })) });
      });
    },
    callFunction({ data }) {
      if (data.action === 'deleteSession') calls.push(data.action);
      if (data.action === 'deleteSession') return Promise.resolve({ result: currentState.contentError
        ? { ok: false, error: 'SESSION_HAS_MATCHES' } : { ok: true, sessionId: currentState.session.session._id, deleted: true } });
      return Promise.resolve({ result: { ok: true, ...currentState.session } });
    }
  },
  showToast() {}, showLoading() {}, hideLoading() {}, navigateBack() { calls.push('back'); }
};
globalThis.getApp = () => ({ globalData: { openid: 'cast', playerId: 'cast' } });
let config;
globalThis.Page = page => { config = page; };
const api = require('../miniprogram/utils/api.js');
require('../miniprogram/pages/session/session.js');
const flush = async () => {
  await new Promise(resolve => setImmediate(resolve));
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
function page(data) {
  return Object.assign(Object.create(config), {
    data: JSON.parse(JSON.stringify({ ...config.data, ...data })),
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  });
}
const session = { _id: 's1', creatorOpenid: 'cast', assignMode: 'self', teamSize: 4, teams: {}, captains: {}, signed: ['cast', 'guest'], matchIds: [] };
function seed() {
  api.clearAvatarCache();
  currentState = {
    urls: { 'cloud://held': 'https://original', 'cloud://new-upload': 'https://changed' },
    session: { session, matches: [], playerMap: { cast: { nickName: '主', avatarUrl: '' }, guest: { nickName: '客', avatarUrl: 'cloud://held' } } }
  };
}
test('pending guest avatar stays on the same branch across updates, and keeps its URL during delete', async () => {
  seed();
  const sessionPage = page({ sessionId: 's1', me: 'cast' });
  await sessionPage.refresh();
  const before = sessionPage.data.pendingView.find(x => x.id === 'guest');
  assert.equal(before.avatarUrl, '');
  pending(); await flush();
  const ready = sessionPage.data.pendingView.find(x => x.id === 'guest');
  assert.equal(ready.avatarUrl, 'https://original');
  assert.equal(ready.avatarKey, before.avatarKey);
  currentState.urls['cloud://held'] = 'https://re-signed';
  await sessionPage.refresh(); await flush();
  const redraw = sessionPage.data.pendingView.find(x => x.id === 'guest');
  assert.equal(redraw.avatarUrl, ready.avatarUrl);
  assert.equal(redraw.avatarKey, ready.avatarKey);
  const otherAttached = currentState.session.playerMap.guest;
  currentState.session.playerMap.guest = { ...otherAttached, avatarUrl: 'cloud://new-upload' };
  pending();
  await sessionPage.refresh();
  // A new file replaces the previous portrait, then reaches the real URL on resolution.
  pending(); await flush();
  assert.equal(sessionPage.data.pendingView.find(x => x.id === 'guest').avatarUrl, 'https://changed');
  calls.length = 0;
  const held = sessionPage.data.pendingView.find(x => x.id === 'guest').avatarUrl;
  currentState.contentError = true;
  const deleting = sessionPage.deleteCurrentSession();
  assert.equal(sessionPage.data.pendingView.find(x => x.id === 'guest').avatarUrl, held);
  await deleting;
  assert.equal(sessionPage.data.error, '');
  assert.equal(sessionPage.data.pendingView.find(x => x.id === 'guest').avatarUrl, held);
  assert.deepEqual(calls, ['deleteSession']);
});
test('paused session poll does not reschedule after its async work finishes', async () => {
  const previous = [globalThis.setTimeout, globalThis.clearTimeout];
  const timers = new Set(); let n = 0, ticks = 0;
  globalThis.setTimeout = fn => { const t = { fn }; timers.add(t); return ++n; };
  globalThis.clearTimeout = id => timers.delete(id);
  let finish;
  const page = { _lastActivity: Date.now() };
  realtime.start(page, () => new Promise(resolve => { finish = resolve; ticks += 1; }), { activeMs: 10, idleMs: 15, immediate: false });
  try {
    assert.equal(timers.size, 1);
    const tick = [...timers][0]; timers.delete(tick); tick.fn();
    assert.equal(ticks, 1);
    realtime.stop(page);
    finish(); await flush();
    assert.equal(timers.size, 0);
  } finally { realtime.stop(page); globalThis.setTimeout = previous[0]; globalThis.clearTimeout = previous[1]; }
});
