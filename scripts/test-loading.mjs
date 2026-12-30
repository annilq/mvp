import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const read = rel => fs.readFileSync(require.resolve('../miniprogram/' + rel), 'utf8');

test('goat-loading defaults to inline transparent loading and supports bounded overlay', () => {
  let config;
  globalThis.Component = c => { config = c; };
  delete require.cache[require.resolve('../miniprogram/components/goat-loading/index.js')];
  require('../miniprogram/components/goat-loading/index.js');
  delete globalThis.Component;
  assert.equal(config.properties.mode.value, 'inline');

  const wxml = read('components/goat-loading/index.wxml');
  assert.match(wxml, /class="loading-overlay \{\{mode\}\}"/);
  const wxss = read('components/goat-loading/index.wxss');
  assert.match(wxss, /\.loading-overlay \{[\s\S]*?position: relative;/);
  assert.match(wxss, /\.loading-overlay \{[\s\S]*?background: transparent;/);
  assert.match(wxss, /\.loading-overlay\.overlay \{[\s\S]*?position: absolute;/);
  assert.equal(wxss.includes('position: fixed'), false, 'no full-screen fixed overlay');
  assert.equal(wxss.includes('inset: 0;\n  z-index: 200'), false);
  assert.equal(wxml.includes('scene-card'), false, 'no white card behind the ball');
  assert.equal(wxml.includes('正在加载…'), false, 'no visible loading text');
  assert.equal(wxss.includes('.scene-card'), false);
  assert.equal(wxss.includes('.loading-text'), false);
  assert.match(wxml, /aria-label="正在加载"/);
});

test('venue list pages place loading inside a bounded list area below tabs and filters', () => {
  const explore = read('pages/venue-explore/venue-explore.wxml');
  const exploreStyle = read('pages/venue-explore/venue-explore.wxss');
  assert.match(exploreStyle, /\.list-area \{ position: relative;/);
  assert.ok(explore.indexOf('class="region-bar"') < explore.indexOf('class="list-area"'),
    'region filter bar stays above the loading area');
  assert.match(explore, /<view class="list-area">[\s\S]*<goat-loading wx:if="\{\{loading && !error\}\}" mode="overlay"\/>/);
  assert.match(explore, /<view class="sub-tabs">[\s\S]*<view class="list-area">/);

  const list = read('pages/venue-list/venue-list.wxml');
  const listStyle = read('pages/venue-list/venue-list.wxss');
  assert.match(listStyle, /\.list-area \{ position: relative;/);
  assert.ok(list.indexOf('class="filter u-card"') < list.indexOf('class="list-area"'),
    'date filter stays above the loading area');
  assert.match(list, /<view class="list-area">[\s\S]*<goat-loading wx:if="\{\{loading && !error\}\}" mode="overlay"\/>/);
});
