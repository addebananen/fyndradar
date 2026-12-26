-- Bara det som är läst direkt från butikens egen sida visas.
-- * Servern hämtar produktsidan och läser pris, lager och bild (fynd.probes). Claude väljer vara och jämförelse, men skriver aldrig priset.
-- * Alla fynd kontrolleras om varje timme. Slut i lager, borttagen sida eller ingen rabatt kvar: borta ur appen direkt.
-- * Går en sida inte att läsa på fyra timmar försvinner fyndet tills det är kontrollerat igen.
alter table fynd.deals add column image text check (image is null or image ~ '^https://'),
  add column stock text not null default 'in' check (stock in ('in','out')), add column checked_at timestamptz;

-- Butiker vars robots.txt tillåter att produktsidor läses. En butik som säger nej läggs inte till, och spärrar tas aldrig runt.
create table fynd.shops (host text primary key, name text not null, delay int not null default 1, compare boolean not null default false); -- compare: prisjämförelse, inte en butik
alter table fynd.shops enable row level security;

create table fynd.probes (
  id bigint generated always as identity primary key,
  url text not null, at timestamptz not null default now(), status int,
  name text, price int, before int, low30 int, stock text, image text, descr text, rating numeric(2,1), rating_n int, used boolean not null default false, note text,
  level text, offers int, sellers jsonb, items jsonb -- bara från prisjämförelser
);
create index probes_url on fynd.probes (url, at desc);
alter table fynd.probes enable row level security;

create function fynd.host(url text) returns text language sql immutable set search_path = '' as
$$ select substring(lower(url) from '^https://([^/:?#@]+)(?:[/?#]|$)') $$;

create function fynd.live(d fynd.deals) returns boolean language sql stable set search_path = '' as $$
  select not d.gone and d.stock = 'in' and coalesce(d.checked_at > now() - interval '4 hours', false)
    and d.last_seen > now() - interval '5 days' and (d.ref_price is null or d.price < d.ref_price) $$;

-- Berättar om ett fynd för sparade fynd och bevakningar. Ger true om en notis skapades.
create function fynd.tell(d fynd.deals, was int, v_ids jsonb) returns boolean language plpgsql set search_path = '' as $$
declare w fynd.watches; m fynd.matches; v_match boolean; told boolean := false; today date := (now() at time zone 'Europe/Stockholm')::date;
begin
  if d.saved and d.price <= was * 0.99 then
    insert into fynd.notices (kind, title, body, deal_id) values ('drop', d.title || ' har blivit billigare',
      'Nu ' || fynd.kr(d.price) || ' hos ' || d.store || '. Det var ' || fynd.kr(was) || '.', d.id);
    told := true;
  end if;
  for w in select * from fynd.watches where active order by created_at loop
    select * into m from fynd.matches where watch_id = w.id and deal_id = d.id;
    v_match := found;
    -- Claude avgör för önskningar i fritext. Skickas inga watch_ids med gäller Claudes tidigare val.
    if (w.max_price is null or d.price <= w.max_price) and (w.until is null or w.until >= today)
       and (case when v_ids ? w.id::text then true when w.note is not null then v_ids is null and v_match and m.by_claude else fynd.fits(w, d) end) then
      if not v_match or (m.told_price is null or d.price <= m.told_price * 0.98) then
        insert into fynd.matches as mm (watch_id, deal_id, told_price, by_claude)
          values (w.id, d.id, case when fynd.wanted(d.level, w.notify) then d.price end, coalesce(v_ids ? w.id::text, false))
          on conflict (watch_id, deal_id) do update set at = now(), told_price = coalesce(excluded.told_price, mm.told_price);
        if fynd.wanted(d.level, w.notify) and not d.hidden and not told then
          insert into fynd.notices (kind, title, body, deal_id) values ('watch', d.title || ' för ' || fynd.kr(d.price),
            case when d.warn is not null then 'Läs mer innan du köper. ' else '' end
            || case when d.ref_price > d.price then replace(to_char(round(100 * (1 - d.price::numeric / d.ref_price), 1), 'FM990.0'), '.', ',') || chr(160) || '% under jämförpriset, ' else '' end
            || d.score || ' poäng. ' || d.store || ', i lager. Bevakning: ' || w.title || '.', d.id);
          told := true;
        end if;
      end if;
    elsif w.note is null or v_ids is not null then
      delete from fynd.matches where watch_id = w.id and deal_id = d.id;
    end if;
  end loop;
  return told;
