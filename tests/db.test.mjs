import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const sql = (await Promise.all(['001_core', '003_facts', '004_accuracy', '007_matching', '008_sizes', '009_live', '011_robot', '014_history'].map(f => readFile(new URL(`../supabase/${f}.sql`, import.meta.url), 'utf8')))).join('\n');
const fresh = async () => { const db = new PGlite(); await db.exec(sql); await db.exec(`insert into fynd.shops values ('x.se','Butiken');insert into fynd.shops(host,name,compare) values('jfr.se','Jämförelsen',true)`); return db; };
const raw = async (db, p) => (await db.query('select fynd.ingest($1::jsonb) r', [JSON.stringify(p)])).rows[0].r;
// Butikens sida visar samma pris som testet anger, och varan finns i lager.
const ingest = async (db, p) => { for (const d of p.deals || []) await db.query(`insert into fynd.probes (url, status, name, price, before, low30, stock, image) values ($1, 200, $2, $3, 30000, 24000, 'in', 'https://x.se/b.jpg')`, [d.url, d.title, d.price]).then(() => compare(db, d)); return raw(db, p); };
const compare = (db, d, o) => db.query('select fynd.put_probe($1::jsonb)', [JSON.stringify({url: d.source_url, status: 200, name: d.title, price: d.price, before: d.ref_price, offers: d.stores, sellers: [{shop: 'Butiken', price: d.price}], ...o})]);
const page = (db, o) => db.query('select fynd.put_probe($1::jsonb)', [JSON.stringify({url: 'https://x.se/lg-c6-65', status: 200, name: 'LG', price: 18490, stock: 'in', ...o})]);
const rows = async (db, q, a) => (await db.query(q, a)).rows;
const deal = o => ({key: 'lg-c6-65', title: 'LG C6 65"', category: 'tv', tags: ['oled'], url: 'https://x.se/' + (o?.key || 'lg-c6-65'), price: 18490, ref_price: 24990, ref_kind: 'avg30', source_url: 'https://jfr.se/pl/' + (o?.key || 'lg-c6-65'), stores: 8, confirmed: true, ...o});

