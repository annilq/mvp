import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const policy = require('../miniprogram/utils/privacy-content.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PRIVACY_TXT_PATH = path.join(root, 'docs', 'privacy', 'themvpis-privacy-policy.txt');

export function renderPrivacyText(content = policy) {
  const lines = ['themvpis 隐私协议', '', `更新日期：${content.updatedAt}`, '', content.intro, ''];
  for (const section of content.sections) {
    lines.push(section.heading, '');
    for (const paragraph of section.paragraphs || []) lines.push(paragraph, '');
    (section.items || []).forEach((item, index) => {
      lines.push(`${index + 1}. ${item.title}`, item.text, '');
    });
  }
  return lines.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(path.dirname(PRIVACY_TXT_PATH), { recursive: true });
  const text = renderPrivacyText();
  fs.writeFileSync(PRIVACY_TXT_PATH, text, 'utf8');
  console.log(`Wrote ${PRIVACY_TXT_PATH} (${Buffer.byteLength(text, 'utf8')} bytes)`);
}
