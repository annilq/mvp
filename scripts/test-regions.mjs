import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { region as canonicalRegion, regionTree } from './region-fixture.mjs';

const require = createRequire(import.meta.url);
const regions = require('../miniprogram/cloudfunctions/api/regions.js');
const api = require('../miniprogram/utils/api.js');
const regionUtil = require('../miniprogram/utils/regions.js');

test('region config is a canonical hierarchy with unique codes and names', () => {
  const tree = regions.getTree();
  assert.equal(tree.length, 31);
  const codes = new Set();
  const names = new Set();
  let count = 0;
  tree.forEach(p => {
    assert.match(p.code, /^\d{2}$/);
    assert.equal(codes.has(p.code), false);
    assert.equal(names.has(p.name), false);
    codes.add(p.code); names.add(p.name); count++;
    (p.children || []).forEach(c => {
      assert.equal(c.code.slice(0, 2), p.code);
      assert.equal(codes.has(c.code), false);
      codes.add(c.code); count++;
      (c.children || []).forEach(d => {
        assert.equal(d.code.slice(0, 4), c.code);
        assert.equal(codes.has(d.code), false);
        codes.add(d.code); count++;
      });
    });
  });
  assert.equal(count, 3429);
  assert.equal(regions.getChildren('44').some(c => c.code === '4403'), true);
  assert.equal(regions.getChildren('4403').some(d => d.code === '440305'), true);
  assert.deepEqual(regions.getChildren('UNKNOWN'), []);
});

test('normalizeRegion accepts canonical names or codes and rejects anything else', () => {
  const gz = canonicalRegion('广东省', '广州市', '天河区');
  assert.deepEqual(regions.normalizeRegion(gz), gz);
  assert.deepEqual(regions.normalizeRegion({
    provinceCode: gz.provinceCode, cityCode: gz.cityCode, districtCode: gz.districtCode
  }), gz);
  assert.deepEqual(regions.normalizeRegion({
    province: gz.province, city: gz.city, district: gz.district,
    provinceCode: gz.provinceCode, cityCode: gz.cityCode, districtCode: gz.districtCode
  }), gz);
  assert.throws(() => regions.normalizeRegion({ province: '广东', city: '广州市', district: '天河区' }), /^Error: BAD_REGION$/);
  assert.throws(() => regions.normalizeRegion({ province: '广东省', city: '深圳市', district: '天河区' }), /^Error: BAD_REGION$/);
  assert.throws(() => regions.normalizeRegion({ provinceCode: '44', cityCode: '4403', districtCode: '440106' }), /^Error: BAD_REGION$/);
  assert.throws(() => regions.normalizeRegion({ province: '测试省', city: '测试市', district: '测试区' }), /^Error: BAD_REGION$/);
});

test('normalizeFilter and matchesFilter enforce exact canonical levels', () => {
  const gz = canonicalRegion('广东省', '广州市', '天河区');
  const normalized = regions.normalizeFilter({ provinceCode: gz.provinceCode });
  assert.equal(normalized.province, '广东省');
  assert.equal(normalized.provinceCode, '44');
  assert.equal('city' in normalized, false);
  const [codeWhere, nameWhere] = regions.filterQueries(normalized, { status: 'active' });
  assert.deepEqual(codeWhere, { status: 'active', 'region.provinceCode': '44' });
  assert.deepEqual(nameWhere, { status: 'active', 'region.province': '广东省' });
  assert.equal(regions.matchesFilter({ region: { provinceCode: '44' } }, normalized), true);
  assert.equal(regions.matchesFilter({ region: { province: '广东省' } }, normalized), true);
  assert.equal(regions.matchesFilter({ region: { province: '广东省', provinceCode: '33' } }, normalized), false);
  assert.throws(() => regions.normalizeFilter({ district: '天河区' }), /^Error: BAD_REGION$/);
  assert.throws(() => regions.normalizeFilter({ provinceCode: '44', cityCode: '4403', districtCode: '440106' }), /^Error: BAD_REGION$/);
});

test('sameRegion and regionQueries use canonical codes when available', () => {
  const gz = canonicalRegion('广东省', '广州市', '天河区');
  const legacy = { province: '广东省', city: '广州市', district: '天河区' };
  assert.equal(regions.sameRegion(gz, legacy), true);
  assert.equal(regions.sameRegion(gz, canonicalRegion('广东省', '广州市', '越秀区')), false);
  assert.equal(regions.regionQueries(gz).some(q => 'region.districtCode' in q), true);
});

test('client region util resolves options, codes and exact address matches', () => {
  const gz = canonicalRegion('广东省', '广州市', '天河区');
  assert.deepEqual(regionUtil.namesByCodes(regionTree, gz), gz);
  assert.deepEqual(regionUtil.codesByNames(regionTree, {
    province: '广东省', city: '广州市', district: '天河区'
  }), gz);
  assert.equal(regionUtil.codesByNames(regionTree, {
    province: '广东', city: '广州市', district: '天河区'
  }), null);
  const opts = regionUtil.optionsAt(regionTree, '44', '4401');
  assert.ok(opts.cities.length > 0);
  assert.ok(opts.districts.some(d => d.code === '440106'));
  assert.deepEqual(regionUtil.selectFromAddress(regionTree, '广东省广州市天河区天河路 1 号'), gz);
  assert.equal(regionUtil.selectFromAddress(regionTree, '某处未知地址'), null);
});

test('client maps BAD_REGION to a canonical selection message', () => {
  assert.equal(api.friendlyError('BAD_REGION'), '请从标准配置中选择有效的省市区');
});
