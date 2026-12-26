import test from 'node:test';
import assert from 'node:assert/strict';
import {readPage, readCompare} from '../supabase/functions/fynd-api/page.js';
const ld = o => `<html><script type="application/ld+json">${JSON.stringify(o)}</script></html>`, U = 'https://x.se/p/1';
const offer = (price, o) => ({'@type': 'Offer', price, priceCurrency: 'SEK', availability: 'https://schema.org/InStock', ...o});
const get = (h, u = U) => { const r = readPage(h, u); return [r.price, r.stock]; };

test('läser pris, lager, förepris, bild och betyg', () => {
  const r = readPage(ld({'@graph': [{'@type': 'Product', name: 'LG 65&quot;', image: ['/b.jpg'], offers: [offer(18490, {priceSpecification: {priceType: 'StrikethroughPrice', price: 29999}})], aggregateRating: {ratingValue: 4.78, reviewCount: 825}}]}) + '<p>Lägsta pris senaste 30 dagarna: 20&nbsp;990 kr</p>', U);
  assert.deepEqual([r.name, r.price, r.before, r.low30, r.stock, r.image, r.rating, r.rating_n], ['LG 65"', 18490, 29999, 20990, 'in', 'https://x.se/b.jpg', 4.8, 825]);
});
test('slut, beställningsvara och utgången vara räknas inte som i lager', () => {
  for (const a of ['OutOfStock', 'BackOrder', 'PreOrder', 'Discontinued', 'SoldOut']) assert.deepEqual(get(ld({'@type': 'Product', offers: offer(100, {availability: 'http://schema.org/' + a})})), [100, 'out']);
  assert.deepEqual(get(ld({'@type': 'Product', offers: offer('1 299,00', {availability: undefined})})), [1299, null]);
});
test('tvetydiga sidor ger inget pris', () => {
  assert.equal(get(ld({'@type': 'Product', offers: [offer(100), offer(200)]}))[0], null);
  assert.equal(get(ld({'@type': 'Product', offers: {'@type': 'AggregateOffer', lowPrice: 100, highPrice: 300, priceCurrency: 'SEK'}}))[0], null);
  assert.equal(get(ld({'@type': 'Product', offers: offer(100)}) + '<meta property="product:price:amount" content="150">')[0], null);
  assert.equal(get(ld({'@type': 'Product', offers: offer(100, {priceCurrency: 'EUR'})}))[0], null);
  assert.equal(get(ld({'@type': 'ProductGroup', hasVariant: [{'@type': 'Product', offers: offer(100)}, {'@type': 'Product', offers: offer(200)}]}))[0], null);
});
test('rätt variant väljs när adressen pekar ut den, och andra varor på sidan stör inte', () => {
  const v = (n, p) => ({'@type': 'Product', name: n, url: 'https://x.se/p/1?v=' + n, offers: offer(p)});
  assert.deepEqual(get(ld({'@type': 'ProductGroup', hasVariant: [v('a', 100), v('b', 200)]}), 'https://x.se/p/1?v=b'), [200, 'in']);
  assert.deepEqual(get(ld([{'@type': 'Product', url: 'https://x.se/p/2', offers: offer(50)}, {'@type': 'Product', url: U, offers: offer(100)}])), [100, 'in']);
});
test('mikrodata som hos Thomann', () => {
  const h = a => `<div itemprop="offers" itemscope><meta itemprop="price" content="1599"><meta itemprop="priceCurrency" content="SEK"><link itemprop="availability" href="https://schema.org/${a}"></div>`;
  assert.deepEqual(get(h('InStock')), [1599, 'in']); assert.deepEqual(get(h('OutOfStock')), [1599, 'out']);
  assert.deepEqual(get('<h1>Kampanj</h1>'), [null, null]);
});
test('PriceRunner: jämförpris, säljare och listor', () => {
  const pay = o => `<script id="initial_payload" type="application/json">${JSON.stringify(o)}</script>`;
  const r = readCompare(ld({'@graph': [{'@type': 'Product', name: 'LG C6', offers: {'@type': 'AggregateOffer', lowPrice: '18490.00', highPrice: '29999.00', priceCurrency: 'SEK', offerCount: 10, offers: [{price: '18490.00', availability: 'https://schema.org/InStock', seller: {name: 'POWER'}}]}}]}) + pay({a: {priceLevel: 'CHEAPEST_EVER', priceChange: {absolute: '-6500.00', percent: '-26.01'}}}), 'https://www.pricerunner.se/pl/2-1/TV/LG-priser');
  assert.deepEqual([r.price, r.before, r.level, r.offers, r.sellers], [18490, 24990, 'CHEAPEST_EVER', 10, [{shop: 'POWER', price: 18490, stock: 'in'}]]);
  const l = readCompare(pay({products: [{name: 'A', url: '/pl/1-1/x', lowestPrice: {amount: '750.00'}, priceDrop: {oldPrice: {amount: '1000.00'}}, previewMerchants: {count: 3, merchants: [{name: 'POWER'}]}}]}), 'https://www.pricerunner.se/deals');
  assert.deepEqual(l.items, [{name: 'A', url: 'https://www.pricerunner.se/pl/1-1/x', price: 750, was: 1000, pct: 25, shops: 3, seen_at: ['POWER']}]);
});
test('överstruket pris intill varans pris läses, men inte andra varors, och lägsta pris som är dagens pris räknas inte', () => {
  const p = ld({'@type': 'Product', offers: offer(1399)});
  const r = readPage(p + '<h1>Lampa</h1><span class="price">1 399 kr</span> <span class="x_oldPrice"><span>2 499 kr</span></span><p>Vårt lägsta pris 1-30 dagar innan prissänkning 1 995 kr</p>', U);
  assert.deepEqual([r.before, r.low30], [2499, 1995]);
  assert.equal(readPage(p + '<h1>Lampa</h1><b>1&nbsp;399 kr</b>' + ' '.repeat(3000) + '<s>9 999 kr</s>', U).before, null);
  assert.equal(readPage(p + '<h1>Lampa</h1><b>1 399:-</b><p>Lägsta priset senaste 30 dagarna 1 399 kr</p>', U).low30, null);
});
test('texten på sidan går före koden när varan är beställningsvara eller slut', () => {
  const p = t => get(ld({'@type': 'Product', offers: offer(19990)}) + `<h1>Paket</h1><div>${t} 19.990:- KÖP</div>`)[1];
  assert.equal(p('Svart: Beställningsvara Valnöt: Beställningsvara Skickas normalt inom ca 3 veckor'), 'out');
  assert.equal(p('Vit: 2 par i lager Svart: Beställningsvara'), 'in'); assert.equal(p('Tillfälligt slut'), 'out'); assert.equal(p('Inte i lager online'), 'out');
  assert.equal(p('I lager'), 'in'); assert.equal(p('Leverans 1-3 dagar'), 'in'); assert.equal(p('I lager om 3-4 veckor'), 'out');
});
test('"Tid. lägsta pris" räknas som lägsta pris 30 dagar', () => {
  const r = readPage(ld({'@type': 'Product', name: 'Lampa', offers: offer(400)}) + '<h1>Lampa</h1><b>400 SEK</b> <s>799 SEK</s> <p>Tid. lägsta pris: 591 SEK</p>', 'https://x.se/a');
  assert.equal(r.low30, 591);
});
test('Ellos bild följer vald färg och hämtas i lagom storlek', () => {
  const r = readPage(ld({'@type': 'Product', name: 'Soffa', image: 'https://assets.ellosgroup.com/i/ellos/ell_1974125-01_Fs', offers: offer(400)}), 'https://www.homeroom.se/ellos-home/soffa/1974125-02');
  assert.equal(r.image, 'https://assets.ellosgroup.com/i/ellos/ell_1974125-02_Fs?w=600');
});
test('vad det överstrukna priset betyder', () => {
  const p = (t, u) => readPage(ld({'@type': 'Product', name: 'X', image: 'https://i.se/x-7', offers: {...offer(899), priceSpecification: [{price: 899}, {price: 2410, priceType: 'https://schema.org/StrikethroughPrice'}]}}) + '<h1>X</h1>' + t, u || 'https://x.se/a');
  const a = p('<b>899 kr</b><span>2 410 kr</span><span>Rek. pris*</span>'); assert.deepEqual([a.before, a.basis, a.low30], [2410, 'rrp', null]);
  const b = p('<span>Rek. pris</span> <span>2 410,00 kr</span> <b>899 kr</b>'); assert.equal(b.basis, 'rrp');
  const c = p('<b>899</b><s>2 410</s><script>{"d":"Överstruket pris avser det lägsta priset hos Kjell & Company på den här produkten under de senaste 30 dagarna före kampanjstart."}</script>'); assert.deepEqual([c.low30, c.basis], [2410, undefined]);
  const d = p('<b>899</b><script>{"salesPriceInclVat":899,"comparePriceInclVat":1299},"imageUrl":"https://a/x-7"</script>', 'https://royaldesign.se/x?p=1'); assert.equal(d.low30, 1299);
  assert.equal(p('<b>899</b><s>2 410</s>').basis, undefined);
});
