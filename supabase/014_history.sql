-- Prishistorik: ett fynd räknas bara fullt ut när det går att bevisa att priset har sänkts.
-- avg30 PriceRunners 30 dagar, prev_low butikens lagstadgade lägsta pris 30 dagar, own appens egna mätningar.
-- store_before butikens förepris och rrp leverantörens rekommenderade pris är inga bevis, och kan aldrig ge mer än "Okej pris".
create table fynd.history (url text not null, day date not null, price int not null check (price > 0), primary key (url, day));
alter table fynd.history enable row level security;
insert into fynd.history select url, (at at time zone 'Europe/Stockholm')::date, min(price) from fynd.probes where price is not null and (stock = 'in' or sellers is not null) group by 1, 2 on conflict do nothing;

alter table fynd.probes add column basis text check (basis = 'rrp');
alter table fynd.deals add column flat boolean not null default false; -- samma pris i minst en månad, alltså ingen rea
alter table fynd.deals drop constraint deals_ref_kind_check;
alter table fynd.deals add constraint deals_ref_kind_check check (ref_kind in ('avg30','prev_low','own','store_before','rrp'));

-- Vad varan har kostat före i dag, enligt appens egna mätningar.
create function fynd.past(u text) returns table (days int, low int, low30 int, high30 int) language sql stable set search_path = '' as $$
  with t as (select (now() at time zone 'Europe/Stockholm')::date as d)
  select t.d - min(h.day), min(h.price), min(h.price) filter (where h.day >= t.d - 30), max(h.price) filter (where h.day >= t.d - 30)
    from t left join fynd.history h on h.url = u and h.day < t.d and h.day >= t.d - 400 group by t.d $$;

create or replace function fynd.score(price int, ref int, kind text, low int, stores int) returns int
language sql immutable set search_path = '' as $$
  select least(100, greatest(0, round(
    70 * power(least(1, greatest(0, 1 - price::numeric / coalesce(ref, price)) / 0.5), 0.6) * case kind when 'rrp' then 0.35 when 'store_before' then 0.5 when 'prev_low' then 0.9 else 1 end
    + case when low is null then 0 when price <= low then 20 when price <= low * 1.03 then 12 else 0 end
    + case when coalesce(stores, 0) >= 3 then 10 else 0 end)))::int $$;

create or replace function fynd.live(d fynd.deals) returns boolean language sql stable set search_path = '' as $$
  select not d.gone and not d.flat and d.stock = 'in' and coalesce(d.checked_at > now() - interval '4 hours', false)
    and d.last_seen > now() - interval '5 days' and (d.ref_price is null or d.price < d.ref_price) $$;

create or replace function fynd.rate(p_id uuid) returns fynd.deals language plpgsql set search_path = '' as $$
declare d fynd.deals; h record; s int; v_kind text; v_ref int; v_low int; v_note text;
begin
  select * into d from fynd.deals where id = p_id;
  select * into h from fynd.past(d.url);
  v_kind := d.ref_kind; v_ref := d.ref_price; v_low := d.low_price; v_note := d.low_note;
  -- Efter två veckor vet appen själv vad varan brukar kosta.
  if h.days >= 14 and (v_low is null or v_note = 'enligt appens egna mätningar' or h.low < v_low) then v_low := h.low; v_note := 'enligt appens egna mätningar'; end if;
  -- Efter en månad behövs inte butikens ord: då räknas det lägsta priset appen själv har sett.
  if h.days >= 30 and v_kind in ('store_before', 'rrp', 'own') and h.low30 > d.price then v_kind := 'own'; v_ref := h.low30; end if;
  s := fynd.score(d.price, v_ref, v_kind, v_low, d.stores);
  if d.warn is not null then s := least(s, 64); end if;
  if v_kind in ('store_before', 'rrp') then s := least(s, 39); end if;
  update fynd.deals set ref_kind = v_kind, ref_price = v_ref, low_price = v_low, low_note = v_note, flat = coalesce(h.days >= 30 and h.high30 <= d.price, false),
    score = s, level = fynd.level(s) where id = p_id returning * into d;
  return d;
end $$;

