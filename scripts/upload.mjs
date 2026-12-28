#!/usr/bin/env node
// 用 miniprogram-ci 自动上传小程序开发版（对应微信开发者工具的「上传」）。
// 注意：微信没有「设为体验版」的开放接口；上传后如需体验版，请到公众平台
// 管理 -> 版本管理 -> 开发版本 -> 选为体验版。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_DIR = join(ROOT, 'miniprogram');
const ENV_FILE = join(ROOT, '.env.local');
const ENV_EXAMPLE_FILE = join(ROOT, '.env.local.example');

function loadEnvFile(path) {
  if (!existsSync(path)) return {};
  const result = {};
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function parseArgs(argv) {
  const opts = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--version' || arg === '--desc' || arg === '--robot') {
      const value = argv[++i];
      if (!value) throw new Error(`${arg} 缺少参数值`);
      opts[arg.slice(2)] = value;
    } else {
      throw new Error(`未知参数: ${arg}\n用法: node scripts/upload.mjs [--version <v>] [--desc <text>] [--robot <1-30>] [--dry-run]`);
    }
  }
  return opts;
}

function gitShortSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return 'nogit';
  }
}

function defaultVersion() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `1.0.${stamp}`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  // .env.local.example 只提供非机密的默认配置（如 UPLOAD_KEY 文件名）；
  // 真实密钥请放在 .env.local 或环境变量中，优先级：环境变量 > .env.local > .env.local.example
  const env = { ...loadEnvFile(ENV_EXAMPLE_FILE), ...loadEnvFile(ENV_FILE), ...process.env };

  const keyRef = env.UPLOAD_KEY;
  if (!keyRef) {
    throw new Error('未配置 UPLOAD_KEY：请复制 .env.local.example 为 .env.local 并填入代码上传私钥文件名');
  }
  const privateKeyPath = isAbsolute(keyRef) ? keyRef : resolve(ROOT, keyRef);
  if (!existsSync(privateKeyPath)) {
    throw new Error(`找不到代码上传私钥: ${privateKeyPath}`);
  }

  const configPath = join(PROJECT_DIR, 'project.config.json');
  if (!existsSync(configPath)) {
    throw new Error(`找不到小程序项目配置: ${configPath}`);
  }
  const { appid } = JSON.parse(readFileSync(configPath, 'utf8'));
  if (!appid) throw new Error(`${configPath} 缺少 appid`);

  const version = opts.version || env.UPLOAD_VERSION || defaultVersion();
  const desc = opts.desc || `git:${gitShortSha()} ${new Date().toISOString()}`;
  const robot = Number(opts.robot || env.UPLOAD_ROBOT || 1);
  if (!Number.isInteger(robot) || robot < 1 || robot > 30) {
    throw new Error(`robot 必须是 1~30 的整数，当前为: ${robot}`);
  }

  let ci;
  try {
    ({ default: ci } = await import('miniprogram-ci'));
  } catch {
    throw new Error('缺少依赖 miniprogram-ci，请先在项目根目录运行 npm install');
  }

  const project = new ci.Project({
    appid,
    type: 'miniProgram',
    projectPath: PROJECT_DIR,
    privateKeyPath,
    ignores: ['node_modules/**/*', '**/.DS_Store'],
  });

  console.log(`appid: ${appid}`);
  console.log(`projectPath: ${PROJECT_DIR}`);
  console.log(`version: ${version}`);
  console.log(`desc: ${desc}`);
  console.log(`robot: ${robot}`);

  if (opts.dryRun) {
    console.log('dry-run: 校验通过，未执行上传');
    return;
  }

  const result = await ci.upload({
    project,
    version,
    desc,
    robot,
    setting: { useProjectConfig: true },
    onProgressUpdate: (msg) => {
      if (msg?.message) console.log(`[${msg.status}] ${msg.message}`);
    },
  });
  console.log('上传成功，已生成开发版：', JSON.stringify(result));
  console.log('如需体验版，请到微信公众平台 -> 管理 -> 版本管理 -> 开发版本 -> 选为体验版');
}

main().catch((err) => {
  const message = err?.message || String(err);
  console.error('上传失败:', message);
  const ipMatch = message.match(/invalid ip:\s*([0-9.]+)/);
  if (ipMatch) {
    console.error(
      `提示：当前出口 IP ${ipMatch[1]} 不在代码上传 IP 白名单中。` +
      '请到微信公众平台 -> 管理 -> 开发管理 -> 开发设置 -> 小程序代码上传 -> IP 白名单添加该 IP 后重试（无需重置密钥）。'
    );
  }
  process.exit(1);
});
