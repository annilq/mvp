import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const calls = [];
let apiError = 'UNKNOWN_ACTION';
global.wx = {
  cloud: {
    callFunction({ name, data }) {
      calls.push({ name, data });
      if (name === 'api' && data.action === 'login') {
        return Promise.resolve({ result: { ok: false, error: apiError } });
      }
      if (name === 'login') {
        return Promise.resolve({ result: { openid: 'open-id', player: { _id: 'player-id' } } });
      }
      return Promise.reject(new Error('unexpected cloud function call'));
    }
  }
};
const api = require('../miniprogram/utils/api.js');

test('login falls back to the legacy function when deployed api lacks login action', async () => {
  const result = await api.login();
  assert.equal(result.openid, 'open-id');
  assert.equal(result.player._id, 'player-id');
  assert.deepEqual(calls.map(call => call.name), ['api', 'login']);

  apiError = 'NETWORK_TIMEOUT';
  calls.length = 0;
  await assert.rejects(api.login(), error => error.code === 'REQUEST_FAILED');
  assert.deepEqual(calls.map(call => call.name), ['api']);
});
