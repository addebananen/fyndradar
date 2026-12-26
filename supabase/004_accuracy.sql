-- Efter första granskningen: siffrorna ska aldrig säga mer än vi vet.
-- * oförändrat pris ger inte längre poäng som "lägsta pris" dagen efter
-- * bara priser som är kontrollerade på produktsidan kan bli toppfynd
-- * "9+ butiker" sparas som minst nio, inte exakt nio
-- * önskningar i fritext behåller sina träffar mellan rundorna
alter table fynd.deals add column stores_plus boolean not null default false;

-- Ord med siffror ("xm5", "55") och ord på minst fyra tecken får stå mitt i. Skiljetecken i början och slutet av ord räknas inte.
create or replace function fynd.has_words(hay text, phrases text[]) returns boolean language sql immutable set search_path = '' as $$
  select cardinality(phrases) = 0 or exists (
    select 1 from unnest(phrases) p where p ~ '[[:alnum:]]' and not exists (
      select 1 from (select regexp_replace(t, '^[^[:alnum:]]+|[^[:alnum:]]+$', '', 'g') w from regexp_split_to_table(lower(trim(p)), '\s+') t) z
      where w <> '' and case when length(w) >= 4 or w ~ '\d' then position(w in lower(hay)) = 0
                 else lower(hay) !~ ('\m' || regexp_replace(w, '([^[:alnum:]])', '\\\1', 'g')) end)) $$;

