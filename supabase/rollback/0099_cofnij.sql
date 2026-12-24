-- Cofa 0099 (siedem zdań bez słowa „bon” i domyślne teksty forum bez zdrowia). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0099_cofnij.
-- Wracają tylko dawne zdania. Danych nie dotyka. Kolejność cofania: najpierw 0099, potem 0098, na końcu 0097.
create or replace function pg_temp.cofnij_0099(p_fn regprocedure, p_now text, p_before text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  if (length(d) - length(replace(d, p_now, ''))) / length(p_now) <> 1 then raise exception 'Funkcja % wygląda inaczej niż po 0099. Nic nie zmieniono.', p_fn; end if;
  execute replace(d, p_now, p_before);
end $f$;
select pg_temp.cofnij_0099('client_flags_tell()', 'a opłacone karnety pozostają ważne.', 'a opłacone bony i karnety pozostają ważne.');
select pg_temp.cofnij_0099('forum_tell_author()', 'a rezerwacje i karnety działają jak dotąd.', 'a rezerwacje, bony i karnety działają jak dotąd.');
select pg_temp.cofnij_0099('package_part_choice()', 'a opłaconą rozliczymy.', 'a opłaconą, na przykład bonem, rozliczymy.');
select pg_temp.cofnij_0099('desk_not_own(uuid[])', 'Swoje wizyty i karnety załatw z właścicielem.', 'Swoje wizyty, bony i karnety załatw z właścicielem.');
select pg_temp.cofnij_0099('admin_edit_massage(uuid, jsonb)', 'Ta wizyta jest z promocji albo jest opłacona z góry.', 'Ta wizyta jest z promocji albo z bonu na usługę.');
select pg_temp.cofnij_0099('admin_refund_begin(uuid, numeric)', 'Najpierw anuluj zakup, którego dotyczy ta wpłata.', 'Najpierw anuluj bon albo karnet.');
select pg_temp.cofnij_0099('confirm_early_use(uuid)', 'Nie ma takiego opłaconego zakupu na Twoim koncie.', 'Nie ma takiego opłaconego bonu ani karnetu na Twoim koncie.');
select pg_temp.cofnij_0099('forum_defaults()', '• Nie pisz o zdrowiu, swoim ani cudzym. Po poradę idź do lekarza.', '• Pytania o zdrowie: dzielimy się doświadczeniem, ale to nie porada lekarska.');
select pg_temp.cofnij_0099('forum_defaults()', $x$'name', 'Bezpieczne saunowanie', 'description', 'Czas, temperatura, schładzanie i odpoczynek'$x$, $x$'name', 'Saunowanie a zdrowie', 'description', 'Odporność, regeneracja, przeciwwskazania'$x$);
