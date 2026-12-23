// The confirmation of a purchase by e-mail. Consumer law wants it on a „durable medium”: a link to our own website is not one
// (we could change the page), so the letter carries the whole text of the terms, taken from the published pages.
// Pure logic: no network here, tests run it on the real files of `site/`.
export const SITE = 'https://sauna-zapiecek.expo.app';
export const PAGES = ['/regulamin/', '/bony-i-karnety/', '/reklamacje/'] as const;
export const CONTACT = { email: 'saunazapiecek@gmail.com', phone: '793 463 105', tel: '+48793463105' };
const SELLER = 'PG HORYZONT Spółka z ograniczoną odpowiedzialnością, ul. Podgórna 11, 16-010 Studzianki, NIP 5273097538, REGON 527697639, KRS 0001086238';

// One row of payment_receipts_due() (migration 0087).
export type Purchase = {
  id: string; kind: string; provider: string; sandbox: boolean; amount: number; paidAt: string; terms: string | null; email: string | null; name: string | null;
  number: number; title: string; validUntil: string; paidWith: string | null; service: string | null; minutes?: number | null;
  people?: number; evening?: boolean; entries?: number;
};
export type Letter = { to: string; replyTo: string; subject: string; html: string; text: string };
export type Mailer = { send: (m: Letter) => Promise<void>; check: () => Promise<void>; close: () => void };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const long = (d: Date, timeZone: string) => `${new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(d)} r.`;
export const day = (iso: string) => long(new Date(`${iso}T12:00:00Z`), 'UTC'); // a date without a time
const zl = (n: number) => `${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} zł`;
const many = (n: number, one: string, few: string, lot: string) =>
  `${n} ${n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : lot}`;

// The text of a page of our website: only plain tags, with full addresses (in an e-mail „/regulamin/” leads nowhere).
export function pageBody(html: string, path: string): string {
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1];
  if (!main || main.length < 500) throw new Error(`page ${path}: no text`);
  return main
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, '')
    .replace(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/g, (_, close, tag, attrs) => {
      const href = tag === 'a' && !close ? /\bhref="([^"]*)"/.exec(attrs)?.[1] : undefined;
      if (href === undefined) return `<${close}${tag}>`;
      return `<a href="${href.startsWith('#') ? SITE + path + href : href.startsWith('/') ? SITE + href : href}">`;
    })
    .replace(/\n\s+/g, '\n').trim();
}

