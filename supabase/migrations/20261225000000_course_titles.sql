-- Títulos de curso sin la numeración de carpeta del origen ("11. ...").

update public.courses
set title = btrim(regexp_replace(title, '^[[:space:]]*(?:[0-9]{1,3}[[:space:]]*[.):-][[:space:]]+)+', ''))
where title ~ '^[[:space:]]*[0-9]{1,3}[[:space:]]*[.):-][[:space:]]+'
  and btrim(regexp_replace(title, '^[[:space:]]*(?:[0-9]{1,3}[[:space:]]*[.):-][[:space:]]+)+', '')) <> '';
