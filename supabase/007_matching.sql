-- Bevakningar ska träffa rätt vara: "65" får inte hittas inuti "165 hz", och "80" inte inuti "180".
create or replace function fynd.has_words(hay text, phrases text[]) returns boolean language sql immutable set search_path = '' as $$
  select cardinality(phrases) = 0 or exists (
    select 1 from unnest(phrases) p where p ~ '[[:alnum:]]' and not exists (
      select 1 from (select regexp_replace(t, '^[^[:alnum:]]+|[^[:alnum:]]+$', '', 'g') w from regexp_split_to_table(lower(trim(p)), '\s+') t) z
      where w <> '' and lower(hay) !~ (
        case when w ~ '^\d' then '(^|\D)' when length(w) < 4 and w !~ '\d' then '\m' else '' end
        || regexp_replace(w, '([^[:alnum:]])', '\\\1', 'g') || case when w ~ '\d$' then '(\D|$)' else '' end))) $$;

-- PriceRunner är ingen butik. Vet vi inte vilken butik som är billigast nämns ingen i notisen.
create or replace function fynd.clean_notice() returns trigger language plpgsql set search_path = '' as $$
begin
  new.body := replace(replace(new.body, ' hos PriceRunner', ''), 'PriceRunner. ', '');
  return new;
end $$;
create or replace trigger clean_notice before insert on fynd.notices for each row execute function fynd.clean_notice();
revoke all on function fynd.has_words(text, text[]), fynd.clean_notice() from public;