end $$;

create function fynd.rate(p_id uuid) returns fynd.deals language plpgsql set search_path = '' as $$
declare d fynd.deals; s int;
begin
  select * into d from fynd.deals where id = p_id;
  s := fynd.score(d.price, d.ref_price, d.ref_kind, d.low_price, d.stores);
  if d.warn is not null then s := least(s, 64); end if;
  update fynd.deals set score = s, level = fynd.level(s) where id = p_id returning * into d;
  return d;
end $$;

-- Edge Function lämnar det den läste här. Kända fynd med samma adress uppdateras direkt.
create function fynd.put_probe(p jsonb) returns void language plpgsql set search_path = '' as $$
declare q fynd.probes; d fynd.deals; was int; seen boolean; today date := (now() at time zone 'Europe/Stockholm')::date;
begin
  insert into fynd.probes (url, status, name, price, before, low30, stock, image, descr, rating, rating_n, used, note, level, offers, sellers, items)
    values (p->>'url', (p->>'status')::int, p->>'name', (p->>'price')::int, (p->>'before')::int, (p->>'low30')::int, p->>'stock',
      case when p->>'image' ~ '^https://' then p->>'image' end, p->>'descr', (p->>'rating')::numeric, (p->>'rating_n')::int, coalesce((p->>'used')::boolean, false), p->>'note', p->>'level', (p->>'offers')::int, p->'sellers', p->'items') returning * into q;
  for d in select * from fynd.deals where url = q.url for update loop
    if q.status in (404, 410) or q.stock = 'out' then
      update fynd.deals set stock = 'out', checked_at = now() where id = d.id;
    elsif q.price is not null and q.stock = 'in' then
      was := d.price; seen := fynd.live(d);
      update fynd.deals set price = q.price, prev_price = case when price <> q.price then price else prev_price end, stock = 'in', checked_at = now(),
        image = coalesce(q.image, image), rating = coalesce(q.rating, rating), rating_n = coalesce(q.rating_n, rating_n) where id = d.id;
      d := fynd.rate(d.id);
      insert into fynd.prices values (d.id, today, d.price, d.store) on conflict (deal_id, day) do update set price = least(fynd.prices.price, excluded.price);
      if fynd.live(d) and (d.price < was or not seen) then perform fynd.tell(d, was, null); end if;
    end if; -- gick sidan inte att läsa rörs inget: fyndet faller bort av sig självt efter fyra timmar
  end loop;
end $$;

create function fynd.call_api(body jsonb) returns void language plpgsql set search_path = '' as $$
begin
  perform net.http_post(url := 'https://noamtwazmbtrnyqdmplf.supabase.co/functions/v1/fynd-api',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'fynd_cron_secret')),
    body := body, timeout_milliseconds := 20000);
end $$;

-- Claude: be servern läsa produktsidor. Hämta svaret med fynd.probed() i nästa anrop, efter cirka 15 sekunder.
create function fynd.probe(urls text[]) returns jsonb language plpgsql set search_path = '' as $$
declare ok text[]; no text[];
begin
  select array_agg(u) filter (where s.host is not null), array_agg(u) filter (where s.host is null) into ok, no
    from (select distinct u from unnest(urls) u) z left join fynd.shops s on s.host = fynd.host(z.u);
  if cardinality(ok) > 40 then raise exception 'Högst 40 adresser åt gången'; end if;
  if ok is not null then perform fynd.call_api(jsonb_build_object('action', 'probe', 'urls', to_jsonb(ok))); end if;
  return jsonb_build_object('reading', coalesce(cardinality(ok), 0), 'shop_not_allowed', coalesce(to_jsonb(no), '[]'));
end $$;

