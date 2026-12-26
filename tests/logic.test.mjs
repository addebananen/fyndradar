import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../app/logic.js';
test('snabbtext tolkas', () => {
  const q = s => Object.values(L.parseQuick(s));
  assert.deepEqual(q('jag vill ha en TV just nu'), ['TV', 'tv', [], null]);
  assert.deepEqual(q('TV 55 tum under 12 000'), ['TV 55 tum', 'tv', ['55'], 12000]);
  assert.deepEqual(q('TV till vardagsrummet'), ['TV till vardagsrummet', 'tv', [], null]);
  assert.deepEqual(q('LG OLED 55 under 12 000 kr'), ['LG OLED 55', 'tv', ['lg oled 55'], 12000]);
  assert.deepEqual(q('elgitarr max 6k'), ['Elgitarr', 'gitarr', ['elgitarr'], 6000]);
  assert.deepEqual(q('kontinentalsäng under 10000'), ['Kontinentalsäng', 'sang', ['kontinentalsäng'], 10000]);
  assert.deepEqual(q('Soundbar till tv under 4000'), ['Soundbar till tv', 'hogtalare', ['soundbar'], 4000]);
  assert.deepEqual(q('Gitarrförstärkare'), ['Gitarrförstärkare', 'gitarr', ['gitarrförstärkare'], null]);
  assert.deepEqual(q('Spelstol'), ['Spelstol', 'mobler', ['spelstol'], null]);
  assert.deepEqual(q('tv 12000 kr'), ['Tv', 'tv', [], 12000]);
  assert.deepEqual(q('Säng 80 cm'), ['Säng 80 cm', 'sang', ['80'], null]);
  assert.deepEqual(q('elgitarrer'), ['Elgitarrer', 'gitarr', ['elgitarr'], null]);
  for (const [s, k] of [['TV på 65 tum', '65'], ['LG OLED C6 i 65 tum', 'lg oled c6 65'], ['Laptop med rtx 5060', 'laptop 5060'], ['TV, minst 65 tum', '65'], ['65 tums tv', '65'], ['högtalare från Sonos till köket', 'sonos'], ['tv bänk 180 cm', 'tv-bänk 180']]) assert.deepEqual(L.parseQuick(s).keywords, [k], s);
  for (const [s, c] of [['tv bänk', 'mobler'], ['tangentbord till datorn', 'dator'], ['basförstärkare', 'gitarr'], ['datorskärm', 'skarm'], ['gitarrförstärkare', 'gitarr'], ['studiomonitor', 'studio'], ['robotdammsugare', 'hem'], ['Fender Stratocaster', 'gitarr'], ['bäddmadrass', 'sang']]) assert.equal(L.parseQuick(s).category, c, s);
  assert.deepEqual(q('Tamron 70-200'), ['Tamron 70-200', null, ['tamron 70-200'], null]);
});
test('poängdelarna summerar till databasens betyg', () => {
  const s = d => L.scoreParts(d).reduce((a, p) => a + p[2], 0);
  assert.equal(s({price: 18490, ref_price: 24990, ref_kind: 'avg30', low_price: 17990, stores: 9}), 69);
  assert.equal(s({price: 5000, ref_price: 10000, ref_kind: 'prev_low', stores: 1}), 63);
});
test('matchning, tider och format', () => {
  const d = {title: 'LG OLED C6 55" (2026)', tags: ['55 tum'], category: 'tv', price: 14490};
  assert.ok(L.fits({keywords: ['lg oled 55'], max_price: 15000}, d)); assert.ok(!L.fits({keywords: ['lg oled 77']}, d));
  assert.ok(L.hasWords('Harley Benton elgitarr', ['gitarr'])); assert.ok(!L.hasWords('Outlet kabel', ['tv']));
  for (const q of ['55"', 'c-6', '(', 'a+b', '[x', '\\\\']) assert.doesNotThrow(() => L.hasWords('LG C6 55"', [q]));
  assert.ok(L.hasWords('LG OLED C6 55" (2026)', ['55"'])); assert.ok(L.hasWords('Sony WH-1000XM5', ['sony xm5']));
  assert.ok(!L.hasWords('LG C6 55" 165 hz', ['65'])); assert.ok(!L.hasWords('Särö 180×200', ['80'])); assert.ok(L.hasWords('Särö 180×200', ['180']));
  assert.equal(L.kr(14490), '14\u00a0490\u00a0kr'); assert.equal(L.esc('<b a="1">'), '&lt;b a=&quot;1&quot;&gt;');
  const now = new Date(2026, 11, 26, 14, 0);
  assert.equal(L.clock(L.nextScan(['07:43', '17:43'], now)), '17:43');
  assert.equal(L.when(new Date(2026, 11, 27, 9), now), 'i morgon 09:00');
});

test('exakt procent och säkerhet', () => {
  assert.equal(L.pct({price: 14490, ref_price: 24990}), '42,0\u00a0%'); assert.equal(L.pct({price: 1487, ref_price: 1942}), '23,4\u00a0%');
  assert.equal(L.trust({ref_kind: 'avg30', ref_price: 2, stores: 9})[0], 'high'); assert.equal(L.trust({ref_kind: 'prev_low', ref_price: 2})[0], 'high'); assert.equal(L.trust({ref_kind: 'store_before', ref_price: 2})[0], 'mid');
  assert.equal(L.why({stock: 'out'}), 'Slut i lager'); assert.equal(L.why({stock: 'in', price: 5, ref_price: 5}), 'Rean är slut'); assert.equal(L.inFilter('g:hemmet', 'lampor'), true); assert.equal(L.inFilter('g:hemmet', 'tv'), false); assert.ok(L.CATS.every(c => L.GROUPS.some(g => g[2].includes(c[0]))));
  assert.equal(L.trust({warn: 'x', ref_kind: 'avg30', ref_price: 2, stores: 9})[0], 'low');
});

test('hur priset står sig över tid', () => {
  const now = new Date('2026-12-26T12:00'), s = d => L.standing({price: 100, ...d}, now);
  assert.equal(s({ref_kind: 'prev_low', ref_price: 150}).short, 'Okänt mot i fjol');
  assert.equal(s({ref_kind: 'prev_low', ref_price: 150}).rows[2][1], null);
  assert.equal(s({ref_kind: 'avg30', ref_price: 150, low_price: 100, low_note: 'enligt PriceRunner'}).short, 'Lägsta någonsin');
  assert.equal(s({ref_kind: 'avg30', ref_price: 150, low_price: 97, low_note: 'enligt PriceRunner'}).short, 'Nära lägsta någonsin');
  assert.equal(s({ref_kind: 'avg30', ref_price: 150, low_price: 80, low_note: 'enligt PriceRunner'}).short, 'Okänt mot i fjol');
  assert.equal(s({ref_kind: 'prev_low', ref_price: 150, history: [['2026-01-10', 130], ['2026-12-26', 100]]}).short, 'Billigare än i fjol');
  assert.equal(s({ref_kind: 'prev_low', ref_price: 150, history: [['2026-01-10', 90], ['2026-12-26', 100]]}).short, 'Inte billigare än i fjol');
  assert.equal(s({ref_kind: 'prev_low', ref_price: 150, low_price: 100, low_note: 'enligt appens egna mätningar'}).short, 'Okänt mot i fjol'); // två veckors egna mätningar är inte någonsin
  assert.equal(s({ref_kind: 'store_before', ref_price: 150}).short, 'Går inte att bedöma');
});
