import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const read = rel => fs.readFileSync(require.resolve('../miniprogram/' + rel), 'utf8');

test('goat-loading pins the ball to the centre line by default and keeps inline and overlay modes', () => {
  let config;
  globalThis.Component = c => { config = c; };
  delete require.cache[require.resolve('../miniprogram/components/goat-loading/index.js')];
  require('../miniprogram/components/goat-loading/index.js');
  delete globalThis.Component;
  assert.equal(config.properties.mode.value, 'center');

  const wxml = read('components/goat-loading/index.wxml');
  assert.match(wxml, /class="loading-overlay \{\{mode\}\}"/);
  const wxss = read('components/goat-loading/index.wxss');
  assert.match(wxss, /\.loading-overlay\.center \{[\s\S]*?position: fixed;/);
  assert.match(wxss, /\.loading-overlay\.center \{[\s\S]*?top: calc\(50% - 168rpx\);/,
    'the floor line lands on the 50% half-court line');
  assert.match(wxss, /\.loading-overlay\.inline \{[\s\S]*?position: relative;/);
  assert.match(wxss, /\.loading-overlay\.overlay \{[\s\S]*?position: absolute;/);
  assert.equal(wxml.includes('scene-card'), false, 'no white card behind the ball');
  assert.equal(wxml.includes('正在加载…'), false, 'no visible loading text');
  assert.equal(wxss.includes('.scene-card'), false);
  assert.equal(wxss.includes('.loading-text'), false);
  assert.match(wxml, /aria-label="正在加载"/);
});

test('venue explore keeps filter bars above its scoped loader', () => {
  const explore = read('pages/venue-explore/venue-explore.wxml');
  const exploreStyle = read('pages/venue-explore/venue-explore.wxss');
  const exploreMarkup = explore.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(exploreStyle, /\.list-area \{ position: relative;/);
  assert.ok(explore.indexOf('class="explore-tabs"') < explore.indexOf('class="list-area"'),
    'the view tabs stay above the list area');
  assert.ok(explore.indexOf('class="search-box"') < explore.indexOf('class="list-area"'),
    'the search input stays above the list area');
  assert.match(exploreMarkup, /<view class="list-area">[\s\S]*<goat-loading wx:if="\{\{loading && !error\}\}"\/>/);
  assert.match(exploreStyle, /\.fab \{ position: fixed; right: var\(--s4\);/,
    'submit is a floating action button outside the list area');
  assert.equal(exploreMarkup.includes('submit-bar'), false, 'old inline submit bar is removed');
  assert.equal(explore.includes('province'), false, 'no province picker remains');

});
