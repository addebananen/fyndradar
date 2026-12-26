import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../app/logic.js';
test('snabbtext tolkas', () => {
  const q = s => { const {title, ...r} = L.parseQuick(s); return r; };
  assert.deepEqual(q('jag vill ha en TV just nu'), {category: 'tv', keywords: [], max_price: null});
  assert.deepEqual(q('LG OLED 55 under 12 000 kr'), {category: 'tv', keywords: ['lg oled 55'], max_price: 12000});
  assert.deepEqual(q('elgitarr max 6k'), {category: 'gitarr', keywords: [], max_price: 6000});
  assert.deepEqual(q('kontinentalsäng under 10000'), {category: 'sang', keywords: [], max_price: 10000});
  assert.equal(L.parseQuick('nintendo switch 2').title, 'Nintendo switch 2');
  assert.equal(L.parseQuick('Sony WH-1000XM6').category, null);
});
test('poängdelarna summerar till databasens betyg', () => {
  const s = d => L.scoreParts(d).reduce((a, p) => a + p[2], 0);
  assert.equal(s({price: 18490, ref_price: 24990, ref_kind: 'avg30', low_price: 17990, stores: 9}), 69);
  assert.equal(s({price: 5000, ref_price: 10000, ref_kind: 'prev_low', stores: 1}), 56);
});
test('matchning, tider och format', () => {
  const d = {title: 'LG OLED C6 55" (2026)', tags: ['55 tum'], category: 'tv', price: 14490};
  assert.ok(L.fits({keywords: ['lg oled 55'], max_price: 15000}, d)); assert.ok(!L.fits({keywords: ['lg oled 77']}, d));
  assert.ok(L.hasWords('Harley Benton elgitarr', ['gitarr'])); assert.ok(!L.hasWords('Outlet kabel', ['tv']));
  assert.equal(L.kr(14490), '14\u00a0490\u00a0kr'); assert.equal(L.esc('<b a="1">'), '&lt;b a=&quot;1&quot;&gt;');
  const now = new Date(2026, 11, 26, 14, 0);
  assert.equal(L.clock(L.nextScan(['07:43', '17:43'], now)), '17:43');
  assert.equal(L.when(new Date(2026, 11, 27, 9), now), 'i morgon 09:00');
});

test('exakt procent och säkerhet', () => {
  assert.equal(L.pct({price: 14490, ref_price: 24990}), '42,0\u00a0%'); assert.equal(L.pct({price: 1487, ref_price: 1942}), '23,4\u00a0%');
  assert.equal(L.trust({ref_kind: 'avg30', ref_price: 2, stores: 9})[0], 'high'); assert.equal(L.trust({ref_kind: 'store_before', ref_price: 2})[0], 'low');
  assert.equal(L.trust({warn: 'x', ref_kind: 'avg30', ref_price: 2, stores: 9})[0], 'low');
});