test('betyg: butikens före-pris väger mindre än snittpris', async () => {
  const db = await fresh();
  const [r] = await rows(db, `select fynd.score(700,1000,'avg30',null,1) a, fynd.score(700,1000,'store_before',null,1) b, fynd.score(1000,1000,'avg30',null,1) c, fynd.score(500,1000,'avg30',500,5) d, fynd.score(1200,1000,'avg30',null,0) e, fynd.score(500,null,null,null,0) f`);
  assert.deepEqual(r, {a: 52, b: 26, c: 0, d: 100, e: 0, f: 0});
});
test('nyckelord: fras kräver alla ord, komma betyder eller', async () => {
  const db = await fresh();
  const h = async (hay, p) => (await rows(db, 'select fynd.has_words($1,$2) r', [hay, p]))[0].r;
  assert.equal(await h('LG C6 65" OLED', ['lg c6']), true);
  assert.equal(await h('LG B6 65" OLED', ['lg c6']), false);
  assert.equal(await h('Sony A95', ['lg c6', 'sony']), true);
  assert.equal(await h('Harley Benton elgitarr', ['gitarr']), true);
  assert.equal(await h('Outlet kabel', ['tv']), false);
  assert.equal(await h('A+B (x)', ['a+b']), true); assert.equal(await h('LG OLED C6 55" (2026)', ['55"']), true); assert.equal(await h('Sony WH-1000XM5', ['sony xm5']), true);
  assert.equal(await h('LG OLED C6 55" 55 tum 165 hz', ['65']), false); assert.equal(await h('Särö 180×200 180 cm', ['80']), false); assert.equal(await h('Särö 180×200', ['180']), true); assert.equal(await h('Särö 180×200', ['180x200']), true);
});
test('bevakning ger en notis, inte samma igen, men en till när priset sjunker', async () => {
  const db = await fresh();
  await db.exec(`insert into fynd.watches(title,category,max_price) values('Ny TV','tv',20000)`);
  let r = await ingest(db, {deals: [deal()]});
  assert.deepEqual([r.new, r.notices, r.errors.length], [1, 1, 0]);
  r = await ingest(db, {deals: [deal()]}); assert.equal(r.notices, 0);
  r = await ingest(db, {deals: [deal({price: 17000})]}); assert.deepEqual([r.cheaper, r.notices], [1, 1]);
  const [d] = await rows(db, 'select price,prev_price,level from fynd.deals'); assert.deepEqual(d, {price: 17000, prev_price: 18490, level: 'good'});
  const n = await rows(db, 'select body from fynd.notices order by id'); assert.match(n[0].body, /^26,0\u00a0% under jämförpriset, 57 poäng\. Butiken, i lager\. Bevakning: Ny TV\.$/);
});
test('för dyrt, fel kategori, pausad och utgången bevakning ger inget', async () => {
  const db = await fresh();
  await db.exec(`insert into fynd.watches(title,category,max_price) values('Billig','tv',10000);insert into fynd.watches(title,category) values('Gitarr','gitarr');
    insert into fynd.watches(title,category,active) values('Paus','tv',false);insert into fynd.watches(title,category,until) values('Slut','tv',current_date-2);update fynd.config set value='false' where key='digest'`);
  assert.equal((await ingest(db, {deals: [deal()]})).notices, 0);
});
test('fritextönskan matchas bara av Claude, och maxpriset gäller ändå', async () => {
  const db = await fresh();
  await db.exec(`update fynd.config set value='false' where key='digest'`);
  const [w] = await rows(db, `insert into fynd.watches(title,category,max_price,note) values('TV','tv',19000,'minst 55 tum') returning id`);
  assert.equal((await ingest(db, {deals: [deal()]})).notices, 0);
  assert.equal((await ingest(db, {deals: [deal({watch_ids: [w.id], price: 19500})]})).notices, 0);
  assert.equal((await ingest(db, {deals: [deal({watch_ids: [w.id]})], watch_answers: {[w.id]: 'Hittade en.'}})).notices, 1);
  assert.equal((await rows(db, 'select answer from fynd.watches'))[0].answer, 'Hittade en.');
});
test('sparat fynd som blir billigare, sammanfattning av toppfynd och trasig rad', async () => {
  const db = await fresh();
  let r = await ingest(db, {deals: [deal({price: 12000}), deal({key: 'b', title: 'B', price: 10000}), deal({key: 'trasig', url: 'javascript:alert(1)'})]});
  assert.equal(r.checked, 2); assert.equal(r.errors[0].key, 'trasig');
  const [n] = await rows(db, 'select * from fynd.notices'); assert.equal(n.kind, 'digest'); assert.equal(n.title, '2 nya toppfynd'); assert.match(n.body, /12\u00a0000\u00a0kr/);
  await db.exec(`update fynd.deals set saved=true where key='b'`);
  r = await ingest(db, {deals: [deal({key: 'b', title: 'B', price: 9000})], gone: ['lg-c6-65']});
  assert.equal(r.notices, 1);
  assert.equal((await rows(db, `select gone from fynd.deals where key='lg-c6-65'`))[0].gone, true);
});
test('oförändrat pris får samma poäng nästa dag, och ingen ny notis', async () => {
  const db = await fresh(); await db.exec(`insert into fynd.watches(title,category) values('TV','tv')`);
  await ingest(db, {deals: [deal()]}); const [a] = await rows(db, 'select score from fynd.deals');
  await db.exec(`update fynd.prices set day = day - 1`);
  assert.equal((await ingest(db, {deals: [deal()]})).notices, 0);
  const [b] = await rows(db, 'select score, low_price from fynd.deals'); assert.deepEqual(b, {score: a.score, low_price: null});
});
test('egen historik ger lägstapris först efter två veckor och en prisändring', async () => {
  const db = await fresh(); await ingest(db, {deals: [deal({price: 15000})]});
  const [d] = await rows(db, 'select id from fynd.deals');
  await db.query(`update fynd.prices set day = day - 20`); await db.query(`insert into fynd.prices values ($1, current_date - 3, 18000, 'x')`, [d.id]);
  await ingest(db, {deals: [deal({price: 18000, low_price: 17000})]});
  assert.equal((await rows(db, 'select low_price from fynd.deals'))[0].low_price, 15000);
});
test('jämförpris, antal butiker och lägst någonsin läses från prisjämförelsen', async () => {
  const db = await fresh(), d = deal({stores: 99, ref_price: 99999}); await page(db); await compare(db, d, {ref: 0, before: 24990, offers: 10, level: 'CHEAPEST_EVER', price: 18490, sellers: [{shop: 'Butiken', price: 18490}]});
  await raw(db, {deals: [d]}); assert.deepEqual((await rows(db, 'select ref_price, stores, low_price, low_note, source, store, score from fynd.deals'))[0], {ref_price: 24990, stores: 10, low_price: 18490, low_note: 'enligt PriceRunner', source: 'PriceRunner', store: 'Butiken', score: 77});
  await page(db, {price: 17000}); assert.match((await raw(db, {deals: [d]})).errors[0].error, /exakt samma vara/);
  assert.equal((await raw(db, {deals: [{...d, same_item: true}]})).errors.length, 0);
  await compare(db, d, {before: null}); assert.match((await raw(db, {deals: [{...d, same_item: true}]})).errors[0].error, /inget prisfall/);
});
test('priset kommer alltid från butikens sida, och olästa, slutsålda och okända butiker nekas', async () => {
  const db = await fresh(), err = async d => (await raw(db, {deals: [deal(d)]})).errors[0]?.error;
  assert.match(await err({}), /inte läst/);
  await page(db, {price: 19990}); assert.match(await err({}), /Jämförelsen är inte läst/); await compare(db, deal({price: 19990})); const r = await raw(db, {deals: [deal()]});
  assert.deepEqual(r.price_from_page, [{key: 'lg-c6-65', sent: 18490, page: 19990}]); assert.equal((await rows(db, 'select price from fynd.deals'))[0].price, 19990);
  await page(db, {url: 'https://x.se/slut', stock: 'out'}); assert.match(await err({key: 'slut'}), /Inte i lager/);
  await page(db, {url: 'https://x.se/vet-ej', stock: null}); assert.match(await err({key: 'vet-ej'}), /Inte i lager/);
  await page(db, {url: 'https://x.se/var', price: null, note: 'Flera varianter'}); assert.match(await err({key: 'var'}), /Inget säkert pris.*Flera varianter/);
  await page(db, {url: 'https://x.se/dyr', price: 24990}); await compare(db, deal({key: 'dyr', price: 24990}), {before: 24990}); assert.match(await err({key: 'dyr'}), /Ingen rabatt/);
  await page(db, {url: 'https://x.se/utan'}); assert.match(await err({key: 'utan', ref_kind: 'prev_low'}), /visar inget lägsta pris/);
  await page(db, {url: 'https://x.se/fore', before: 29999}); assert.equal(await err({key: 'fore', ref_kind: 'store_before', ref_price: 99999}), undefined);
  assert.equal((await rows(db, `select ref_price from fynd.deals where key='fore'`))[0].ref_price, 29999);
  await page(db, {url: 'https://x.se/uppblast', before: 40000, low30: 18490}); assert.match(await err({key: 'uppblast', ref_kind: 'store_before'}), /Ingen rabatt/); // uppblåst förepris
  assert.match(await err({key: 'z', url: 'https://annan.se/z'}), /går inte att kontrollera/); assert.match(await err({key: 'z', url: 'https://annan.se/https://x.se/z'}), /går inte att kontrollera/);
});
test('timkontrollen följer priset, döljer slutsålt och tar tillbaka det som kommer i lager', async () => {
  const db = await fresh(); await ingest(db, {deals: [deal()]}); await db.exec(`update fynd.deals set saved = true; delete from fynd.notices`);
  const live = async () => (await rows(db, 'select fynd.live(d) l, price, score, image from fynd.deals d'))[0];
  assert.equal((await live()).l, true); assert.equal((await live()).image, 'https://x.se/b.jpg');
  await page(db, {price: 15990}); assert.equal((await live()).price, 15990); assert.match((await rows(db, 'select body from fynd.notices'))[0].body, /^Nu 15.990.kr hos Butiken\. Det var 18.490.kr\.$/);
  await page(db, {price: 15990}); assert.equal((await rows(db, 'select 1 from fynd.notices')).length, 1);
  await page(db, {stock: 'out', price: 15990}); assert.equal((await live()).l, false);
  await page(db, {price: 15990}); assert.equal((await live()).l, true);
  await page(db, {status: 404, price: null, stock: null}); assert.equal((await live()).l, false);
  await page(db, {price: 25500}); assert.equal((await live()).l, false); // ingen rabatt kvar
  await page(db, {price: 15990}); await page(db, {status: 503, price: null, stock: null}); assert.equal((await live()).l, true); // tillfälligt fel
  await db.exec(`update fynd.deals set checked_at = now() - interval '5 hours'`); assert.equal((await live()).l, false);
});
test('önskan i fritext behåller sin träff när watch_ids saknas, men släpper den när Claude tar bort den', async () => {
  const db = await fresh(); const [w] = await rows(db, `insert into fynd.watches(title,category,note) values('TV','tv','oled') returning id`);
  assert.equal((await ingest(db, {deals: [deal({watch_ids: [w.id]})]})).notices, 1);
  assert.equal((await ingest(db, {deals: [deal()]})).notices, 0); assert.equal((await ingest(db, {deals: [deal({watch_ids: [w.id]})]})).notices, 0);
  assert.deepEqual((await rows(db, 'select fynd.brief() b'))[0].b.recheck[0].watch_ids, [w.id]);
  await ingest(db, {deals: [deal({watch_ids: []})]}); assert.equal((await rows(db, 'select * from fynd.matches')).length, 0);
});
test('rematch visar passande fynd direkt utan notis', async () => {
  const db = await fresh(); await ingest(db, {deals: [deal()]});
  const [w] = await rows(db, `insert into fynd.watches(title,keywords) values('LG',array['lg c6']) returning id`);
  await db.query('select fynd.rematch($1)', [w.id]);
  assert.equal((await rows(db, 'select * from fynd.matches')).length, 1);
  assert.equal((await rows(db, `select * from fynd.notices where kind='watch'`)).length, 0);
  await db.exec(`update fynd.watches set max_price=1000`); await db.query('select fynd.rematch($1)', [w.id]);
  assert.equal((await rows(db, 'select * from fynd.matches')).length, 0);
});
test('brief innehåller bevakningar och fynd att kontrollera', async () => {
  const db = await fresh(); await ingest(db, {deals: [deal()], summary: 'ok'});
  await db.exec(`insert into fynd.watches(title,category) values('TV','tv')`);
  const b = (await rows(db, 'select fynd.brief() b'))[0].b;
  assert.equal(b.watches.length, 1); assert.equal(b.recheck[0].key, 'lg-c6-65'); assert.equal(b.last_scan.summary, 'ok');
});

