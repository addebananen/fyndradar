-- "180x200" och "180×200" är samma mått.
create or replace function fynd.has_words(hay text, phrases text[]) returns boolean language sql immutable set search_path = '' as $$
  select cardinality(phrases) = 0 or exists (
    select 1 from unnest(phrases) p where p ~ '[[:alnum:]]' and not exists (
      select 1 from (select regexp_replace(t, '^[^[:alnum:]]+|[^[:alnum:]]+$', '', 'g') w from regexp_split_to_table(replace(lower(trim(p)), '×', 'x'), '\s+') t) z
      where w <> '' and replace(lower(hay), '×', 'x') !~ (
        case when w ~ '^\d' then '(^|\D)' when length(w) < 4 and w !~ '\d' then '\m' else '' end
        || regexp_replace(w, '([^[:alnum:]])', '\\\1', 'g') || case when w ~ '\d$' then '(\D|$)' else '' end))) $$;
revoke all on function fynd.has_words(text, text[]) from public;
