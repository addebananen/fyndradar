-- Roboten: strax före varje sökrunda läser servern butikernas reasidor och sedan varje varas egen sida.
-- Claude slipper leta och skriva av priser. fynd.finds() ger varor som redan är kontrollerade: i lager, med riktig rabatt.
alter table fynd.shops add column item_re text; -- så ser en varas adress ut hos butiken
create table fynd.lists (url text primary key, area text not null default '', added timestamptz not null default now());
alter table fynd.lists enable row level security;

-- steg 0 läser listorna. Varje senare anrop läser nästa omgång varor, högst 22 per butik.
create function fynd.hunt(step int) returns int language plpgsql set search_path = '' as $$
declare b text[]; n int := 0;
begin
  for b in
    with todo as (
      select l.url, 0 as pos from fynd.lists l join fynd.shops s on s.host = fynd.host(l.url) where step = 0
      union all
      select url, pos from (
        select x.url, x.pos, row_number() over (partition by fynd.host(x.url) order by x.pos, x.url) rn from (
          select i.value->>'url' as url, min(i.ordinality)::int as pos
          from (select distinct on (p.url) p.* from fynd.probes p join fynd.lists l on l.url = p.url where p.at > now() - interval '3 hours' and p.items is not null order by p.url, p.id desc) q,
            jsonb_array_elements(q.items) with ordinality i
          where step > 0 group by 1) x
        join fynd.shops s on s.host = fynd.host(x.url) and x.url ~ s.item_re
        where not exists (select 1 from fynd.probes p where p.url = x.url and p.at > now() - interval '6 hours')
          and not exists (select 1 from fynd.deals d where d.url = x.url and (d.hidden or fynd.live(d)))) y where rn <= 22),
    numbered as (select url, row_number() over (order by pos, url) - 1 as k from todo)
    select array_agg(url) from numbered group by k / 40
  loop
    n := n + cardinality(b); perform fynd.probe(b);
  end loop;
  return n;
end $$;

-- Kontrollerade varor som inte är fynd än. Bäst först, blandat mellan butiker.
create function fynd.finds(per_shop int default 14, min_pct int default 15) returns table (url text, name text, price int, ref int, ref_kind text, pct numeric, rating numeric, about text)
language sql stable set search_path = '' as $$
  select z.url, z.name, z.price, z.ref, z.ref_kind, z.pct, z.rating, z.about from (
    select q.url, q.name, q.price, r.ref, r.kind as ref_kind, round(100 * (1 - q.price::numeric / r.ref), 1) as pct, q.rating, left(q.descr, 160) as about,
      row_number() over (partition by fynd.host(q.url) order by fynd.score(q.price, r.ref, r.kind, null, null) desc, q.price desc) as rn
    from (select distinct on (p.url) p.* from fynd.probes p join fynd.shops s on s.host = fynd.host(p.url) and not s.compare where p.at > now() - interval '110 minutes' order by p.url, p.id desc) q
    cross join lateral (select coalesce(q.low30, q.before) as ref, case when q.low30 is not null then 'prev_low' else 'store_before' end as kind) r
    where q.stock = 'in' and q.price is not null and r.ref > q.price
      and not exists (select 1 from fynd.deals d where d.url = q.url and (d.hidden or fynd.live(d)))) z
  where z.rn <= per_shop and z.pct >= min_pct order by z.rn, z.pct desc $$;

revoke all on function fynd.hunt(int), fynd.finds(int, int) from public;
