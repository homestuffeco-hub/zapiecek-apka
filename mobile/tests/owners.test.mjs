// node --experimental-strip-types --import ./tests/register.mjs tests/owners.test.mjs
// Współwłaściciele (0079): adres e-mail, teksty stanów, zasady odbierania dostępu; tryb przykładowy zachowuje się jak baza.
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const { EMAIL_RE, cancelInvite, inviteNotice, inviteOwner, inviteStateText, lastSeenText, loadOwners, ownerName, parseOwners, revokeOwner, revokeProblem } = await import('../src/owners.ts');

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };
const emails = (list) => list.map((x) => x.email);

await t('adres e-mail: ten sam wzór co w bazie', () => {
  for (const good of ['a@b.pl', 'jan.kowalski+sauna@poczta.example.com']) assert.ok(EMAIL_RE.test(good), good);
  for (const bad of ['', 'jan', 'jan@', '@b.pl', 'jan@poczta', 'jan k@b.pl', 'a@@b.pl', 'a@b.pl ']) assert.ok(!EMAIL_RE.test(bad), bad);
});
await t('teksty stanu zaproszenia', () => {
  assert.equal(inviteStateText('waiting'), 'Czeka na pierwsze logowanie przez Google albo Facebooka tym adresem.');
  assert.equal(inviteStateText('blocked'), 'To konto założono e-mailem i hasłem, więc nie może zostać właścicielem. Zaproś inny adres Google albo poproś tę osobę, żeby usunęła konto (Konto → Usuń konto) i weszła od nowa przez Google.');
});
await t('komunikat po zaproszeniu: nowy właściciel, już właściciel, czeka, zablokowane', () => {
  const data = (...invites) => ({ me: 'a', owners: [], invites });
  const owner = { title: 'Gotowe', message: 'x@b.pl jest już właścicielem.' };
  assert.deepEqual(inviteNotice('x@b.pl', { result: 'promoted', data: data() }), owner);
  assert.deepEqual(inviteNotice('x@b.pl', { result: 'invited', data: data({ email: 'inny@b.pl', state: 'waiting' }) }), owner, 'baza: invited, ale bez zaproszenia na liście');
  const waiting = inviteNotice('x@b.pl', { result: 'invited', data: data({ email: 'x@b.pl', state: 'waiting' }) });
  assert.equal(waiting.title, 'Zaproszenie zapisane');
  assert.match(waiting.message, /po pierwszym logowaniu/);
  assert.equal(inviteNotice('x@b.pl', { result: 'invited', data: data({ email: 'x@b.pl', state: 'blocked' }) }).message, inviteStateText('blocked'));
});
await t('ostatnio widziany: dzień w Polsce, także po północy i przy zmianie czasu', () => {
  assert.equal(lastSeenText('2026-12-21T12:00:00Z'), 'ostatnio: 21.12.2026');
  assert.equal(lastSeenText('2026-12-31T23:30:00Z'), 'ostatnio: 01.01.2027');
  assert.equal(lastSeenText('2026-07-01T22:30:00+00:00'), 'ostatnio: 02.07.2026', 'latem +2 h');
  assert.equal(lastSeenText('2026-10-25T22:30:00Z'), 'ostatnio: 25.10.2026', 'po zmianie na zimowy +1 h');
});
await t('ostatnio widziany: brak daty i śmieci', () => {
  assert.equal(lastSeenText(null), 'jeszcze się nie logował(a)');
  assert.equal(lastSeenText('wczoraj'), 'jeszcze się nie logował(a)');
});
await t('nazwa na liście: imię, a bez niego e-mail', () => {
  assert.equal(ownerName({ name: 'Paweł', email: 'p@b.pl' }), 'Paweł');
  assert.equal(ownerName({ name: '  ', email: 'p@b.pl' }), 'p@b.pl');
  assert.equal(ownerName({ name: null, email: null }), 'Właściciel');
});
await t('odpowiedź bazy: braki nie wywracają ekranu', () => {
  assert.deepEqual(parseOwners(null), { me: null, owners: [], invites: [] });
  const d = parseOwners({ me: null, owners: [{ id: 'x', name: null, email: 'x@b.pl', isMe: false }], invites: [{ email: 'y@b.pl', state: 'blocked' }, { email: 'z@b.pl' }, {}] });
  assert.deepEqual(d.owners[0], { id: 'x', name: null, email: 'x@b.pl', createdAt: null, lastSeen: null, isMe: false, therapist: null });
  assert.deepEqual(d.invites.map((i) => [i.email, i.state]), [['y@b.pl', 'blocked'], ['z@b.pl', 'waiting']]);
});
await t('odbieranie dostępu: nie właściciel, sobie, ostatni właściciel', () => {
  const a = { id: 'a' }, b = { id: 'b' };
  assert.equal(revokeProblem({ me: 'a', owners: [a, b], invites: [] }, 'c'), 'Ta osoba nie jest właścicielem.');
  assert.equal(revokeProblem({ me: 'a', owners: [a, b], invites: [] }, 'a'), 'Nie możesz odebrać dostępu sobie.');
  assert.equal(revokeProblem({ me: null, owners: [a], invites: [] }, 'a'), 'Musi zostać przynajmniej jeden właściciel.', 'podgląd bez konta (me = null)');
  assert.equal(revokeProblem({ me: 'a', owners: [a, b], invites: [] }, 'b'), null);
});
await t('przykład: 2 właścicieli (jeden to Ty) i zaproszenia w obu stanach', async () => {
  const d = await loadOwners();
  assert.equal(d.owners.length, 2);
  assert.deepEqual(d.owners.filter((o) => o.isMe).map((o) => o.id), [d.me]);
  assert.deepEqual(d.invites.map((i) => i.state), ['waiting', 'blocked']);
  d.owners.pop();
  assert.equal((await loadOwners()).owners.length, 2, 'ekran dostaje kopię');
});
await t('zaproszenie: zły adres odrzucony, dobry zapisany małymi literami i tylko raz', async () => {
  await assert.rejects(inviteOwner('nie-adres'), { message: 'Sprawdź adres e-mail.' });
  const r = await inviteOwner('  Nowy@Example.com ');
  assert.equal(r.result, 'invited');
  assert.deepEqual(emails(r.data.invites), ['marek@example.com', 'ola@example.com', 'nowy@example.com']);
  assert.equal(r.data.invites[2].state, 'waiting');
  assert.equal((await inviteOwner('nowy@example.com')).data.invites.length, 3);
});
await t('zaproszenie kogoś, kto już jest właścicielem', async () => {
  const r = await inviteOwner('ania@example.com');
  assert.equal(r.result, 'invited', 'jak w bazie: nikt nowy nie awansował');
  assert.equal(r.data.invites.length, 3);
  assert.equal(inviteNotice('ania@example.com', r).message, 'ania@example.com jest już właścicielem.');
});
await t('cofnięcie zaproszenia; nieznany adres bez błędu, właściciel z błędem', async () => {
  assert.deepEqual(emails((await cancelInvite('NOWY@example.com')).invites), ['marek@example.com', 'ola@example.com']);
  assert.equal((await cancelInvite('nikt@example.com')).invites.length, 2);
  await assert.rejects(cancelInvite('ania@example.com'), { message: 'Ta osoba jest już właścicielem — użyj „Odbierz dostęp”.' });
  await assert.rejects(cancelInvite('zły adres'), { message: 'Sprawdź adres e-mail.' });
});
await t('odebranie dostępu: sobie nie, drugiej osobie tak, drugi raz już nie', async () => {
  const { me } = await loadOwners();
  await assert.rejects(revokeOwner(me), { message: 'Nie możesz odebrać dostępu sobie.' });
  const d = await revokeOwner('o-ania');
  assert.deepEqual(d.owners.map((o) => o.id), [me]);
  await assert.rejects(revokeOwner('o-ania'), { message: 'Ta osoba nie jest właścicielem.' });
});

console.log(`${ok}/${ok} OK`);
