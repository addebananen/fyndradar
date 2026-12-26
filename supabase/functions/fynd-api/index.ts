// Fyndradars enda ingång till databasen. Verify JWT är av: funktionen kontrollerar själv enhetens nyckel (x-device)
// eller cron-hemligheten. Den privata push-nyckeln ligger bara i Supabase Vault.
import webpush from 'npm:web-push@3.6.7';
import postgres from 'npm:postgres@3.4.5';
import {readPage, readCompare} from './page.js';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, {prepare: false, max: 3, idle_timeout: 20});
const ORIGINS = ['https://addebananen.github.io', 'http://localhost:4180'];
const APP = 'https://addebananen.github.io/fyndradar/';
const PUSH_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
class Bad extends Error { constructor(m: string, public status = 400) { super(m); } }

const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b => b.toString(16).padStart(2, '0')).join('');
const id = (v: unknown) => { if (typeof v !== 'string' || !UUID.test(v)) throw new Bad('Ogiltigt id'); return v; };
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');

let vapid: {pub: string; priv: string} | null = null;
async function keys() {
  if (vapid) return vapid;
  return vapid = await sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(777001)`;
    const [row] = await tx`select (select value#>>'{}' from fynd.config where key = 'vapid_public') pub,
      (select decrypted_secret from vault.decrypted_secrets where name = 'fynd_vapid_private') priv`;
    if (row.pub && row.priv) return {pub: row.pub, priv: row.priv};
    const k = webpush.generateVAPIDKeys();
    await tx`select vault.create_secret(${k.privateKey}, 'fynd_vapid_private')`;
    await tx`insert into fynd.config values ('vapid_public', to_jsonb(${k.publicKey}::text)) on conflict (key) do update set value = excluded.value`;
    return {pub: k.publicKey, priv: k.privateKey};
  });
}

type Device = {id: string; push_endpoint: string; push_p256dh: string; push_auth: string};
async function send(devices: Device[], n: Record<string, unknown>) {
  const k = await keys();
  webpush.setVapidDetails(APP, k.pub, k.priv);
  let ok = 0;
  await Promise.all(devices.map(async d => {
    try {
      await webpush.sendNotification({endpoint: d.push_endpoint, keys: {p256dh: d.push_p256dh, auth: d.push_auth}}, JSON.stringify(n), {TTL: 6 * 3600, urgency: 'high'});
      ok++;
    } catch (e) {
      const s = (e as {statusCode?: number}).statusCode;
      if (s === 404 || s === 410) await sql`update fynd.devices set push_endpoint = null, push_p256dh = null, push_auth = null where id = ${d.id}`;
      else console.error('push', s, (e as Error).message);
    }
  }));
  return ok;
}

async function flush() {
  const devices = await sql<Device[]>`select id, push_endpoint, push_p256dh, push_auth from fynd.devices where status = 'active' and push_endpoint is not null`;
  if (!devices.length) return {sent: 0};
  // Markeras före utskick, så att två samtidiga körningar inte skickar samma notis.
  const due = await sql`update fynd.notices set pushed_at = now() where pushed_at is null and created_at > now() - interval '3 hours' returning id, kind, title, body, deal_id`;
  const [{unread}] = await sql`select count(*)::int unread from fynd.notices where read_at is null`;
  let sent = 0;
  for (const n of due) sent += await send(devices, {title: n.title, body: n.body, tag: 'n' + n.id, deal: n.deal_id, unread});
  return {sent};
}

/* ---- Butikernas sidor ---- */
declare const EdgeRuntime: {waitUntil(p: Promise<unknown>): void};
const UA = 'Fyndradar/1.0 (personlig priskoll; https://github.com/addebananen/fyndradar)';
type Shop = {host: string; delay: number; compare: boolean};
async function readOne(url: string, shops: Map<string, Shop>) {
  const shop = shops.get(new URL(url).hostname);
  if (!shop) return null;
  let out: Record<string, unknown> = {url, status: 0};
  try {
    const r = await fetch(url, {headers: {'User-Agent': UA, 'Accept-Language': 'sv-SE,sv', Accept: 'text/html'}, signal: AbortSignal.timeout(15000)});
    const end = new URL(r.url || url);
    out = {url, status: r.status};
    if (end.hostname !== new URL(url).hostname) out.note = 'Sidan skickar vidare till ' + end.hostname;
    else if (r.ok) {
      const html = await r.text();
      if (html.length > 6e6) out.note = 'Sidan är för stor';
      else {
        Object.assign(out, (shop.compare ? readCompare : readPage)(html, url));
        if (end.pathname.replace(/\/$/, '') !== new URL(url).pathname.replace(/\/$/, '')) { // borttagna varor skickas ofta vidare till en kategori eller en annan vara
          if (shop.compare || !out.price) out = {url, status: 404, note: 'Sidan finns inte längre'}; else { out.price = null; out.note = 'Adressen har ändrats till ' + end.href; }
        }
      }
    } else await r.body?.cancel();
  } catch (e) { out.note = 'Gick inte att läsa: ' + (e as Error).message.slice(0, 120); }
  await sql`select fynd.put_probe(${sql.json(out as never)})`;
  return out;
}
// En sida i taget per butik med paus emellan, flera butiker samtidigt. Avbryts i tid, så att funktionen hinner bli klar.
async function readAll(urls: string[]) {
  const shops = new Map((await sql<Shop[]>`select host, delay, compare from fynd.shops`).map(s => [s.host, s])), by = new Map<string, string[]>(), stop = Date.now() + 110000;
  for (const u of new Set(urls)) { const h = new URL(u).hostname; if (shops.has(h)) by.set(h, [...by.get(h) || [], u]); }
  await Promise.all([...by].map(async ([h, list]) => {
    for (const [i, u] of list.entries()) {
      if (Date.now() > stop) { console.error('hann inte', h, list.length - i); return; }
      if (i) await new Promise(r => setTimeout(r, shops.get(h)!.delay * 1000));
      const st = (await readOne(u, shops))?.status;
      if (st === 429 || st === 403) { console.error('butiken ber oss vänta', h, st); return; }
    }
  }));
}

async function state(me: string) {
  const [r] = await sql`select
    coalesce((select jsonb_agg(to_jsonb(d) - 'hidden' - 'gone' || jsonb_build_object('history',
        (select jsonb_agg(jsonb_build_array(p.day, p.price) order by p.day) from fynd.prices p where p.deal_id = d.id and p.day > current_date - 365)) order by d.score desc)
      from (select * from fynd.deals f where not hidden and (saved or fynd.live(f)) order by saved desc, score desc limit 300) d), '[]') deals,
    coalesce((select jsonb_agg(d.id) from fynd.deals d where d.saved and not fynd.live(d)), '[]') expired,
    coalesce((select jsonb_agg(to_jsonb(w) || jsonb_build_object('deals',
        coalesce((select jsonb_agg(m.deal_id) from fynd.matches m join fynd.deals d on d.id = m.deal_id where m.watch_id = w.id and fynd.live(d) and not d.hidden and (w.max_price is null or d.price <= w.max_price)), '[]')) order by w.created_at desc) from fynd.watches w), '[]') watches,
    coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'deal_id', r.deal_id, 'at', r.at) order by r.at) from fynd.reminders r where r.sent_at is null), '[]') reminders,
    coalesce((select jsonb_agg(to_jsonb(n) - 'pushed_at') from (select * from fynd.notices order by id desc limit 60) n), '[]') notices,
    coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'last_seen', v.last_seen, 'push', v.push_endpoint is not null, 'me', v.id = ${me}::uuid) order by v.created_at)
      from fynd.devices v where v.status = 'active'), '[]') devices,
    (select to_jsonb(s) from fynd.scans s order by id desc limit 1) scan,
    (select jsonb_object_agg(key, value) from fynd.config where key in ('digest', 'scan_times')) settings`;
  return {...r, vapid: (await keys()).pub};
}

async function watchSave(b: Record<string, unknown>) {
  const kw = Array.isArray(b.keywords) ? b.keywords.map(k => text(k, 60)).filter((k): k is string => !!k).slice(0, 12) : [];
  const max = b.max_price ? Math.round(Number(b.max_price)) : null;
  if (max !== null && !(max > 0 && max < 1e8)) throw new Bad('Maxpriset måste vara ett tal över noll.');
  const w = {title: text(b.title, 80), category: text(b.category, 20), keywords: kw, max_price: max, note: text(b.note, 600),
    notify: ['all', 'good', 'super', 'off'].includes(b.notify as string) ? b.notify as string : 'good', active: b.active !== false,
    until: typeof b.until === 'string' && /^\d{4}-\d\d-\d\d$/.test(b.until) ? b.until : null};
  if (!w.title) throw new Bad('Skriv vad du vill ha.');
  if (!w.category && !kw.length && !w.note) throw new Bad('Välj en kategori eller skriv ett sökord.');
  const [row] = b.id
    ? await sql`update fynd.watches set ${sql(w)} where id = ${id(b.id)} returning id`
    : await sql`insert into fynd.watches ${sql(w)} returning id`;
  if (!row) throw new Bad('Bevakningen finns inte längre.', 404);
  await sql`select fynd.rematch(${row.id})`;
  return row.id;
}

async function handle(req: Request, b: Record<string, unknown>) {
  if (b.action === 'push' || b.action === 'probe' || b.action === 'check') {
    const [s] = await sql`select decrypted_secret v from vault.decrypted_secrets where name = 'fynd_cron_secret'`;
    if (!s?.v || req.headers.get('x-cron-secret') !== s.v) throw new Bad('Nej', 403);
    if (b.action === 'push') return flush();
    const urls = b.action === 'probe' ? (Array.isArray(b.urls) ? b.urls.filter(u => typeof u === 'string' && u.startsWith('https://')).slice(0, 40) : [])
      : (await sql`select url from fynd.deals where not gone and not hidden and (saved or last_seen > now() - interval '5 days') order by checked_at nulls first limit 200`).map(r => r.url);
    EdgeRuntime.waitUntil(readAll(urls).catch(e => console.error('läsning', e)));
    return {reading: urls.length};
  }
  const token = req.headers.get('x-device') || '';
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) throw new Bad('Enheten saknar nyckel.', 401);
  const h = await hash(token);
  let [dev] = await sql`update fynd.devices set last_seen = now() where token_hash = ${h} returning id, status, code`;
  if (!dev) {
    // Ingen enhet kommer in av sig själv, och ingen rad skapas förrän någon trycker på knappen: adressen är publik och besöks av robotar.
    if (b.action !== 'pair') return {unknown: true};
    const [{n}] = await sql`select count(*)::int n from fynd.devices where created_at > now() - interval '1 hour'`;
    if (n >= 20) throw new Bad('För många nya enheter just nu. Försök igen om en timme.', 429);
    [dev] = await sql`insert into fynd.devices (token_hash, name, code) values (${h}, ${text(b.name, 40) || 'Enhet'}, ${code()}) returning id, status, code`;
  }
  if (dev.status !== 'active') return {pending: true, code: dev.code};

  switch (b.action) {
    case 'state': case 'pair': break;
    case 'watch.save': { const saved = await watchSave(b); return {...await state(dev.id), saved}; }
    case 'watch.delete': await sql`delete from fynd.watches where id = ${id(b.id)}`; break;
    case 'deal.check': { // läser butikens sida nu, när någon öppnar ett fynd
      const [d] = await sql`select url, coalesce(checked_at < now() - interval '3 minutes', true) stale from fynd.deals where id = ${id(b.id)}`;
      if (d?.stale) await readOne(d.url, new Map((await sql<Shop[]>`select host, delay, compare from fynd.shops`).map(s => [s.host, s])));
      break;
    }
    case 'deal.save': await sql`update fynd.deals set saved = ${b.on === true} where id = ${id(b.id)}`; break;
    case 'deal.hide': await sql`update fynd.deals set hidden = ${b.on === true}, saved = false where id = ${id(b.id)}`; break;
    case 'remind.add': {
      const at = new Date(String(b.at));
      if (isNaN(+at) || +at < Date.now() - 60000 || +at > Date.now() + 366 * 864e5) throw new Bad('Välj en tid framåt.');
      await sql`delete from fynd.reminders where deal_id = ${id(b.id)} and sent_at is null`;
      await sql`insert into fynd.reminders (deal_id, at) values (${id(b.id)}, ${at.toISOString()})`; break;
    }
    case 'remind.remove': await sql`delete from fynd.reminders where deal_id = ${id(b.id)} and sent_at is null`; break;
    case 'notices.read': await sql`update fynd.notices set read_at = now() where read_at is null`; break;
    case 'settings.set': if (typeof b.digest === 'boolean') await sql`update fynd.config set value = to_jsonb(${b.digest}::boolean) where key = 'digest'`; break;
    case 'device.approve': {
      const [d] = await sql`update fynd.devices set status = 'active' where status = 'pending' and code = ${String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')} and created_at > now() - interval '2 days' returning id`;
      if (!d) throw new Bad('Koden stämmer inte. Kontrollera den på den nya enheten.', 404);
      break;
    }
    case 'device.remove': await sql`delete from fynd.devices where id = ${id(b.id)}`; break;
    case 'push.on': {
      const s = b.sub as {endpoint?: string; keys?: {p256dh?: string; auth?: string}};
      if (!s?.endpoint || !PUSH_HOSTS.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) throw new Bad('Webbläsaren gav ingen giltig notisadress.');
      await sql`update fynd.devices set push_endpoint = null where push_endpoint = ${s.endpoint} and id <> ${dev.id}`;
      await sql`update fynd.devices set push_endpoint = ${s.endpoint}, push_p256dh = ${s.keys.p256dh}, push_auth = ${s.keys.auth} where id = ${dev.id}`; break;
    }
    case 'push.off': await sql`update fynd.devices set push_endpoint = null, push_p256dh = null, push_auth = null where id = ${dev.id}`; break;
    case 'push.test': {
      const mine = await sql<Device[]>`select id, push_endpoint, push_p256dh, push_auth from fynd.devices where id = ${dev.id} and push_endpoint is not null`;
      const ok = mine.length ? await send(mine, {title: 'Notiserna fungerar', body: 'Så här ser det ut när Fyndradar hittar något.', tag: 'test'}) : 0;
      if (!ok) throw new Bad('Notisen gick inte fram. Slå av och på notiser och försök igen.', 502);
      return {ok};
    }
    default: throw new Bad('Okänd åtgärd');
  }
  return state(dev.id);
}

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const head = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin',
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'content-type, x-device', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400'};
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: head});
  try {
    if (req.method !== 'POST') throw new Bad('Använd POST', 405);
    const raw = await req.text();
    if (raw.length > 20000) throw new Bad('För stort', 413);
    let b; try { b = JSON.parse(raw); } catch { throw new Bad('Ogiltig JSON'); }
    return new Response(JSON.stringify(await handle(req, b)), {headers: head});
  } catch (e) {
    const known = e instanceof Bad;
    if (!known) console.error(e);
    return new Response(JSON.stringify({error: known ? e.message : 'Servern svarade inte som den skulle. Försök igen om en stund.'}), {status: known ? e.status : 500, headers: head});
  }
});
