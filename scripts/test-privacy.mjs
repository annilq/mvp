import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PRIVACY_TXT_PATH, renderPrivacyText } from './export-privacy-txt.mjs';

const require = createRequire(import.meta.url);
const privacyPath = require.resolve('../miniprogram/utils/privacy.js');
const contentPath = require.resolve('../miniprogram/utils/privacy-content.js');
const componentPath = require.resolve('../miniprogram/components/privacy-gate/index.js');
const privacyPagePath = require.resolve('../miniprogram/pages/privacy/privacy.js');
const read = rel => fs.readFileSync(require.resolve('../miniprogram/' + rel), 'utf8');

function loadFresh(path) {
  delete require.cache[path];
  return require(path);
}

function setupWx(options = {}) {
  const storage = options.storage || {};
  const toasts = [];
  const calls = { exit: 0, toast: 0 };
  const wx = {
    getStorageSync(key) { return storage[key]; },
    setStorageSync(key, value) {
      if (options.failWrite) throw new Error('storage full');
      storage[key] = value;
    },
    showToast(opts) { calls.toast += 1; toasts.push(opts); },
    exitMiniProgram(opts) {
      calls.exit += 1;
      if (options.exitFails && opts.fail) opts.fail({ errMsg: 'exitMiniProgram:fail' });
    }
  };
  if (options.noExit) delete wx.exitMiniProgram;
  globalThis.wx = wx;
  return { storage, toasts, calls };
}

function acceptedRecord() {
  return { version: '2026-12-31', acceptedAt: '2026-12-31T00:00:00.000Z' };
}

function loadComponent() {
  let config;
  globalThis.Component = c => { config = c; };
  loadFresh(componentPath);
  delete globalThis.Component;
  return config;
}

function makeComponent(config) {
  const events = [];
  const instance = {
    data: JSON.parse(JSON.stringify(config.data)),
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, detail) { events.push({ name, detail }); }
  };
  Object.assign(instance, config.methods);
  return { instance, events };
}

test('privacy consent is local, versioned and survives a fresh module load', () => {
  setupWx();
  let privacy = loadFresh(privacyPath);
  assert.equal(privacy.hasAccepted(), false);

  const record = privacy.accept();
  assert.equal(record.version, privacy.POLICY_VERSION);
  assert.equal(privacy.hasAccepted(), true);

  privacy = loadFresh(privacyPath);
  assert.equal(privacy.hasAccepted(), true, 'a new app launch reads the saved consent');
  globalThis.wx.getStorageSync = () => ({ version: 'old-policy', acceptedAt: record.acceptedAt });
  assert.equal(privacy.hasAccepted(), false, 'an outdated policy asks again');
  globalThis.wx.getStorageSync = () => { throw new Error('storage unavailable'); };
  assert.equal(privacy.hasAccepted(), false, 'unreadable storage is treated as not accepted');
});

test('cloud function calls wait until consent is saved and guard is installed once', async () => {
  const { storage } = setupWx();
  const privacy = loadFresh(privacyPath);
  const calls = [];
  const cloud = {
    callFunction(options) {
      calls.push(options.name);
      return Promise.resolve(options.name);
    }
  };

  assert.equal(privacy.guardCloudCalls(cloud), true);
  assert.equal(privacy.guardCloudCalls(cloud), false, 'the cloud object is wrapped once');
  const pending = cloud.callFunction({ name: 'login' });
  await Promise.resolve();
  assert.deepEqual(calls, [], 'login does not send openid before consent');

  privacy.accept();
  assert.equal(await pending, 'login');
  assert.deepEqual(calls, ['login']);
  assert.equal(await cloud.callFunction({ name: 'api' }), 'api');
  assert.deepEqual(calls, ['login', 'api']);

  delete storage[privacy.STORAGE_KEY];
  const pendingWithoutWrite = cloud.callFunction({ name: 'blocked' });
  const setStorage = globalThis.wx.setStorageSync;
  globalThis.wx.setStorageSync = () => { throw new Error('storage full'); };
  assert.throws(() => privacy.accept());
  globalThis.wx.setStorageSync = setStorage;
  await Promise.resolve();
  assert.deepEqual(calls, ['login', 'api'], 'a failed save does not release cloud calls');
  privacy.accept();
  assert.equal(await pendingWithoutWrite, 'blocked');
  assert.deepEqual(calls, ['login', 'api', 'blocked']);
  assert.equal(privacy.guardCloudCalls(null), false);
  assert.equal(privacy.guardCloudCalls({}), false);
});

