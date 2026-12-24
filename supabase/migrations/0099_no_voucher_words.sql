-- The app no longer sells or mentions vouchers (user, 24.12.2026), but seven sentences written by the database still did.
-- Why: people who never had a voucher see them, e.g. when they get blocked on the forum or when the reception opens their own visit.
-- What: only the wording of seven functions changes. Rules, grants, tables, voucher functions and saved vouchers stay, so vouchers can come back.
-- Not changed on purpose: sentences that only reach somebody who has a voucher or points in the old app (1.1.0). They are listed in the test.
-- Needs 0097 and 0098 first (same order as the files). Undo: supabase/rollback/0099_cofnij.sql. Test: supabase/tests/no_voucher_words.sql.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;

-- 1. Client blocked by the owner or by missed visits (push)
select pg_temp.patch('client_flags_tell()', 'a opłacone bony i karnety pozostają ważne.', 'a opłacone karnety pozostają ważne.');
-- 2. Author blocked on the forum (push)
select pg_temp.patch('forum_tell_author()', 'a rezerwacje, bony i karnety działają jak dotąd.', 'a rezerwacje i karnety działają jak dotąd.');
-- 3. We cancelled one part of a package or an event (push)
select pg_temp.patch('package_part_choice()', 'a opłaconą, na przykład bonem, rozliczymy.', 'a opłaconą rozliczymy.');
-- 4. Reception or therapist with this role: own visits and passes
select pg_temp.patch('desk_not_own(uuid[])', 'Swoje wizyty, bony i karnety załatw z właścicielem.', 'Swoje wizyty i karnety załatw z właścicielem.');
-- 5. Reception changes the massage in a visit that is already paid as a whole
select pg_temp.patch('admin_edit_massage(uuid, jsonb)', 'Ta wizyta jest z promocji albo z bonu na usługę.', 'Ta wizyta jest z promocji albo jest opłacona z góry.');
-- 6. Owner: refund of an online payment that is still in use
select pg_temp.patch('admin_refund_begin(uuid, numeric)', 'Najpierw anuluj bon albo karnet.', 'Najpierw anuluj zakup, którego dotyczy ta wpłata.');
-- 7. Consent to a visit before the 14 days for withdrawal end
select pg_temp.patch('confirm_early_use(uuid)', 'Nie ma takiego opłaconego bonu ani karnetu na Twoim koncie.', 'Nie ma takiego opłaconego zakupu na Twoim koncie.');
