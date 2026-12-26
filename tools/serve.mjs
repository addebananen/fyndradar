// Lokal utveckling: http://localhost:4180 med appen och en testdatabas i minnet (PGlite) fylld från tools/seed.json.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
const root = new URL('../app/', import.meta.url).pathname, sql = f => readFile(new URL(`../supabase/${f}.sql`, import.meta.url), 'utf8');
const db = new PGlite(); for (const f of ['001_core', '003_facts', '004_accuracy', '007_matching', '008_sizes', '009_live', '011_robot']) await db.exec(await sql(f));
const one = async (s, a) => (await db.query(s, a)).rows[0];
const empty = process.argv.includes('--empty'), pend = process.argv.includes('--pending');
if (!empty) {
  await db.exec(`insert into fynd.watches(title,category,max_price,notify,answer,hunted_at) values('TV till vardagsrummet','tv',20000,'good','LG OLED C6 i 55 tum för 14 490 kr är det bästa köpet inom din budget. Sju butiker har samma pris.',now());
   insert into fynd.watches(title,category,keywords) values('Elgitarr','gitarr',array['elgitarr']);insert into fynd.watches(title,category,max_price,note) values('Ny säng','sang',12000,'160 eller 180 cm, gärna mjuk')`);
  // Testfynden får varsin påhittad butikssida, så att de går samma väg som riktiga fynd.
  const seed = JSON.parse(await readFile(new URL('./seed.json', import.meta.url), 'utf8'));
  for (const [i, d] of seed.deals.entries()) {
    const host = d.store.toLowerCase().replace(/[^a-z]/g, '') + '.test'; d.url = `https://${host}/${d.key}`; if (d.ref_kind === 'avg30') d.ref_kind = 'store_before';
    await db.query('insert into fynd.shops(host, name) values($1, $2) on conflict do nothing', [host, d.store]);
    await db.query('select fynd.put_probe($1::jsonb)', [JSON.stringify({url: d.url, status: 200, name: d.title, price: d.price, before: d.ref_price, low30: d.ref_kind === 'prev_low' ? d.ref_price : null, stock: 'in', image: i % 5 ? `https://localhost/${d.key}.jpg` : null})]);
  }
  const r = await one('select fynd.ingest($1::jsonb) r', [JSON.stringify(seed)]); console.log(r.r);
  await db.exec(`insert into fynd.prices select id, current_date - g*6, price + (g*g*140)%2400 + g*180, store from fynd.deals, generate_series(1,9) g where key in ('lg-oled65c65','sony-xm5');update fynd.deals set saved=true where key in ('klipsch-the-fives','sony-xm5')`);
}
const state = async () => ({...await one(`select coalesce((select json_agg(to_jsonb(d)||jsonb_build_object('history',(select jsonb_agg(jsonb_build_array(p.day,p.price) order by p.day) from fynd.prices p where p.deal_id=d.id)) order by score desc) from fynd.deals d where not hidden and (saved or fynd.live(d))),'[]') deals,
  '[]'::json expired, coalesce((select json_agg(to_jsonb(w)||jsonb_build_object('deals',coalesce((select json_agg(m.deal_id) from fynd.matches m where m.watch_id=w.id),'[]')) order by created_at desc) from fynd.watches w),'[]') watches,
  coalesce((select json_agg(r) from fynd.reminders r where sent_at is null),'[]') reminders, coalesce((select json_agg(n order by id desc) from fynd.notices n),'[]') notices,
  (select to_jsonb(s) from fynd.scans s order by id desc limit 1) scan, (select json_object_agg(key,value) from fynd.config) settings`), devices: [{id: 'x', name: 'iPhone', last_seen: new Date(), push: false, me: true}], vapid: ''});
const A = {
  'watch.save': async b => { const v = [b.title, b.category, b.keywords, b.max_price, b.note, b.notify, b.active !== false, b.until]; const r = b.id ? await one('update fynd.watches set title=$1,category=$2,keywords=$3,max_price=$4,note=$5,notify=$6,active=$7,until=$8 where id=$9 returning id', [...v, b.id]) : await one('insert into fynd.watches(title,category,keywords,max_price,note,notify,active,until) values($1,$2,$3,$4,$5,$6,$7,$8) returning id', v); await db.query('select fynd.rematch($1)', [r.id]); },
  'watch.delete': b => db.query('delete from fynd.watches where id=$1', [b.id]), 'deal.save': b => db.query('update fynd.deals set saved=$2 where id=$1', [b.id, b.on]), 'deal.hide': b => db.query('update fynd.deals set hidden=$2 where id=$1', [b.id, b.on]),
  'remind.add': b => db.query('insert into fynd.reminders(deal_id,at) values($1,$2)', [b.id, b.at]), 'remind.remove': b => db.query('delete from fynd.reminders where deal_id=$1', [b.id]), 'notices.read': () => db.query('update fynd.notices set read_at=now()'), 'settings.set': b => db.query(`update fynd.config set value=to_jsonb($1::boolean) where key='digest'`, [b.digest]), 'deal.check': b => db.query('update fynd.deals set checked_at=now() where id=$1', [b.id]), state: () => {},
};
let paired = 0;
const TYPE = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'};
createServer(async (q, s) => {
  if (q.url === '/api') { let t = ''; for await (const c of q) t += c; const b = JSON.parse(t); const send = (c, o) => { s.writeHead(c, {'Content-Type': 'application/json'}); s.end(JSON.stringify(o)); }; try { if (pend) { if (b.action === 'approve-test') { paired = 2; return send(200, {ok: 1}); } if (b.action === 'pair') paired ||= 1; if (paired < 2) return send(200, paired ? {pending: true, code: 'K7PM3X'} : {unknown: true}); if (b.action === 'pair') b.action = 'state'; } if (!A[b.action]) return send(400, {error: 'Finns inte i testservern'}); await A[b.action](b); return send(200, await state()); } catch (e) { return send(500, {error: e.message}); } }
  const p = normalize(decodeURIComponent(q.url.split('?')[0])); try { const f = await readFile(join(root, p.endsWith('/') ? p + 'index.html' : p)); s.writeHead(200, {'Content-Type': TYPE[extname(p)] || 'text/html'}); s.end(f); } catch { s.writeHead(404); s.end(); }
}).listen(process.env.PORT || 4180, () => console.log('http://localhost:' + (process.env.PORT || 4180)));
