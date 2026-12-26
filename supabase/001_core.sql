-- Fyndradar: allt ligger i schemat "fynd", skilt från Beyond Self (public).
-- Schemat exponeras inte i Supabase REST-API. Appen når det bara via Edge Function "fynd-api".
-- Ta bort allt: se supabase/999_remove.sql
create schema if not exists fynd;
revoke all on schema fynd from public;

create table fynd.config (key text primary key, value jsonb not null);

create table fynd.devices (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  name text not null default 'Enhet',
  code text not null,
  status text not null default 'pending' check (status in ('pending','active')),
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  push_endpoint text unique, push_p256dh text, push_auth text
);

create table fynd.deals (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  title text not null,
  category text not null,
  tags text[] not null default '{}',
  store text not null,
  url text not null check (url ~ '^https://'),
  price int not null check (price > 0),
  prev_price int,
  ref_price int check (ref_price > 0),
  ref_kind text check (ref_kind in ('avg30','prev_low','store_before')),
  low_price int check (low_price > 0),
  low_note text,
  stores int,
  condition text not null default 'new' check (condition in ('new','bstock','used')),
  verdict text,
  ends_at timestamptz,
  source text,
  source_url text check (source_url is null or source_url ~ '^https://'),
  score int not null default 0,
  level text not null default 'ok',
  saved boolean not null default false,
  hidden boolean not null default false,
  gone boolean not null default false,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create table fynd.prices (
  deal_id uuid not null references fynd.deals on delete cascade,
  day date not null,
  price int not null,
  store text,
  primary key (deal_id, day)
);

create table fynd.watches (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 80),
  category text,
  keywords text[] not null default '{}',
  max_price int check (max_price > 0),
  note text check (length(note) <= 600),
  notify text not null default 'good' check (notify in ('all','good','super','off')),
  active boolean not null default true,
  until date,
  created_at timestamptz not null default now(),
  hunted_at timestamptz,
  answer text,
  check (category is not null or cardinality(keywords) > 0 or note is not null)
);

create table fynd.matches (
  watch_id uuid not null references fynd.watches on delete cascade,
  deal_id uuid not null references fynd.deals on delete cascade,
  at timestamptz not null default now(),
  told_price int,
  by_claude boolean not null default false,
  primary key (watch_id, deal_id)
);
create index matches_deal on fynd.matches (deal_id);

create table fynd.reminders (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid references fynd.deals on delete cascade,
  at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index reminders_deal on fynd.reminders (deal_id);

create table fynd.notices (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('watch','drop','digest','reminder','test')),
  title text not null,
  body text not null,
  deal_id uuid references fynd.deals on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed_at timestamptz
);
create index notices_deal on fynd.notices (deal_id);

create table fynd.scans (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  summary text,
  sources jsonb not null default '[]',
  checked int not null default 0,
  added int not null default 0,
  cheaper int not null default 0
);

do $$ declare t text; begin
  foreach t in array array['config','devices','deals','prices','watches','matches','reminders','notices','scans'] loop
    execute format('alter table fynd.%I enable row level security', t);
  end loop;
end $$;

insert into fynd.config values
  ('digest','true'), ('scan_times','["07:43","17:43"]');

create function fynd.kr(n int) returns text language sql immutable set search_path = '' as
$$ select replace(to_char(n, 'FM999G999G999'), ',', ' ') || ' kr' $$;

-- Betyget är öppet och räknas alltid likadant. Butikens eget "före-pris" väger 60 %, eftersom det ofta är uppblåst.
create function fynd.score(price int, ref int, kind text, low int, stores int) returns int
language sql immutable set search_path = '' as $$
  select least(100, greatest(0, round(
    least(70, greatest(0, 1 - price::numeric / coalesce(ref, price)) * 200) * case when kind = 'store_before' then 0.6 else 1 end
    + case when low is null then 0 when price <= low then 20 when price <= low * 1.03 then 12 else 0 end
    + case when coalesce(stores, 0) >= 3 then 10 else 0 end)))::int $$;

create function fynd.level(score int) returns text language sql immutable set search_path = '' as
$$ select case when score >= 70 then 'super' when score >= 45 then 'good' else 'ok' end $$;

create function fynd.wanted(level text, notify text) returns boolean language sql immutable set search_path = '' as
$$ select case notify when 'all' then true when 'good' then level in ('good','super') when 'super' then level = 'super' else false end $$;

