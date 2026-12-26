import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const sql = (await Promise.all(['001_core', '003_facts', '004_accuracy', '007_matching', '008_sizes'].map(f => readFile(new URL(`../supabase/${f}.sql`, import.meta.url), 'utf8')))).join('\n');
const fresh = async () => { const db = new PGlite(); await db.exec(sql); return db; };
const ingest = async (db, p) => (await db.query('select fynd.ingest($1::jsonb) r', [JSON.stringify(p)])).rows[0].r;
const rows = async (db, q, a) => (await db.query(q, a)).rows;
const deal = o => ({key: 'lg-c6-65', title: 'LG C6 65"', category: 'tv', tags: ['oled'], store: 'Webhallen', url: 'https://x.se/a', price: 18490, ref_price: 24990, ref_kind: 'avg30', stores: 8, confirmed: true, ...o});

test('betyg: butikens före-pris väger mindre än snittpris', async () => {
  const db = await fresh();
  const [r] = await rows(db, `select fynd.score(700,1000,'avg30',null,1) a, fynd.score(700,1000,'store_before',null,1) b, fynd.score(1000,1000,'avg30',null,1) c, fynd.score(500,1000,'avg30',500,5) d, fynd.score(1200,1000,'avg30',null,0) e, fynd.score(500,null,null,null,0) f`);
  assert.deepEqual(r, {a: 52, b: 31, c: 0, d: 100, e: 0, f: 0});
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
  const n = await rows(db, 'select body from fynd.notices order by id'); assert.match(n[0].body, /^26,0\u00a0% under jämförpriset, 57 poäng\. Webhallen\. Bevakning: Ny TV\.$/);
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
test('okontrollerat pris blir aldrig toppfynd, och 9+ sparas som minst nio', async () => {
  const db = await fresh(); await ingest(db, {deals: [deal({price: 9990, confirmed: false, stores: '9+'})]});
  assert.deepEqual((await rows(db, 'select score, stores, stores_plus from fynd.deals'))[0], {score: 64, stores: 9, stores_plus: true});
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
  assert.equal((await rows(db, `select fynd.score(5000,10000,'prev_low',null,1) s`))[0].s, 56);
});

test('PriceRunner nämns aldrig som butik i en notis', async () => {
  const db = await fresh(); await db.exec(`insert into fynd.watches(title,category) values('TV','tv')`);
  await ingest(db, {deals: [deal({store: 'PriceRunner'})]});
  assert.equal((await rows(db, 'select body from fynd.notices'))[0].body, '26,0\u00a0% under jämförpriset, 57 poäng. Bevakning: TV.');
});
