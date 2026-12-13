'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Compute exact half_up rounded string of a real number from integer sample array
function sampleStats(arr, dp, sdType) {
  const n = arr.length;
  const S = arr.reduce((a, b) => a + b, 0);
  const Q = arr.reduce((a, b) => a + b * b, 0);
  const mean = S / n;
  const denom = sdType === 'sample' ? (n - 1) : n;
  const variance = (Q - (S * S) / n) / denom;
  const sd = Math.sqrt(Math.max(0, variance));
  // Format using exact BigInt rounding for mean, standard toFixed for sd (checked under 'either')
  const meanBig = Core.roundRationalBig(BigInt(S), BigInt(n), dp, 'half_up');
  const scale = Math.pow(10, dp);
  const meanStr = (Number(meanBig) / scale).toFixed(dp);
  const sdStr = sd.toFixed(dp);
  return { n, S, Q, meanStr, sdStr };
}

test('1. Default 4-row scenario produces exact expected statuses (pass, fail_grim, fail_grimmer, not_applicable)', () => {
  const res = Core.analyze(Core.DEFAULT_INPUT);
  assert.equal(res.ok, true);
  assert.equal(res.summary.passCount, 1);
  assert.equal(res.summary.failGrimCount, 1);
  assert.equal(res.summary.failGrimmerCount, 1);
  assert.equal(res.summary.naCount, 1);

  assert.equal(res.rows[0].rowStatus, 'pass');
  assert.equal(res.rows[0].validSums[0], 77);

  assert.equal(res.rows[1].rowStatus, 'fail_grim');
  assert.equal(res.rows[1].validSums.length, 0);
  assert.ok(res.rows[1].nearestMeanStr === '4.22' || res.rows[1].nearestMeanStr === '4.28');
  assert.ok(res.rows[1].suggestedN === 16 || res.rows[1].suggestedN === 20);

  assert.equal(res.rows[2].rowStatus, 'fail_grimmer');
  assert.equal(res.rows[2].grimStatus, 'pass');
  assert.equal(res.rows[2].grimmerStatus, 'fail');

  assert.equal(res.rows[3].rowStatus, 'not_applicable');
  assert.equal(res.rows[3].grimApplicable, false);
});

test('2. Pure GRIMMER parity theorem: N=12, mean=3.50 (S=42 even), SD=1.13 fails solely because Q=161 is odd', () => {
  const res = Core.analyze(Core.PRESETS[1].input);
  assert.equal(res.ok, true);
  assert.equal(res.rows[0].grimStatus, 'pass');
  assert.equal(res.rows[0].grimmerStatus, 'fail');
  assert.equal(res.rows[0].parityOnlyFail, true);
  assert.equal(res.rows[1].rowStatus, 'pass'); // 1.09 (Q=160)
  assert.equal(res.rows[2].rowStatus, 'pass'); // 1.17 (Q=162)
});

test('3. Exact BigInt tie-breaking separates half_up vs half_even at exact midpoint 3.125 (25/8)', () => {
  const halfUp = Core.analyze({
    sdType: 'sample', rounding: 'half_up', minVal: 1, maxVal: 7,
    rows: [
      { label: 'down', n: 8, items: 1, meanStr: '3.12', sdStr: '' },
      { label: 'up', n: 8, items: 1, meanStr: '3.13', sdStr: '' }
    ]
  });
  assert.equal(halfUp.rows[0].grimStatus, 'fail');
  assert.equal(halfUp.rows[1].grimStatus, 'pass');

  const halfEven = Core.analyze({
    sdType: 'sample', rounding: 'half_even', minVal: 1, maxVal: 7,
    rows: [
      { label: 'even', n: 8, items: 1, meanStr: '3.12', sdStr: '' },
      { label: 'odd', n: 8, items: 1, meanStr: '3.13', sdStr: '' }
    ]
  });
  assert.equal(halfEven.rows[0].grimStatus, 'pass');
  assert.equal(halfEven.rows[1].grimStatus, 'fail');
});

