// Rodar: node --test tests/account.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveExt, accountProblem } from '../assets/js/account.js';

const u = (o) => ({ user_info: { auth: 1, status: 'Active', ...o } });
test('formato do canal ao vivo', () => {
  assert.equal(liveExt(u({ allowed_output_formats: ['m3u8', 'ts'] })), 'm3u8');
  assert.equal(liveExt(u({ allowed_output_formats: ['ts'] })), 'ts');
  assert.equal(liveExt(u({ allowed_output_formats: [] })), 'm3u8');
  assert.equal(liveExt(u({})), 'm3u8');
  assert.equal(liveExt(null), 'm3u8');
});
test('motivo da recusa pela conta', () => {
  const now = 1800000000;
  assert.match(accountProblem(u({ status: 'Expired' }), now), /vencida/);
  assert.match(accountProblem(u({ status: 'Disabled' }), now), /desativada/);
  assert.match(accountProblem(u({ exp_date: String(now - 86400) }), now), /venceu em/);
  assert.match(accountProblem(u({ max_connections: '1', active_cons: '1' }), now), /Limite de telas: 1 de 1/);
  assert.equal(accountProblem(u({ exp_date: String(now + 86400), max_connections: '2', active_cons: '1' }), now), '');
  assert.equal(accountProblem(u({ exp_date: null, max_connections: '0' }), now), '');
  assert.equal(accountProblem(null, now), '');
});