// For mail programs that show no HTML.
export function plain(html: string): string {
  return html
    .replace(/<a href="(https?:[^"]*)">([\s\S]*?)<\/a>/g, '$2 ($1)')
    .replace(/<li>/g, '\n- ').replace(/<t[hd]>/g, ' ').replace(/<br>/g, '\n').replace(/<h[1-4]>/g, '\n\n').replace(/<\/(h[1-4]|p|ul|ol|div|tr|table)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// docs = pageBody() of PAGES, in the same order.
export function letter(p: Purchase, docs: string[]): Letter {
  const voucher = p.kind === 'voucher';
  const what = `${voucher ? 'Bon podarunkowy' : 'Karnet'} nr ${p.number}`;
  const paid = new Date(p.paidAt);
  const until = new Date(paid.getTime() + 14 * 86400000);
  const how = { blik: 'BLIK', card: 'karta', transfer: 'przelew online' }[p.paidWith ?? ''] ?? 'płatność online';
  const service = `${p.service ?? p.title}${p.minutes ? `, ${p.minutes} min` : ''}`;
  const use = !voucher ? `${many(p.entries ?? 0, 'wejście', 'wejścia', 'wejść')}: ${service}`
    : p.service ? `${service}, dla ${(p.people ?? 1) === 1 ? '1 osoby' : `${p.people} osób`}, jedna wizyta${p.evening ? ', razem z wejściem na saunę tego samego dnia' : ''}`
    : 'masaż, wydarzenie lub promocja w Saunie Zapiecek, także w kilku częściach';
  const rows: [string, string][] = [
    ['Zakup', `${what}: ${p.title}`],
    ['Na co', use],
    ['Cena', `${zl(p.amount)} (z podatkami), bez dodatkowych opłat`],
    ['Zapłacono', `${long(paid, 'Europe/Warsaw')}, ${how}, operator ${p.provider === 'p24' ? 'Przelewy24' : 'PayU'}`],
    ['Ważność', `do ${day(p.validUntil)} (ten dzień też się liczy)`],
    ['Numer płatności', p.id],
    ['Regulamin', p.terms ? `zaakceptowany w wersji z ${day(p.terms)}` : 'pełna treść poniżej'],
    ['Sprzedawca', SELLER],
    ['Kontakt', `${CONTACT.email}, tel. ${CONTACT.phone}`],
  ];
  const body = [
    p.sandbox ? '<p><strong>To była próba. Nikt nie zapłacił prawdziwych pieniędzy.</strong></p>' : '',
    `<p>Cześć${p.name ? `, ${esc(p.name.split(/\s+/)[0])}` : ''}!</p>`,
    `<p>Dziękujemy za zakup w Saunie Zapiecek. To potwierdzenie zawartej umowy. Zachowaj je.</p>`,
    `<table>${rows.map(([a, b]) => `<tr><th>${a}:</th><td>${esc(b)}</td></tr>`).join('')}</table>`,
    '<h3>Jak z tego skorzystać</h3>',
    voucher
      ? '<p>Kod bonu znajdziesz w aplikacji: Konto → Moje bony. Nie wysyłamy go e-mailem, bo kod to pieniądze: bonu może użyć każdy, kto go poda. Z aplikacji zapiszesz bon jako PDF albo wyślesz go dalej.</p>'
      : '<p>Karnet czeka w aplikacji: Konto → Moje karnety. Karnet na masaż lub wydarzenie wybierasz przy rezerwacji, a karnet na wejścia do sauny wykorzystasz na miejscu, po wcześniejszym telefonie.</p>',
    '<h3>Możesz zmienić zdanie</h3>',
    `<p>Masz na to 14 dni od zapłaty, co najmniej do ${long(until, 'Europe/Warsaw')} Nie musisz podawać powodu. Napisz na <a href="mailto:${CONTACT.email}">${CONTACT.email}</a> albo odpowiedz na tę wiadomość. Wzór formularza i zasady zwrotu, także gdy część już wykorzystasz, są niżej.</p>`,
    '<h3>Coś jest nie tak?</h3>',
    `<p>Reklamację wyślij na ten sam adres albo zadzwoń: <a href="tel:${CONTACT.tel}">${CONTACT.phone}</a>. Odpowiemy w ciągu 14 dni.</p>`,
    '<p>Poniżej jest pełna treść regulaminu, zasad bonów i karnetów oraz zasad reklamacji i zwrotów.</p>',
  ].join('\n');
  const all = `${body}\n${docs.map((d) => `<hr>\n${d}`).join('\n')}`;
  const css = 'body{font:16px/1.5 Arial,sans-serif;color:#222;max-width:640px;margin:0 auto;padding:16px}h1{font-size:22px}h2{font-size:19px}h3{font-size:17px}th{text-align:left;vertical-align:top;padding:4px 12px 4px 0;white-space:nowrap}td{padding:4px 0}hr{margin:32px 0;border:0;border-top:1px solid #ccc}a{color:#8a4b12}';
  return {
    to: p.email!, replyTo: CONTACT.email, subject: `${p.sandbox ? '[PRÓBA] ' : ''}Potwierdzenie zakupu: ${what.replace(/^./, (c) => c.toLowerCase())}`,
    html: `<!doctype html>\n<html lang="pl"><head><meta charset="utf-8"><title>Potwierdzenie zakupu</title><style>${css}</style></head><body>\n${all}\n</body></html>`,
    text: plain(all),
  };
}

// A wrong app password. Gmail refuses a login also when it is only busy (454, 421), with the same code of the library.
export const badPassword = (e: unknown) => {
  const x = e as { code?: string; responseCode?: number };
  return x?.code === 'EAUTH' && !(x.responseCode && x.responseCode < 500);
};

// Why an e-mail did not go out, for the owner. The error of the mail library can hold the client's address: only its codes go further.
export function mailProblem(e: unknown): { text: string; stop: boolean } {
  const x = e as { response?: string };
  if (badPassword(e)) return { text: 'Poczta odrzuciła hasło aplikacji.', stop: false };
  if (/\b5\.1\.\d\b/.test(x?.response ?? '')) return { text: 'Adres e-mail klienta nie działa.', stop: true };
  if (/\b[45]\.(4\.5|7\.\d+)\b/.test(x?.response ?? '')) return { text: 'Poczta na razie nie przyjmuje więcej wiadomości.', stop: false };
  return { text: 'Serwer poczty nie odpowiada.', stop: false };
}
