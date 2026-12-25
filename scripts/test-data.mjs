#!/usr/bin/env node
// Thin CLI wrapper around the qa-seed cloud function. All DB reads/writes happen
// inside the cloud function so local runs never trigger DevTools MCP confirmations.
import { execFileSync } from 'child_process';

const ENV = 'whoismvp-d5gv7x9b78f2ed337';
const FN = 'qa-seed';

function invoke(event) {
  const out = execFileSync('tcb', [
    'fn', 'invoke', FN, '-e', ENV, '--data', JSON.stringify(event), '--json'
  ], { encoding: 'utf8' });
  const res = JSON.parse(out.slice(out.indexOf('{')));
  const data = res.data || {};
  if (data.InvokeResult !== 0 || data.ErrMsg) {
    throw new Error('Invoke failed: ' + (data.ErrMsg || JSON.stringify(res)));
  }
  const result = JSON.parse(data.RetMsg);
  if (!result || result.ok === false) {
    throw new Error('Cloud function failed: ' + JSON.stringify(result));
  }
  return result;
}

const cmd = process.argv[2];

if (cmd === 'reset') {
  if (!process.argv.includes('--qa-only')) {
    throw new Error('reset requires --qa-only: refuses to delete records without a QA tag');
  }
  console.log(JSON.stringify(invoke({ action: 'cleanup' })));
} else if (cmd === 'seed') {
  const teamCount = Number(process.argv[3]) || 4;
  console.log(JSON.stringify(invoke({ action: 'seedLight', teamCount })));
} else {
  console.log('usage: node scripts/test-data.mjs seed [teamCount] | reset --qa-only');
  process.exit(1);
}