-- "lg c6, sony" = (lg OCH c6) ELLER sony. Korta ord måste börja ett ord, längre får stå mitt i ("elgitarr").
create function fynd.has_words(hay text, phrases text[]) returns boolean language sql immutable set search_path = '' as $$
  select cardinality(phrases) = 0 or exists (
    select 1 from unnest(phrases) p where trim(p) <> '' and not exists (
      select 1 from regexp_split_to_table(lower(trim(p)), '\s+') w
      where case when length(w) >= 4 then position(w in lower(hay)) = 0
                 else lower(hay) !~ ('\m' || regexp_replace(w, '([^[:alnum:]])', '\\\1', 'g')) end)) $$;

create function fynd.fits(w fynd.watches, d fynd.deals) returns boolean language sql stable set search_path = '' as $$
  select w.active and (w.until is null or w.until >= (now() at time zone 'Europe/Stockholm')::date)
    and (w.max_price is null or d.price <= w.max_price)
    and (w.category is null or w.category = d.category)
    and fynd.has_words(d.title || ' ' || array_to_string(d.tags, ' '), w.keywords) $$;

-- Körs när en bevakning sparas: visar det som redan passar, utan att skicka notiser.
-- Har bevakningen en fritextönskan avgör Claude vad som passar, så då matchas inget automatiskt.
create function fynd.rematch(p_watch uuid) returns void language plpgsql set search_path = '' as $$
declare w fynd.watches;
begin
  select * into w from fynd.watches where id = p_watch;
  delete from fynd.matches m using fynd.deals d
    where m.watch_id = p_watch and d.id = m.deal_id
      and not (fynd.fits(w, d) and (w.note is null or m.by_claude));
  if w.note is null then
    insert into fynd.matches (watch_id, deal_id, told_price)
      select w.id, d.id, d.price from fynd.deals d
      where not d.gone and d.last_seen > now() - interval '4 days' and fynd.fits(w, d)
      on conflict do nothing;
  end if;
end $$;

create function fynd.wake() returns void language sql set search_path = '' as $$ select $$; -- ersätts i 002