create or replace function fynd.put_probe(p jsonb) returns void language plpgsql set search_path = '' as $$
declare q fynd.probes; d fynd.deals; was int; seen boolean; today date := (now() at time zone 'Europe/Stockholm')::date;
begin
  insert into fynd.probes (url, status, name, price, before, basis, low30, stock, image, descr, rating, rating_n, used, note, level, offers, sellers, items)
    values (p->>'url', (p->>'status')::int, p->>'name', (p->>'price')::int, (p->>'before')::int, p->>'basis', (p->>'low30')::int, p->>'stock',
      case when p->>'image' ~ '^https://' then p->>'image' end, p->>'descr', (p->>'rating')::numeric, (p->>'rating_n')::int, coalesce((p->>'used')::boolean, false), p->>'note', p->>'level', (p->>'offers')::int, p->'sellers', p->'items') returning * into q;
  -- Egen prishistorik för varje vara roboten läser, även sådana som inte är fynd än.
  if q.price is not null and (q.stock = 'in' or q.sellers is not null) then
    insert into fynd.history values (q.url, today, q.price) on conflict (url, day) do update set price = least(fynd.history.price, excluded.price);
  end if;
  for d in select * from fynd.deals where url = q.url for update loop
    if q.status in (404, 410) or q.stock = 'out' then
      update fynd.deals set stock = 'out', checked_at = now() where id = d.id;
    elsif q.price is not null and q.stock = 'in' then
      was := d.price; seen := fynd.live(d);
      update fynd.deals set price = q.price, prev_price = case when price <> q.price then price else prev_price end, stock = 'in', checked_at = now(),
        ref_kind = case when ref_kind in ('store_before', 'prev_low', 'rrp') then case when q.low30 is not null then 'prev_low' when q.before is not null then coalesce(q.basis, 'store_before') else ref_kind end else ref_kind end,
        ref_price = case when ref_kind in ('store_before', 'prev_low', 'rrp') then coalesce(q.low30, q.before, ref_price) else ref_price end,
        image = coalesce(q.image, image), rating = coalesce(q.rating, rating), rating_n = coalesce(q.rating_n, rating_n) where id = d.id;
      d := fynd.rate(d.id);
      insert into fynd.prices values (d.id, today, d.price, d.store) on conflict (deal_id, day) do update set price = least(fynd.prices.price, excluded.price);
      if fynd.live(d) and (d.price < was or not seen) then perform fynd.tell(d, was, null); end if;
    end if; -- gick sidan inte att läsa rörs inget: fyndet faller bort av sig självt efter fyra timmar
  end loop;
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
      if v_kind in ('store_before', 'rrp', 'own') then v_kind := case when q.low30 is not null then 'prev_low' else coalesce(q.basis, 'store_before') end; end if;
      if v_kind = 'avg30' then
        select z.* into c from fynd.probes z join fynd.shops s on s.host = fynd.host(z.url) and s.compare where z.url = x->>'source_url' and z.at > now() - interval '2 hours' order by z.at desc limit 1;
        if not found then raise exception 'Jämförelsen är inte läst. Kör fynd.probe med source_url (PriceRunners sida för varan) först.'; end if;
        if c.before is null then raise exception 'PriceRunner visar inget prisfall för varan.'; end if;
        if coalesce(x->>'same_item', '') <> 'true' and not exists (select 1 from jsonb_array_elements(c.sellers) e where abs((e->>'price')::int - q.price) <= 1) then
          raise exception 'Ingen säljare hos PriceRunner har priset % kr. Kontrollera att "%" och "%" är exakt samma vara, och skicka i så fall same_item: true.', q.price, q.name, c.name; end if;
      end if;
      v_ref := case v_kind when 'prev_low' then q.low30 when 'store_before' then q.before when 'rrp' then q.before when 'avg30' then c.before end;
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

create or replace function fynd.finds(per_shop int default 14, min_pct int default 15) returns table (url text, name text, price int, ref int, ref_kind text, pct numeric, rating numeric, about text)
language sql stable set search_path = '' as $$
  select z.url, z.name, z.price, z.ref, z.ref_kind, z.pct, z.rating, z.about from (
    select q.url, q.name, q.price, r.ref, r.kind as ref_kind, round(100 * (1 - q.price::numeric / r.ref), 1) as pct, q.rating, left(q.descr, 160) as about,
      row_number() over (partition by fynd.host(q.url) order by fynd.score(q.price, r.ref, r.kind, null, null) desc, q.price desc) as rn
    from (select distinct on (p.url) p.* from fynd.probes p join fynd.shops s on s.host = fynd.host(p.url) and not s.compare where p.at > now() - interval '110 minutes' order by p.url, p.id desc) q
    cross join lateral (select coalesce(q.low30, q.before) as ref, case when q.low30 is not null then 'prev_low' else coalesce(q.basis, 'store_before') end as kind) r
    where q.stock = 'in' and q.price is not null and r.ref > q.price
      and not exists (select 1 from fynd.deals d where d.url = q.url and (d.hidden or fynd.live(d)))) z
  where z.rn <= per_shop and z.pct >= min_pct order by z.rn, z.pct desc $$;

revoke all on function fynd.past(text) from public;