test('app launch installs the cloud consent guard', () => {
  const appSource = read('app.js');
  assert.match(appSource, /const privacy = require\('\.\/utils\/privacy'\);/);
  assert.match(appSource, /wx\.cloud\.init\(\{ traceUser: true \}\);\s+privacy\.guardCloudCalls\(wx\.cloud\);/);
});

test('the gate blocks confirmation until checked, saves consent and emits accepted', () => {
  const { storage, calls } = setupWx();
  const privacy = loadFresh(privacyPath);
  const config = loadComponent();
  const { instance, events } = makeComponent(config);
  config.lifetimes.attached.call(instance);

  assert.equal(instance.data.show, true);
  assert.equal(instance.data.agreed, false);
  instance.onConfirm();
  assert.equal(storage[privacy.STORAGE_KEY], undefined, 'unchecked confirmation writes nothing');
  assert.equal(calls.toast, 0);

  instance.onToggle();
  assert.equal(instance.data.agreed, true);
  instance.onConfirm();
  assert.equal(storage[privacy.STORAGE_KEY].version, privacy.POLICY_VERSION);
  assert.equal(privacy.hasAccepted(), true);
  assert.equal(instance.data.show, false);
  assert.deepEqual(events.map(event => event.name), ['accepted']);

  const next = makeComponent(config);
  config.lifetimes.attached.call(next.instance);
  assert.equal(next.instance.data.show, false, 'later page instances do not show the dialog again');
});

test('a page shown after consent elsewhere hides a stale open gate', () => {
  setupWx();
  const privacy = loadFresh(privacyPath);
  const config = loadComponent();
  const { instance } = makeComponent(config);
  config.lifetimes.attached.call(instance);
  assert.equal(instance.data.show, true);

  privacy.accept();
  config.pageLifetimes.show.call(instance);
  assert.equal(instance.data.show, false);
  assert.equal(instance.data.agreed, false);
});

test('the gate keeps the user blocked when local consent cannot be written', () => {
  const { calls, toasts } = setupWx({ failWrite: true });
  const config = loadComponent();
  const { instance, events } = makeComponent(config);
  config.lifetimes.attached.call(instance);
  instance.onToggle();
  instance.onConfirm();

  assert.equal(instance.data.show, true);
  assert.equal(events.length, 0);
  assert.equal(calls.toast, 1);
  assert.match(toasts[0].title, /无法保存/);
});

test('declining calls exitMiniProgram and explains the fallback when closing fails', () => {
  const failing = setupWx({ exitFails: true });
  const config = loadComponent();
  const { instance } = makeComponent(config);
  config.lifetimes.attached.call(instance);
  instance.onDecline();

  assert.equal(failing.calls.exit, 1);
  assert.equal(instance.data.exiting, false);
  assert.equal(instance.data.exitFailed, true);
  assert.equal(instance.data.show, true);

  const unavailable = setupWx({ noExit: true });
  const fallback = makeComponent(config);
  config.pageLifetimes.show.call(fallback.instance);
  fallback.instance.onDecline();
  assert.equal(unavailable.calls.exit, 0);
  assert.equal(fallback.instance.data.exitFailed, true);
  assert.equal(fallback.instance.data.exiting, false);
});