-- Claude skickar in en hel sökrunda här.
create function fynd.ingest(p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  x jsonb; old fynd.deals; d fynd.deals; w fynd.watches; m fynd.matches;
  today date := (now() at time zone 'Europe/Stockholm')::date;
  v_price int; v_low int; n_checked int := 0; n_new int := 0; n_cheap int := 0; told int := 0;
  fresh uuid[] := '{}'; noticed uuid[] := '{}'; is_new boolean; errs jsonb := '[]'; tops text; n_top int;
begin
  for x in select * from jsonb_array_elements(coalesce(p->'deals', '[]')) loop
    begin
      v_price := (x->>'price')::int;
      select * into old from fynd.deals where key = x->>'key' for update;
      is_new := not found;
      select least((x->>'low_price')::int, old.low_price, min(pr.price)) into v_low
        from fynd.prices pr where pr.deal_id = old.id and pr.day < today;
      insert into fynd.deals as t (key, title, category, tags, store, url, price, ref_price, ref_kind, low_price, low_note,
          stores, condition, verdict, ends_at, source, source_url)
      values (x->>'key', x->>'title', x->>'category',
          coalesce((select array_agg(e) from jsonb_array_elements_text(x->'tags') e), '{}'),
          x->>'store', x->>'url', v_price, (x->>'ref_price')::int, x->>'ref_kind', v_low, x->>'low_note',
          (x->>'stores')::int, coalesce(x->>'condition', 'new'), x->>'verdict', (x->>'ends_at')::timestamptz,
          x->>'source', x->>'source_url')
      on conflict (key) do update set
          title = excluded.title, category = excluded.category, tags = excluded.tags, store = excluded.store, url = excluded.url,
          prev_price = case when t.price <> excluded.price then t.price else t.prev_price end,
          price = excluded.price, ref_price = coalesce(excluded.ref_price, t.ref_price), ref_kind = coalesce(excluded.ref_kind, t.ref_kind),
          low_price = excluded.low_price, low_note = coalesce(excluded.low_note, t.low_note),
          stores = coalesce(excluded.stores, t.stores), condition = excluded.condition,
          verdict = coalesce(excluded.verdict, t.verdict), ends_at = excluded.ends_at,
          source = excluded.source, source_url = excluded.source_url, gone = false, last_seen = now()
      returning * into d;
      update fynd.deals set score = fynd.score(d.price, d.ref_price, d.ref_kind, d.low_price, d.stores),
          level = fynd.level(fynd.score(d.price, d.ref_price, d.ref_kind, d.low_price, d.stores))
        where id = d.id returning * into d;
      insert into fynd.prices values (d.id, today, d.price, d.store)
        on conflict (deal_id, day) do update set price = least(fynd.prices.price, excluded.price), store = excluded.store;
      n_checked := n_checked + 1;
      if is_new then n_new := n_new + 1; fresh := fresh || d.id; end if;
      if not is_new and d.price < old.price then
        n_cheap := n_cheap + 1;
        if d.price <= old.price * 0.95 then fresh := fresh || d.id; end if;
        if d.saved and d.price <= old.price * 0.99 then
          insert into fynd.notices (kind, title, body, deal_id) values ('drop', d.title || ' har blivit billigare',
            'Nu ' || fynd.kr(d.price) || ' hos ' || d.store || '. Det var ' || fynd.kr(old.price) || '.', d.id);
          noticed := noticed || d.id; told := told + 1;
        end if;
      end if;
      for w in select * from fynd.watches where active order by created_at loop
        if fynd.fits(w, d) and (w.note is null or coalesce(x->'watch_ids', '[]') ? w.id::text) or
           (coalesce(x->'watch_ids', '[]') ? w.id::text and (w.max_price is null or d.price <= w.max_price)) then
          select * into m from fynd.matches where watch_id = w.id and deal_id = d.id;
          if not found or (m.told_price is null or d.price <= m.told_price * 0.98) then
            insert into fynd.matches as mm (watch_id, deal_id, told_price, by_claude)
              values (w.id, d.id, case when fynd.wanted(d.level, w.notify) then d.price end, coalesce(x->'watch_ids', '[]') ? w.id::text)
              on conflict (watch_id, deal_id) do update set at = now(), told_price = coalesce(excluded.told_price, mm.told_price);
            if fynd.wanted(d.level, w.notify) and not d.hidden and not d.id = any(noticed) then
              insert into fynd.notices (kind, title, body, deal_id) values ('watch', d.title || ' för ' || fynd.kr(d.price),
                case when d.ref_price > d.price then round(100 * (1 - d.price::numeric / d.ref_price)) || ' % billigare än ' ||
                  case d.ref_kind when 'avg30' then 'snittet senaste månaden' when 'prev_low' then 'tidigare lägsta pris' else 'butikens förra pris' end || '. ' else '' end
                || d.store || '. Bevakning: ' || w.title || '.', d.id);
              noticed := noticed || d.id; told := told + 1;
            end if;
          end if;
        else
          delete from fynd.matches where watch_id = w.id and deal_id = d.id;
        end if;
      end loop;
    exception when others then
      errs := errs || jsonb_build_object('key', x->>'key', 'error', sqlerrm);
    end;
  end loop;

  update fynd.deals set gone = true
    where key in (select jsonb_array_elements_text(coalesce(p->'gone', '[]')));
  update fynd.watches t set hunted_at = now(), answer = a.value
    from jsonb_each_text(coalesce(p->'watch_answers', '{}')) a where t.id::text = a.key;

  if (select value from fynd.config where key = 'digest') = 'true' then
    select count(*), string_agg(t.line, ', ' order by t.score desc) filter (where t.rn <= 3) into n_top, tops from (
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
  return jsonb_build_object('checked', n_checked, 'new', n_new, 'cheaper', n_cheap, 'notices', told, 'errors', errs);
end $$;

-- Det Claude läser i början av varje sökrunda.
create function fynd.brief() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'now', to_char(now() at time zone 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI'),
    'watches', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'title', w.title, 'category', w.category, 'keywords', w.keywords,
        'max_price', w.max_price, 'note', w.note, 'last_hunted', w.hunted_at) order by w.hunted_at nulls first)
      from fynd.watches w where w.active and (w.until is null or w.until >= (now() at time zone 'Europe/Stockholm')::date)), '[]'),
    'recheck', coalesce((select jsonb_agg(to_jsonb(r)) from (
        select d.key, d.title, d.category, d.store, d.price, d.url, d.source_url, d.saved, d.last_seen::date as last_seen
        from fynd.deals d where not d.gone and (d.saved or exists (select 1 from fynd.matches m where m.deal_id = d.id)
          or d.last_seen > now() - interval '4 days')
        order by d.saved desc, exists (select 1 from fynd.matches m where m.deal_id = d.id) desc, d.score desc limit 40) r), '[]'),
    'hidden', coalesce((select jsonb_agg(key) from fynd.deals where hidden), '[]'),
    'last_scan', (select to_jsonb(s) from fynd.scans s order by id desc limit 1)) $$;

revoke all on all functions in schema fynd from public;
