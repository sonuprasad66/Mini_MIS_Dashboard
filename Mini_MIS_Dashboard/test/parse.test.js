const test = require('node:test');
const assert = require('node:assert');
const p = require('../src/parse');

test('dates', () => {
  assert.equal(p.parseDate('21.05.2026'), '2026-05-21');
  assert.equal(p.parseDate('4-Jul-26'), '2026-07-04');
  assert.equal(p.parseDate('04/07/2026'), '2026-07-04');
  assert.equal(p.parseDate('2026-07-04'), '2026-07-04');
  assert.throws(() => p.parseDate('garbage'));
});
test('amounts', () => {
  assert.equal(p.parseAmountToPaise('16,11,944.26'), 161194426);
  assert.equal(p.parseAmountToPaise(''), 0);
  assert.equal(p.parseAmountToPaise(' 590 '), 59000);
  assert.equal(p.parseAmountToPaise('1611944.2'), 161194420);
});
test('names', () => {
  assert.ok(p.nameSimilarity('Sri Balaji Cements Pvt Ltd', 'Balaji Cements (Sri)') >= 0.99);
  assert.ok(p.nameSimilarity('Kanchi Educational Society', 'Kanchi Edu Society') >= 0.6);
  assert.ok(p.nameSimilarity('Nilgiri Realty Private', 'Sahyadri Infra') < 0.3);
});
test('refs', () => {
  assert.deepEqual(p.extractRefs('against Inv 2113, TDS'), ['INV-2113']);
  assert.deepEqual(p.extractRefs('bill no SBC/897/26-27'), ['SBC/897/26-27']);
  assert.deepEqual(p.extractRefs('INV 2103 INV 2140').sort(), ['INV-2103', 'INV-2140']);
});