test('the dialog keeps a left-aligned checkbox, links to the policy and pairs both actions', () => {
  const wxml = read('components/privacy-gate/index.wxml');
  const style = read('components/privacy-gate/index.wxss');
  assert.match(wxml, /隐私保护提示/);
  assert.match(wxml, /aria-role="checkbox" aria-checked="\{\{agreed\}\}"/);
  assert.match(wxml, /url="\/pages\/privacy\/privacy"/);
  assert.match(wxml, /请先阅读《隐私协议》/);
  assert.match(wxml, /class="privacy-box \{\{agreed \? 'on' : ''\}\}"/);
  assert.match(wxml, /<text wx:if="\{\{agreed\}\}">✓<\/text>/);
  assert.match(wxml, /我已阅读并同意《隐私协议》/);
  assert.equal(wxml.includes('privacy-text-btn'), false, 'the text-only consent control is gone');
  assert.match(wxml, /disabled="\{\{!agreed \|\| exiting\}\}"/);
  assert.match(wxml, /bindtap="onConfirm">同意并继续/);
  assert.match(wxml, /bindtap="onDecline"/);
  assert.match(wxml, /无法自动关闭，请点击右上角/);
  assert.match(style, /\.privacy-consent \{[\s\S]*?justify-content: flex-start;/);
  assert.match(style, /\.privacy-check-hit \{[\s\S]*?min-height: var\(--tap\);/);
  assert.match(style, /\.privacy-box \{[\s\S]*?width: 44rpx;[\s\S]*?height: 44rpx;/);
  assert.match(style, /\.privacy-box\.on \{[\s\S]*?background: var\(--selected\);/);
  assert.match(style, /\.privacy-actions \{[\s\S]*?display: flex;[\s\S]*?gap: var\(--s2\);/);
  assert.match(style, /\.privacy-action \{[\s\S]*?flex: 1;/);
  const actions = wxml.slice(wxml.indexOf('class="privacy-actions"'), wxml.indexOf('class="privacy-exit-note"'));
  assert.ok(actions.indexOf('bindtap="onDecline"') < actions.indexOf('bindtap="onConfirm"'));
  assert.equal((actions.match(/<button\b/g) || []).length, 2, 'both actions share one row');
  assert.match(style, /\.privacy-root \{[\s\S]*?position: fixed;[\s\S]*?z-index: 1000;/);
});

test('every entry page renders the gate and the full policy page does not', () => {
  const app = JSON.parse(read('app.json'));
  assert.equal(app.usingComponents['privacy-gate'], '/components/privacy-gate/index');
  assert.ok(app.pages.includes('pages/privacy/privacy'));

  for (const page of app.pages) {
    const wxml = read(page + '.wxml');
    if (page === 'pages/privacy/privacy') {
      assert.equal(wxml.includes('<privacy-gate'), false, 'the policy page must remain readable before consent');
    } else {
      assert.match(wxml, /<privacy-gate\b/, `${page} must render the gate`);
    }
  }
});

test('the policy page exposes the complete, versioned privacy text', () => {
  let page;
  globalThis.Page = c => { page = c; };
  loadFresh(privacyPagePath);
  delete globalThis.Page;
  const policy = page.data.policy;
  const privacy = loadFresh(privacyPath);

  assert.equal(policy.version, privacy.POLICY_VERSION);
  assert.equal(policy.sections.length, 5);
  const text = JSON.stringify(policy);
  for (const term of ['openid', '昵称和头像', '星级评分', '联系电话', '微信号 annilq', '意见反馈', '位置信息',
    '相册选择或拍照', '通讯录', '未成年人', '明示同意', '单独同意', '15 个工作日', '删除或匿名化',
    '再次以隐私协议方式', '中国境内', '未接入第三方插件或 SDK', '公开披露']) {
    assert.ok(text.includes(term), `policy mentions ${term}`);
  }
  assert.equal(text.includes('—'), false, 'policy copy avoids em dashes');

  const wxml = read('pages/privacy/privacy.wxml');
  assert.match(wxml, /<view class="u-marker-title">隐私协议<\/view>/);
  assert.match(wxml, /更新日期：\{\{policy\.updatedAt\}\}/);
  assert.match(wxml, /wx:for="\{\{policy\.sections\}\}"/);
  assert.match(wxml, /\{\{paragraph\}\}/);
  assert.match(wxml, /\{\{entry\.title\}\}/);
  assert.match(wxml, /\{\{entry\.text\}\}/);
});

test('the optional WeChat supplemental document mirrors the in-app policy and stays under the size limit', () => {
  const text = fs.readFileSync(PRIVACY_TXT_PATH, 'utf8');
  assert.equal(text, renderPrivacyText(), 'run npm run privacy:txt after changing the policy');
  assert.ok(Buffer.byteLength(text, 'utf8') <= 100 * 1024);
  assert.match(text, /^themvpis 隐私协议\n/);
  assert.match(text, /微信号 annilq/);
  assert.match(text, /15 个工作日内/);
  assert.equal(text.includes('**'), false, 'supplemental document is plain text');
});

test('the profile drawer keeps the full policy reachable after consent', () => {
  const wxml = read('components/profile-drawer/index.wxml');
  assert.match(wxml, /bindtap="onPrivacy"[\s\S]*?aria-label="查看隐私协议"[^>]*><text[^>]*>隐私协议<\/text>/);

  let config;
  globalThis.Component = c => { config = c; };
  loadFresh(require.resolve('../miniprogram/components/profile-drawer/index.js'));
  delete globalThis.Component;
  const navigations = [];
  globalThis.wx = { navigateTo(opts) { navigations.push(opts.url); } };
  config.methods.onPrivacy();
  assert.deepEqual(navigations, ['/pages/privacy/privacy']);
});

test('the profile drawer combines editing and ratings, with a stacked list of links below', () => {
  const wxml = read('components/profile-drawer/index.wxml');
  const style = read('components/profile-drawer/index.wxss');
  const panelStart = wxml.indexOf('<view class="panel"');
  assert.ok(panelStart >= 0, 'drawer renders the panel');
  assert.equal((wxml.match(/<view class="u-icon-close /g) || []).length, 1, 'only one close control');
  const close = wxml.slice(panelStart).match(/<view class="panel"[^>]*>\s*(<view class="u-icon-close drawer-close"[^>]*>\s*×\s*<\/view>)\s*<view class="u-card edit-card">/);
  assert.ok(close && close[1].includes('bindtap="onClose"'), 'close control sits at the top of the panel');
  assert.equal(/class="(?:top|title-row|title)"/.test(wxml), false, 'no separate drawer title bar');
  assert.equal(wxml.includes('stats-card'), false, 'no duplicate season overview card');
  assert.equal(wxml.includes('赛季概览'), false, 'no duplicate season overview content');
  assert.equal(wxml.includes('stats-grid'), false, 'no duplicate summary statistics');
  const editCard = wxml.match(/<view class="u-card edit-card">([\s\S]*?)<\/view>\s*<view class="u-card drawer-footer">/);
  assert.ok(editCard, 'profile card and list are siblings');
  for (const part of ['open-type="chooseAvatar"', 'class="name-field"', 'class="star-box"']) {
    assert.ok(editCard[1].includes(part), `edit card includes ${part}`);
  }
  const inputRow = editCard[1].match(/<view class="name-field">([\s\S]*?)<\/view>\s*<view class="star-box">/);
  assert.ok(inputRow && inputRow[1].indexOf('<text class="name-label">昵称</text>') >= 0);
  assert.ok(inputRow[1].indexOf('class="name-input"') < inputRow[1].indexOf('class="u-btn u-btn-primary name-save'));
  const save = inputRow[1].match(/<button\b[^>]*>([^<]+)<\/button>/);
  assert.ok(save && save[1] === '保存' && save[0].includes('bindtap="onSave"'), 'compact save button follows the input');
  assert.ok(inputRow[1].indexOf('bindinput="onNicknameInput"') < inputRow[1].indexOf('bindtap="onSave"'));
  assert.match(editCard[1], /<view class="viewall"[^>]*bindtap="onViewAll"/);
  const footer = wxml.match(/<view class="u-card drawer-footer">([\s\S]*)<\/view>\s*<\/view>\s*<\/view>/);
  assert.ok(footer, 'menu list is a separate card');
  const list = footer[1].replace(/<!--[\s\S]*?-->/g, '');
  assert.equal((list.match(/<view\b/g) || []).length, (list.match(/<\/view>/g) || []).length, 'all menu items are visible');
  for (const label of ['管理后台', '查看球友反馈', '意见反馈', '隐私协议']) {
    assert.ok(list.includes(`>${label}<`), `menu includes ${label}`);
  }
  assert.match(list, /bindtap="onPrivacy"[\s\S]*?>隐私协议</);
  for (const heading of [/\.name-field \{[^}]*display: grid; grid-template-columns: max-content minmax\(0, 1fr\) var\(--tap\);/,
    /\.name-input \{[^}]*width: 100%; min-width: 0;/,
    /\.name-save \{[^}]*width: var\(--tap\); min-width: var\(--tap\);[^}]*max-width: var\(--tap\);/,
    /\.name-save\[disabled\] \{ background: var\(--disabled-bg\); color: var\(--disabled-ink\); \}/,
    /\.star-box \{[^}]*border-top:/,
    /\.drawer-footer \{[^}]*padding: 0 var\(--s3\);/,
    /\.feedback-entry \{[^}]*min-height: var\(--tap\)/]) assert.match(style, heading);
  const closeStyle = style.match(/\.drawer-close \{[^}]*\}/);
  assert.ok(closeStyle, 'close button styles exist');
  assert.match(closeStyle[0], /position: absolute; top: calc\(var\(--s3\) \+ var\(--s1\) \+ env\(safe-area-inset-top\)\); right: calc\(var\(--s3\) \+ var\(--s1\)\);/);
  assert.match(style, /\.edit-card \{ padding: var\(--s3\); \}/, 'close control does not reserve card padding');
  assert.match(wxml, /open-type="chooseAvatar"/, 'avatar editing is preserved');
  assert.match(wxml, /class="name-input"[^>]*type="nickname"[^>]*bindinput="onNicknameInput"/, 'nickname editing is preserved');
  assert.match(wxml, /onViewFeedback"[\s\S]*?aria-label="查看球友反馈">[\s\S]*?onFeedback"[\s\S]*?aria-label="意见反馈">[\s\S]*?onPrivacy"/);
});
