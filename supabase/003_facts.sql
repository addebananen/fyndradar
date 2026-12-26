-- Fler fakta per fynd, och strängare betyg:
-- * butikens uppgivna 30-dagarslägsta väger 80 % (kedjor med ständig rea ska inte få toppbetyg av sig själva)
-- * rabattens poäng följer en mjuk kurva: 10 % ger 27, 25 % ger 46, 50 % ger 70, så att 42 % och 38 % går att skilja åt
-- * toppfynd från 65 poäng, bra pris från 40
-- * ett pris med varning kan aldrig bli toppfynd (högst 64 poäng)
alter table fynd.deals
  add column confirmed boolean not null default false,
  add column facts jsonb not null default '[]' check (jsonb_typeof(facts) = 'array'),
  add column rating numeric(2,1) check (rating between 0 and 5),
  add column rating_n int,
  add column warn text;

create or replace function fynd.score(price int, ref int, kind text, low int, stores int) returns int
language sql immutable set search_path = '' as $$
  select least(100, greatest(0, round(
    70 * power(least(1, greatest(0, 1 - price::numeric / coalesce(ref, price)) / 0.5), 0.6) * case kind when 'store_before' then 0.6 when 'prev_low' then 0.8 else 1 end
    + case when low is null then 0 when price <= low then 20 when price <= low * 1.03 then 12 else 0 end
    + case when coalesce(stores, 0) >= 3 then 10 else 0 end)))::int $$;

create or replace function fynd.level(score int) returns text language sql immutable set search_path = '' as
$$ select case when score >= 65 then 'super' when score >= 40 then 'good' else 'ok' end $$;

-- Hårda mellanslag, så att "15 999 kr" aldrig bryts över två rader.
create or replace function fynd.kr(n int) returns text language sql immutable set search_path = '' as
$$ select replace(to_char(n, 'FM999G999G999'), ',', chr(160)) || chr(160) || 'kr' $$;

create or replace function fynd.ingest(p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  x jsonb; old fynd.deals; d fynd.deals; w fynd.watches; m fynd.matches;
  today date := (now() at time zone 'Europe/Stockholm')::date;
  v_price int; v_low int; v_score int; n_checked int := 0; n_new int := 0; n_cheap int := 0; told int := 0;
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
          stores, condition, verdict, ends_at, source, source_url, confirmed, facts, rating, rating_n, warn)
      values (x->>'key', x->>'title', x->>'category',
          coalesce((select array_agg(e) from jsonb_array_elements_text(x->'tags') e), '{}'),
          x->>'store', x->>'url', v_price, (x->>'ref_price')::int, x->>'ref_kind', v_low, x->>'low_note',
          (x->>'stores')::int, coalesce(x->>'condition', 'new'), x->>'verdict', (x->>'ends_at')::timestamptz,
          x->>'source', x->>'source_url', coalesce((x->>'confirmed')::boolean, false), coalesce(x->'facts', '[]'),
          (x->>'rating')::numeric, (x->>'rating_n')::int, nullif(x->>'warn', ''))
      on conflict (key) do update set
          title = excluded.title, category = excluded.category, tags = excluded.tags, store = excluded.store, url = excluded.url,
          prev_price = case when t.price <> excluded.price then t.price else t.prev_price end,
          price = excluded.price, ref_price = coalesce(excluded.ref_price, t.ref_price), ref_kind = coalesce(excluded.ref_kind, t.ref_kind),
          low_price = excluded.low_price, low_note = coalesce(excluded.low_note, t.low_note),
          stores = coalesce(excluded.stores, t.stores), condition = excluded.condition,
          verdict = coalesce(excluded.verdict, t.verdict), ends_at = excluded.ends_at,
          source = excluded.source, source_url = excluded.source_url, confirmed = excluded.confirmed,
          facts = case when excluded.facts = '[]' then t.facts else excluded.facts end,
          rating = coalesce(excluded.rating, t.rating), rating_n = coalesce(excluded.rating_n, t.rating_n), warn = excluded.warn, gone = false, last_seen = now()
      returning * into d;
      v_score := fynd.score(d.price, d.ref_price, d.ref_kind, d.low_price, d.stores);
      if d.warn is not null then v_score := least(v_score, 64); end if;
      update fynd.deals set score = v_score, level = fynd.level(v_score) where id = d.id returning * into d;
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
  return jsonb_build_object('checked', n_checked, 'new', n_new, 'cheaper', n_cheap, 'notices', told, 'errors', errs);
end $$;
revoke all on all functions in schema fynd from public;
