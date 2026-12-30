import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const tree = JSON.parse(fs.readFileSync(path.join(dir, '../miniprogram/cloudfunctions/api/regions.json'), 'utf8'));

// 测试夹具从权威配置读取规范名称与编码，避免测试里出现虚构省市区。
export function region(province = '广东省', city = '广州市', district = '天河区') {
  const p = tree.find(x => x.name === province);
  if (!p) throw new Error('UNKNOWN_TEST_PROVINCE: ' + province);
  const c = (p.children || []).find(x => x.name === city);
  if (!c) throw new Error('UNKNOWN_TEST_CITY: ' + city);
  const d = (c.children || []).find(x => x.name === district);
  if (!d) throw new Error('UNKNOWN_TEST_DISTRICT: ' + district);
  return {
    province: p.name, city: c.name, district: d.name,
    provinceCode: p.code, cityCode: c.code, districtCode: d.code
  };
}

export const regionTree = tree;
