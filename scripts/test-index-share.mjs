import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const read = rel => fs.readFileSync(require.resolve('../miniprogram/' + rel), 'utf8');
let pageConfig;
globalThis.Page = config => { pageConfig = config; };
try {
  require('../miniprogram/pages/index/index.js');
} finally {
  delete globalThis.Page;
}

test('home leaves its content untouched and uses the top-right menu for sharing', () => {
  const wxml = read('pages/index/index.wxml');
  assert.equal(wxml.includes('open-type="share"'), false, 'no custom in-page share button');
  assert.equal(wxml.includes('icon-share.png'), false, 'no custom share icon');
  assert.equal(wxml.includes('share-entry'), false, 'no custom share entry styles');
});

test('home shares the app home page without exposing the sharer or a session', () => {
  for (const options of [{}, { from: 'button', target: {} }, { from: 'menu' }]) {
    assert.deepEqual(pageConfig.onShareAppMessage(options), {
      title: 'themvpis · 微信群篮球约球',
      path: '/pages/index/index'
    });
  }
  const app = JSON.parse(read('app.json'));
  assert.ok(app.pages.includes('pages/index/index'));
  assert.equal(app.tabBar.list.find(tab => tab.pagePath === 'pages/index/index').text, '我的战绩');
});