create or replace function fynd.ingest(p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  x jsonb; old fynd.deals; d fynd.deals; w fynd.watches; m fynd.matches;
  today date := (now() at time zone 'Europe/Stockholm')::date;
  v_price int; v_low int; v_score int; v_ids jsonb; v_match boolean; n_checked int := 0; n_new int := 0; n_cheap int := 0; told int := 0;
  fresh uuid[] := '{}'; noticed uuid[] := '{}'; is_new boolean; errs jsonb := '[]'; tops text; n_top int;
begin
  for x in select * from jsonb_array_elements(coalesce(p->'deals', '[]')) loop
    begin
      v_price := (x->>'price')::int;
      select * into old from fynd.deals where key = x->>'key' for update;
      is_new := not found;
      -- Egen historik räknas som lägstapris först efter två veckor och minst en verklig prisändring.
      -- Annars skulle varje oförändrat pris se ut som "det lägsta någonsin" dagen efter.
      select least((x->>'low_price')::int, old.low_price,
          case when count(distinct pr.price) > 1 and max(pr.day) - min(pr.day) >= 14 then min(pr.price) end) into v_low
        from fynd.prices pr where pr.deal_id = old.id and pr.day < today;
      insert into fynd.deals as t (key, title, category, tags, store, url, price, ref_price, ref_kind, low_price, low_note,
          stores, stores_plus, condition, verdict, ends_at, source, source_url, confirmed, facts, rating, rating_n, warn)
      values (x->>'key', x->>'title', x->>'category',
          coalesce((select array_agg(e) from jsonb_array_elements_text(x->'tags') e), '{}'),
          x->>'store', x->>'url', v_price, (x->>'ref_price')::int, x->>'ref_kind', v_low, x->>'low_note',
          substring(x->>'stores' from '\d+')::int, coalesce(x->>'stores' like '%+%', false), coalesce(x->>'condition', 'new'), x->>'verdict', (x->>'ends_at')::timestamptz,
          x->>'source', x->>'source_url', coalesce((x->>'confirmed')::boolean, false), coalesce(x->'facts', '[]'),
          (x->>'rating')::numeric, (x->>'rating_n')::int, nullif(x->>'warn', ''))
      on conflict (key) do update set
          title = excluded.title, category = excluded.category, tags = excluded.tags, store = excluded.store, url = excluded.url,
          prev_price = case when t.price <> excluded.price then t.price else t.prev_price end,
          price = excluded.price, ref_price = coalesce(excluded.ref_price, t.ref_price), ref_kind = coalesce(excluded.ref_kind, t.ref_kind),
          low_price = excluded.low_price, low_note = coalesce(excluded.low_note, t.low_note),
          stores = coalesce(excluded.stores, t.stores), stores_plus = excluded.stores_plus, condition = excluded.condition,
          verdict = coalesce(excluded.verdict, t.verdict), ends_at = excluded.ends_at,
          source = excluded.source, source_url = excluded.source_url, confirmed = excluded.confirmed,
          facts = case when excluded.facts = '[]' then t.facts else excluded.facts end,
          rating = coalesce(excluded.rating, t.rating), rating_n = coalesce(excluded.rating_n, t.rating_n), warn = excluded.warn, gone = false, last_seen = now()
      returning * into d;
      v_score := fynd.score(d.price, d.ref_price, d.ref_kind, d.low_price, d.stores);
      if d.warn is not null or not d.confirmed then v_score := least(v_score, 64); end if;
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
        select * into m from fynd.matches where watch_id = w.id and deal_id = d.id;
        v_match := found;
        v_ids := x->'watch_ids';
        -- Claude avgör för önskningar i fritext. Skickas inga watch_ids med gäller Claudes tidigare val.
        if (w.max_price is null or d.price <= w.max_price) and (w.until is null or w.until >= today)
           and (case when v_ids ? w.id::text then true when w.note is not null then v_ids is null and v_match and m.by_claude else fynd.fits(w, d) end) then
          if not v_match or (m.told_price is null or d.price <= m.told_price * 0.98) then
            insert into fynd.matches as mm (watch_id, deal_id, told_price, by_claude)
              values (w.id, d.id, case when fynd.wanted(d.level, w.notify) then d.price end, coalesce(v_ids ? w.id::text, false))
              on conflict (watch_id, deal_id) do update set at = now(), told_price = coalesce(excluded.told_price, mm.told_price);
            if fynd.wanted(d.level, w.notify) and not d.hidden and not d.id = any(noticed) then
              insert into fynd.notices (kind, title, body, deal_id) values ('watch', d.title || ' för ' || fynd.kr(d.price),
                case when d.warn is not null then 'Osäkert pris, kontrollera själv. ' else '' end
                || case when d.ref_price > d.price then replace(to_char(round(100 * (1 - d.price::numeric / d.ref_price), 1), 'FM990.0'), '.', ',') || chr(160) || '% under jämförpriset, ' else '' end
                || d.score || ' poäng. '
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

-- recheck berättar nu också vilka bevakningar fyndet hör till
create or replace function fynd.brief() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'now', to_char(now() at time zone 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI'),
    'watches', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'title', w.title, 'category', w.category, 'keywords', w.keywords,
        'max_price', w.max_price, 'note', w.note, 'last_hunted', w.hunted_at) order by w.hunted_at nulls first)
      from fynd.watches w where w.active and (w.until is null or w.until >= (now() at time zone 'Europe/Stockholm')::date)), '[]'),
    'recheck', coalesce((select jsonb_agg(to_jsonb(r)) from (
        select d.key, d.title, d.category, d.store, d.price, d.url, d.source_url, d.saved, d.last_seen::date as last_seen,
          (select jsonb_agg(m.watch_id) from fynd.matches m where m.deal_id = d.id) as watch_ids
        from fynd.deals d where not d.gone and (d.saved or exists (select 1 from fynd.matches m where m.deal_id = d.id)
          or d.last_seen > now() - interval '4 days')
        order by d.saved desc, exists (select 1 from fynd.matches m where m.deal_id = d.id) desc, d.score desc limit 40) r), '[]'),
    'hidden', coalesce((select jsonb_agg(key) from fynd.deals where hidden), '[]'),
    'last_scan', (select to_jsonb(s) from fynd.scans s order by id desc limit 1)) $$;

revoke all on all functions in schema fynd from public;