create function fynd.probed(urls text[]) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(coalesce((select jsonb_strip_nulls(to_jsonb(p) - 'id' - 'image') || jsonb_build_object('image', p.image is not null,
      'usable', p.price is not null and p.stock = 'in' or p.before is not null and p.sellers is not null) from fynd.probes p where p.url = u and p.at > now() - interval '2 hours' order by p.at desc limit 1),
    jsonb_build_object('url', u, 'usable', false, 'note', 'Inget svar än'))), '[]') from unnest(urls) u $$;

create function fynd.recheck() returns void language plpgsql set search_path = '' as $$
begin
  perform fynd.call_api('{"action":"check"}');
  delete from fynd.probes where at < now() - interval '3 days';
end $$;

create or replace function fynd.ingest(p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  x jsonb; old fynd.deals; d fynd.deals; q fynd.probes; c fynd.probes; v_shop text; v_ref int; v_kind text;
  today date := (now() at time zone 'Europe/Stockholm')::date;
  v_low int; n_checked int := 0; n_new int := 0; n_cheap int := 0; told int := 0;
  fresh uuid[] := '{}'; noticed uuid[] := '{}'; is_new boolean; errs jsonb := '[]'; fixed jsonb := '[]'; tops text; n_top int;
begin
  for x in select * from jsonb_array_elements(coalesce(p->'deals', '[]')) loop
    begin
      select name into v_shop from fynd.shops where host = fynd.host(x->>'url') and not compare;
      if v_shop is null then raise exception 'Butiken går inte att kontrollera automatiskt. Använd en butik ur shops i fynd.brief().'; end if;
      select * into q from fynd.probes where url = x->>'url' and at > now() - interval '2 hours' order by at desc limit 1;
      if not found then raise exception 'Sidan är inte läst. Kör fynd.probe med adressen först.'; end if;
      if q.stock is distinct from 'in' then raise exception 'Inte i lager enligt butiken (%).', coalesce(q.stock, 'okänt'); end if;
      if q.price is null then raise exception 'Inget säkert pris på sidan. %', coalesce(q.note, ''); end if;
      -- Även jämförelsen läses från en sida. Visar butiken sitt lägsta pris de senaste 30 dagarna går det före ett högre förepris.
      v_kind := x->>'ref_kind'; c := null;
      if v_kind = 'store_before' and q.low30 is not null then v_kind := 'prev_low'; end if;
      if v_kind = 'avg30' then
        select z.* into c from fynd.probes z join fynd.shops s on s.host = fynd.host(z.url) and s.compare where z.url = x->>'source_url' and z.at > now() - interval '2 hours' order by z.at desc limit 1;
        if not found then raise exception 'Jämförelsen är inte läst. Kör fynd.probe med source_url (PriceRunners sida för varan) först.'; end if;
        if c.before is null then raise exception 'PriceRunner visar inget prisfall för varan.'; end if;
        if coalesce(x->>'same_item', '') <> 'true' and not exists (select 1 from jsonb_array_elements(c.sellers) e where abs((e->>'price')::int - q.price) <= 1) then
          raise exception 'Ingen säljare hos PriceRunner har priset % kr. Kontrollera att "%" och "%" är exakt samma vara, och skicka i så fall same_item: true.', q.price, q.name, c.name; end if;
      end if;
      v_ref := case v_kind when 'prev_low' then q.low30 when 'store_before' then q.before when 'avg30' then c.before end;
      if v_ref is null then raise exception 'Sidan visar inget % att jämföra med.', case v_kind when 'prev_low' then 'lägsta pris 30 dagar' when 'store_before' then 'förepris' else 'pris' end; end if;
      if v_ref <= q.price then raise exception 'Ingen rabatt: % kr mot jämförpriset % kr.', q.price, v_ref; end if;
      if (x->>'price')::int <> q.price then fixed := fixed || jsonb_build_object('key', x->>'key', 'sent', (x->>'price')::int, 'page', q.price); end if;
      select * into old from fynd.deals where key = x->>'key' for update;
      is_new := not found;
      select least((x->>'low_price')::int, old.low_price, case when c.level = 'CHEAPEST_EVER' then c.price end,
          case when count(distinct pr.price) > 1 and max(pr.day) - min(pr.day) >= 14 then min(pr.price) end) into v_low
        from fynd.prices pr where pr.deal_id = old.id and pr.day < today;
      insert into fynd.deals as t (key, title, category, tags, store, url, price, ref_price, ref_kind, low_price, low_note,
          stores, stores_plus, condition, verdict, ends_at, source, source_url, confirmed, facts, rating, rating_n, warn, image, stock, checked_at)
      values (x->>'key', x->>'title', x->>'category',
          coalesce((select array_agg(e) from jsonb_array_elements_text(x->'tags') e), '{}'),
          v_shop, x->>'url', q.price, v_ref, v_kind, v_low, coalesce(x->>'low_note', case when c.level = 'CHEAPEST_EVER' then 'enligt PriceRunner' end),
          coalesce(c.offers, substring(x->>'stores' from '\d+')::int), c.offers is null and coalesce(x->>'stores' like '%+%', false),
          case when q.used and coalesce(x->>'condition', 'new') = 'new' then 'bstock' else coalesce(x->>'condition', 'new') end, x->>'verdict', (x->>'ends_at')::timestamptz,
          case when v_kind = 'avg30' then 'PriceRunner' else v_shop end, case when v_kind = 'avg30' then x->>'source_url' else x->>'url' end, true, coalesce(x->'facts', '[]'),
          coalesce(q.rating, (x->>'rating')::numeric), coalesce(q.rating_n, (x->>'rating_n')::int), nullif(x->>'warn', ''), q.image, 'in', q.at)
      on conflict (key) do update set
          title = excluded.title, category = excluded.category, tags = excluded.tags, store = excluded.store, url = excluded.url,
          prev_price = case when t.price <> excluded.price then t.price else t.prev_price end,
          price = excluded.price, ref_price = excluded.ref_price, ref_kind = excluded.ref_kind,
          low_price = excluded.low_price, low_note = coalesce(excluded.low_note, t.low_note),
          stores = coalesce(excluded.stores, t.stores), stores_plus = excluded.stores_plus, condition = excluded.condition,
          verdict = coalesce(excluded.verdict, t.verdict), ends_at = excluded.ends_at,
          source = excluded.source, source_url = excluded.source_url, confirmed = true,
          facts = case when excluded.facts = '[]' and t.store = excluded.store then t.facts else excluded.facts end,
          rating = coalesce(excluded.rating, t.rating), rating_n = coalesce(excluded.rating_n, t.rating_n), warn = excluded.warn,
          image = coalesce(excluded.image, t.image), stock = 'in', checked_at = excluded.checked_at, gone = false, last_seen = now()
      returning * into d;
      d := fynd.rate(d.id);
      insert into fynd.prices values (d.id, today, d.price, d.store)
        on conflict (deal_id, day) do update set price = least(fynd.prices.price, excluded.price), store = excluded.store;
      n_checked := n_checked + 1;
      if is_new then n_new := n_new + 1; fresh := fresh || d.id; end if;
      if not is_new and d.price < old.price then
        n_cheap := n_cheap + 1;
        if d.price <= old.price * 0.95 then fresh := fresh || d.id; end if;
      end if;
      if fynd.tell(d, case when is_new then null else old.price end, x->'watch_ids') then noticed := noticed || d.id; told := told + 1; end if;
    exception when others then
      errs := errs || jsonb_build_object('key', x->>'key', 'error', sqlerrm);
    end;
  end loop;

  update fynd.deals set gone = true
    where key in (select jsonb_array_elements_text(coalesce(p->'gone', '[]')));
  update fynd.watches t set hunted_at = now(), answer = a.value
    from jsonb_each_text(coalesce(p->'watch_answers', '{}')) a where t.id::text = a.key;

  if (select value from fynd.config where key = 'digest') = 'true' then
    select count(*), string_agg(t.line, E'\n' order by t.score desc) filter (where t.rn <= 3) into n_top, tops from (
      select g.score, g.title || ' ' || fynd.kr(g.price) line, row_number() over (order by g.score desc) rn
      from fynd.deals g where g.id = any(fresh) and g.level = 'super' and not g.hidden and not g.id = any(noticed)) t;
    if n_top > 0 then
      insert into fynd.notices (kind, title, body, deal_id) values ('digest',
        case when n_top = 1 then 'Ett nytt toppfynd' else n_top || ' nya toppfynd' end, tops,
        case when n_top = 1 then (select id from fynd.deals where id = any(fresh) and level = 'super' and not hidden and not id = any(noticed) limit 1) end);
      told := told + 1;
    end if;
  end if;

  insert into fynd.scans (summary, sources, checked, added, cheaper)
    values (p->>'summary', coalesce(p->'sources', '[]'), n_checked, n_new, n_cheap);
  delete from fynd.notices where created_at < now() - interval '60 days';
  delete from fynd.devices where status = 'pending' and created_at < now() - interval '2 days';
  delete from fynd.deals where not saved and last_seen < now() - interval '400 days';
  perform fynd.wake();
  return jsonb_build_object('checked', n_checked, 'new', n_new, 'cheaper', n_cheap, 'notices', told, 'price_from_page', fixed, 'errors', errs);
end $$;

create or replace function fynd.rematch(p_watch uuid) returns void language plpgsql set search_path = '' as $$
declare w fynd.watches;
begin
  select * into w from fynd.watches where id = p_watch;
  delete from fynd.matches m using fynd.deals d
    where m.watch_id = p_watch and d.id = m.deal_id
      and not (fynd.fits(w, d) and (w.note is null or m.by_claude));
  if w.note is null then
    insert into fynd.matches (watch_id, deal_id, told_price)
      select w.id, d.id, d.price from fynd.deals d where fynd.live(d) and fynd.fits(w, d)
      on conflict do nothing;
  end if;
end $$;

create or replace function fynd.brief() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'now', to_char(now() at time zone 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI'),
    'shops', (select jsonb_object_agg(host, name) from fynd.shops where not compare),
    'watches', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'title', w.title, 'category', w.category, 'keywords', w.keywords,
        'max_price', w.max_price, 'note', w.note, 'last_hunted', w.hunted_at) order by w.hunted_at nulls first)
      from fynd.watches w where w.active and (w.until is null or w.until >= (now() at time zone 'Europe/Stockholm')::date)), '[]'),
    'recheck', coalesce((select jsonb_agg(to_jsonb(r)) from (
        select d.key, d.title, d.category, d.store, d.price, d.ref_price, d.ref_kind, d.url, d.source_url, d.saved, d.stock, d.checked_at, d.last_seen::date as last_seen, fynd.live(d) as shown,
          (select jsonb_agg(m.watch_id) from fynd.matches m where m.deal_id = d.id) as watch_ids
        from fynd.deals d where not d.gone and not d.hidden and (d.saved or d.last_seen > now() - interval '5 days')
        order by d.saved desc, exists (select 1 from fynd.matches m where m.deal_id = d.id) desc, d.score desc limit 60) r), '[]'),
    'hidden', coalesce((select jsonb_agg(key) from fynd.deals where hidden), '[]'),
    'last_scan', (select to_jsonb(s) from fynd.scans s order by id desc limit 1)) $$;

create or replace function fynd.wake() returns void language plpgsql set search_path = '' as $$
begin
  insert into fynd.notices (kind, title, body, deal_id)
    select 'reminder', 'Påminnelse: ' || d.title, case when d.stock = 'out' then 'Slut hos ' || d.store || ' just nu. Senast ' || fynd.kr(d.price) || '.'
      when not fynd.live(d) then 'Priset är inte bekräftat längre. Senast ' || fynd.kr(d.price) || ' hos ' || d.store || '.'
      else fynd.kr(d.price) || ' hos ' || d.store || ', i lager.' end, d.id
    from fynd.reminders r join fynd.deals d on d.id = r.deal_id where r.sent_at is null and r.at <= now() and not d.hidden;
  update fynd.reminders set sent_at = now() where sent_at is null and at <= now();
  if exists (select 1 from fynd.notices where pushed_at is null and created_at > now() - interval '3 hours')
     and exists (select 1 from fynd.devices where status = 'active' and push_endpoint is not null) then
    perform fynd.call_api('{"action":"push"}');
  end if;
end $$;

revoke all on all functions in schema fynd from public;