test('fakta sparas och ett osäkert pris blir aldrig toppfynd', async () => {
  const db = await fresh();
  await ingest(db, {deals: [deal({price: 9990, warn: 'Bara en butik', facts: [['Frakt', 'Fri']], rating: 4.7, confirmed: true})]});
  const [d] = await rows(db, 'select score, level, facts, confirmed from fynd.deals');
  assert.deepEqual(d, {score: 64, level: 'good', facts: [['Frakt', 'Fri']], confirmed: true});
  assert.equal((await rows(db, `select fynd.score(5000,10000,'prev_low',null,1) s`))[0].s, 63);
});

test('roboten läser listorna, väljer nya varor och visar bara det som går att köpa med rabatt', async () => {
  const db = await fresh();
  await db.exec(`create table public.calls(b jsonb); create or replace function fynd.call_api(body jsonb) returns void language sql as $$ insert into public.calls values (body) $$;
    update fynd.shops set item_re = '/vara/' where host = 'x.se'; insert into fynd.lists values ('https://x.se/rea','')`);
  assert.equal((await rows(db, 'select fynd.hunt(0) n'))[0].n, 1);
  await page(db, {url: 'https://x.se/rea', price: null, stock: null, items: [{name: 'A', url: 'https://x.se/vara/1'}, {name: 'B', url: 'https://x.se/vara/2'}, {name: 'Om oss', url: 'https://x.se/om'}, {name: 'C', url: 'https://annan.se/vara/3'}]});
  assert.equal((await rows(db, 'select fynd.hunt(1) n'))[0].n, 2);
  assert.deepEqual((await rows(db, 'select b from public.calls')).map(r => r.b.urls.sort()), [['https://x.se/rea'], ['https://x.se/vara/1', 'https://x.se/vara/2']]);
  await page(db, {url: 'https://x.se/vara/1', price: 500, before: 1000}); await page(db, {url: 'https://x.se/vara/2', price: 500, before: 1000, stock: 'out'});
  assert.deepEqual(await rows(db, 'select url, price, ref, ref_kind, pct::float from fynd.finds()'), [{url: 'https://x.se/vara/1', price: 500, ref: 1000, ref_kind: 'store_before', pct: 50}]);
  assert.equal((await rows(db, 'select fynd.hunt(2) n'))[0].n, 0);
});
test('prishistorik: rek. pris och förepris ger aldrig bra pris, bevisad sänkning gör det', async () => {
  const db = await fresh(), one = async k => (await rows(db, 'select ref_kind, ref_price, level, score, flat, fynd.live(d) l from fynd.deals d where key = $1', [k]))[0];
  const add = async (k, o) => { await page(db, {url: 'https://x.se/' + k, price: 1000, ...o}); const r = await raw(db, {deals: [deal({key: k, price: 1000, ref_kind: 'store_before'})]}); assert.deepEqual(r.errors, []); return one(k); };
  assert.deepEqual([(await add('rek', {before: 3000, basis: 'rrp'})).ref_kind, (await one('rek')).level], ['rrp', 'ok']);
  assert.deepEqual([(await add('fore', {before: 3000})).ref_kind, (await one('fore')).level], ['store_before', 'ok']);
  assert.deepEqual([(await add('lag', {before: 3000, low30: 2000})).ref_kind, (await one('lag')).level], ['prev_low', 'super']);
  // En månads egna mätningar avgör: dyrare förut är en riktig sänkning, samma pris är ingen rea.
  await db.exec(`insert into fynd.history select u, current_date - g, p from (values ('https://x.se/rek', 1500), ('https://x.se/fore', 1000)) v(u, p), generate_series(1, 35) g`);
  await page(db, {url: 'https://x.se/rek', price: 1000, before: 3000, basis: 'rrp'}); await page(db, {url: 'https://x.se/fore', price: 1000, before: 3000});
  assert.deepEqual([(await one('rek')).ref_kind, (await one('rek')).ref_price, (await one('rek')).l], ['own', 1500, true]);
  assert.deepEqual([(await one('fore')).flat, (await one('fore')).l], [true, false]);
});