test('4. SD out-of-range detection against exact scale bounds [minVal, maxVal]', () => {
  // For N=10 on [1,5], mean=4.50 (S=45): max possible variance has 8 fives, 1 four, 1 one -> Q=217, SD=sqrt((217-202.5)/9)=1.2693
  const res = Core.analyze({
    sdType: 'sample', rounding: 'either', minVal: 1, maxVal: 5,
    rows: [{ label: 'impossible high SD', n: 10, items: 1, meanStr: '4.50', sdStr: '1.90' }]
  });
  assert.equal(res.rows[0].grimStatus, 'pass');
  assert.equal(res.rows[0].grimmerStatus, 'out_of_range');
});

test('5. Actionable suggestions genuinely resolve GRIM and GRIMMER failures when applied', () => {
  const res = Core.analyze(Core.DEFAULT_INPUT);
  const fixMean = res.suggestions.find(s => s.id === 'fix_mean_1');
  const fixN = res.suggestions.find(s => s.id === 'fix_n_1');
  const fixSd = res.suggestions.find(s => s.id === 'fix_sd_2');
  assert.ok(fixMean && fixN && fixSd);

  const afterMean = Core.analyze({ ...Core.DEFAULT_INPUT, ...fixMean.patch });
  assert.equal(afterMean.rows[1].grimStatus, 'pass');

  const afterN = Core.analyze({ ...Core.DEFAULT_INPUT, ...fixN.patch });
  assert.equal(afterN.rows[1].grimStatus, 'pass');

  const afterSd = Core.analyze({ ...Core.DEFAULT_INPUT, ...fixSd.patch });
  assert.equal(afterSd.rows[2].rowStatus, 'pass');
});

test('6. Invalid inputs are rejected cleanly', () => {
  const bads = [
    null,
    { ...Core.DEFAULT_INPUT, sdType: 'unknown' },
    { ...Core.DEFAULT_INPUT, rounding: 'floor' },
    { ...Core.DEFAULT_INPUT, minVal: 7, maxVal: 5 },
    { ...Core.DEFAULT_INPUT, rows: [] },
    { ...Core.DEFAULT_INPUT, rows: [{ label: 'a', n: 1, items: 1, meanStr: '3.00', sdStr: '' }] },
    { ...Core.DEFAULT_INPUT, rows: [{ label: 'a', n: 10, items: 1, meanStr: 'abc', sdStr: '' }] },
    { ...Core.DEFAULT_INPUT, rows: [{ label: 'a', n: 10, items: 1, meanStr: '3.00', sdStr: '-1.00' }] },
    { ...Core.DEFAULT_INPUT, rows: [{ label: 'a', n: 10, items: 1, meanStr: '3.12345', sdStr: '' }] }
  ];
  for (const b of bads) {
    const r = Core.analyze(b);
    assert.equal(r.ok, false);
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  }
});

test('7. Zero false positives: 300 randomly generated REAL integer datasets MUST ALL pass GRIM and GRIMMER', () => {
  const rnd = mulberry32(20261213239);
  for (let i = 0; i < 300; i++) {
    const minVal = Math.floor(rnd() * 3); // 0, 1, 2
    const maxVal = minVal + 3 + Math.floor(rnd() * 8); // span 3..10
    const n = 3 + Math.floor(rnd() * 45); // 3..47 (< 100 so GRIM with dp=2 always applicable!)
    const sdType = rnd() < 0.5 ? 'sample' : 'population';
    const arr = [];
    for (let k = 0; k < n; k++) {
      arr.push(minVal + Math.floor(rnd() * (maxVal - minVal + 1)));
    }
    const st = sampleStats(arr, 2, sdType);
    const res = Core.analyze({
      sdType,
      rounding: 'either',
      minVal,
      maxVal,
      rows: [{ label: 'real_' + i, n, items: 1, meanStr: st.meanStr, sdStr: st.sdStr }]
    });
    assert.equal(res.ok, true);
    assert.equal(res.rows[0].grimStatus, 'pass', `GRIM false positive on real data case ${i}: n=${n}, mean=${st.meanStr}`);
    assert.equal(res.rows[0].grimmerStatus, 'pass', `GRIMMER false positive on real data case ${i}: n=${n}, mean=${st.meanStr}, sd=${st.sdStr}`);
  }
});
