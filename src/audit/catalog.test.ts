import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, SOURCE_REGISTER, computeScores, expandCatalog } from './catalog.ts';
import { isPrivateOrReservedIp, normalizeInputUrl } from './ssrf.ts';
import type { EvaluatedControl } from './types.ts';

test('catalog contains 20 modules, 400 unique controls, and 57 source references', () => {
  assert.equal(MODULES.length, 20);
  assert.equal(Object.keys(SOURCE_REGISTER).length, 57);

  const catalog = expandCatalog();
  assert.equal(catalog.length, 400);

  const ids = new Set(catalog.map(c => c.id));
  assert.equal(ids.size, 400);
  assert.equal(catalog[0].id, 'SM-01-01');
  assert.equal(catalog[399].id, 'SM-20-20');

  for (const c of catalog) {
    assert.ok(c.sources.length > 0, `${c.id} should reference at least one source`);
    for (const s of c.sources) {
      assert.ok(SOURCE_REGISTER[s], `Missing source ref ${s} in ${c.id}`);
    }
  }
});

test('scoring formula weights P0=8, P1=4, P2=2, P3=1 and excludes E and NA', () => {
  const catalog = expandCatalog();
  const sample: EvaluatedControl[] = catalog.map((c, idx) => {
    if (c.grade === 'E') {
      return { ...c, status: 'F', observedEvidence: 'test', agentFix: null };
    }
    if (idx === 20) {
      // SM-02-01 is R / P0 (weight 8) -> Fail
      return { ...c, status: 'F', observedEvidence: 'fail P0', agentFix: null };
    }
    if (idx === 21) {
      // SM-02-02 is B / P1 (weight 4) -> Pass
      return { ...c, status: 'P', observedEvidence: 'pass P1', agentFix: null };
    }
    if (idx === 22) {
      // SM-02-03 is B / P1 (weight 4) -> Partial
      return { ...c, status: 'PA', observedEvidence: 'partial P1', agentFix: null };
    }
    if (c.moduleId === '15') {
      return { ...c, status: 'NA', observedEvidence: 'not applicable', agentFix: null };
    }
    return { ...c, status: 'NT', observedEvidence: 'not tested', agentFix: null };
  });

  const scores = computeScores(sample);
  // Tested weights: SM-02-01 (F, 8) + SM-02-02 (P, 4) + SM-02-03 (PA, 4) = 16
  assert.equal(scores.weights.tested, 16);
  // Readiness = (4 + 0.5*4) / 16 * 100 = 6/16 * 100 = 37.5
  assert.equal(scores.readinessPct, 37.5);
  assert.equal(scores.p0UnresolvedCount, 1);
  assert.deepEqual(scores.unresolvedP0Ids, ['SM-02-01']);
  assert.equal(
    scores.counts.P + scores.counts.PA + scores.counts.F + scores.counts.NT + scores.counts.NA,
    400
  );
});

test('URL validator normalizes public domains and blocks private/loopback/metadata addresses', () => {
  assert.equal(normalizeInputUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeInputUrl('https://example.com/path#frag'), 'https://example.com/path');

  assert.throws(() => normalizeInputUrl(''));
  assert.throws(() => normalizeInputUrl('ftp://example.com'));
  assert.throws(() => normalizeInputUrl('http://localhost:3000'));
  assert.throws(() => normalizeInputUrl('http://127.0.0.1/admin'));
  assert.throws(() => normalizeInputUrl('http://169.254.169.254/latest/meta-data/'));
  assert.throws(() => normalizeInputUrl('http://10.0.0.5'));
  assert.throws(() => normalizeInputUrl('http://192.168.1.1'));
  assert.throws(() => normalizeInputUrl('http://172.16.5.4'));

  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
});
