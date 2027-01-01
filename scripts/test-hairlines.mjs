import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceRoot = fileURLToPath(new URL('../miniprogram/', import.meta.url));
const read = rel => fs.readFileSync(path.join(sourceRoot, rel), 'utf8');

test('shared outlines resolve to 1px while the brand accents stay intact', () => {
  const app = read('app.wxss');
  assert.match(app, /--hairline:\s*1px;/);
  assert.match(app, /button::after \{ border: var\(--hairline\); \}/);
  assert.match(app, /\.u-btn::after \{ border: none; \}/, 'filled buttons stay borderless');
  assert.match(app, /\.u-marker-title \{[^}]*border-bottom: 8rpx solid var\(--marker\);/);
  const session = read('pages/session/session.wxss');
  assert.match(session, /\.match\.live \{ border-left: 8rpx solid var\(--marker\); \}/);
  assert.match(session, /\.snake-path \.cur \{[^}]*border-bottom: 4rpx solid var\(--marker\);/);
});

test('dividers, court markings, loading seams and the floor line share one fine outline', () => {
  const drawn = read('components/court-lines/index.wxss');
  const scoped = read('components/profile-drawer/index.wxss');
  const home = read('pages/admin/home/home.wxss');
  const venue = read('pages/venue-detail/venue-detail.wxss');
  const loading = read('components/goat-loading/index.wxss');
  assert.match(read('app.wxss'), /--divider: 1px solid rgba\(27, 39, 51, \.1\);/);
  assert.match(scoped, /\.star-box \{[^}]*border-top: var\(--divider\);/);
  assert.match(scoped, /\.feedback-entry \{[^}]*border-bottom: var\(--divider\);/);
  assert.match(home, /border-top: var\(--hairline\) solid var\(--line\);/);
  assert.match(venue, /border-top: var\(--hairline\) solid var\(--line\);/);
  assert.equal(drawn.match(/border: var\(--hairline\) solid var\(--court\);/g)?.length, 4);
  assert.ok(drawn.includes('height: var(--hairline);'));
  assert.match(loading, /border: var\(--hairline\) solid rgba\(255, 255, 255, \.85\);/);
  assert.equal(loading.match(/height: var\(--hairline\);/g)?.length, 2);
  assert.match(loading, /width: var\(--hairline\);/);
});
