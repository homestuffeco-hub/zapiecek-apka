// Bon podarunkowy na ekranie (jak karta w kopercie), do druku i jako PDF do wysłania (WhatsApp, Messenger, e-mail).
// Wygląd PDF ustawia właściciel (Panel → Oferta bonów → Wygląd bonu, 0071): logo, nagłówek, stopka, kolor.
import { Asset } from 'expo-asset';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Linking, Platform, Text, View } from 'react-native';
import { getConfig } from './app-config';
import { mediaUrl } from './media';
import { forgetFile } from './shared-files';
import { money, plDate, shareText, STATE_LABEL, voucherAtLine, type Voucher, type VoucherState } from './vouchers';

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
import { C } from './theme';
const K = { bg: '#211A16', line: '#3A2F28', gold: '#D9A05B', text: '#F3EBE1', muted: '#C9B9A8' };

export const STATE_COLOR: Record<VoucherState, string> = {
  pending: '#D9A05B', active: '#5FB58A', expired: '#E07A6B', used: '#9C8F84', cancelled: '#9C8F84',
};
// to samo na jasnym tle panelu (kontrast ≥ 4,5:1; zielony #5FB58A na białym miał 2,48:1)
export const STATE_COLOR_LIGHT: Record<VoucherState, string> = {
  pending: '#8A5A1E', active: '#2E6B4E', expired: '#B3261E', used: '#6B5A4C', cancelled: '#6B5A4C',
};

export function VoucherCard({ v }: { v: Voucher }) {
  const faded = v.state === 'used' || v.state === 'expired' || v.state === 'cancelled';
  const partial = v.kind === 'amount' && v.balance != null && v.balance !== v.value && (v.state === 'active' || v.state === 'expired');
  return (
    <View accessibilityLabel={`Bon ${v.title}`} style={{ backgroundColor: K.bg, borderRadius: 18, padding: 18, gap: 8, borderWidth: 1.5, borderColor: K.gold, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: K.gold, fontSize: 12, fontWeight: '800', letterSpacing: 2.5 }}>SAUNA ZAPIECEK</Text>
        <Text style={{ color: K.muted, fontSize: 12 }}>nr {v.number}</Text>
      </View>
      <Text style={{ color: K.muted, fontSize: 11, letterSpacing: 1.8 }}>BON PODARUNKOWY</Text>
      <Text style={{ color: K.text, fontSize: 26, fontWeight: '800', marginTop: 2 }}>{v.title}</Text>
      {voucherAtLine(v) ? <Text style={{ color: K.gold, fontSize: 15, fontWeight: '700' }}>{voucherAtLine(v)}</Text> : null}
      {partial ? <Text style={{ color: K.gold, fontSize: 15, fontWeight: '700' }}>Zostało {money(v.balance)} z {money(v.value)}</Text> : null}
      {v.evening ? <Text style={{ color: K.gold, fontSize: 15, fontWeight: '700' }}>masaż + wejście na saunę</Text> : null}
      {v.people > 1 ? <Text style={{ color: K.muted, fontSize: 14 }}>dla {v.people} osób</Text> : null}
      {v.recipientName || v.fromName ? (
        <View style={{ flexDirection: 'row', gap: 18, flexWrap: 'wrap' }}>
          {v.recipientName ? <Text style={{ color: K.text, fontSize: 15 }}><Text style={{ color: K.muted }}>Dla: </Text>{v.recipientName}</Text> : null}
          {v.fromName ? <Text style={{ color: K.text, fontSize: 15 }}><Text style={{ color: K.muted }}>Od: </Text>{v.fromName}</Text> : null}
        </View>
      ) : null}
      {v.message ? <Text style={{ color: K.text, fontSize: 15, fontStyle: 'italic' }}>„{v.message}”</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', borderTopWidth: 1, borderColor: K.line, paddingTop: 10, marginTop: 4, gap: 10 }}>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: K.muted, fontSize: 10, letterSpacing: 1.2 }}>KOD</Text>
          <Text selectable accessibilityLabel={v.code ? (v.codeHidden ? `Kod ukryty, kończy się na ${v.code.slice(-4)}` : `Kod ${v.code}`) : 'Kod po opłaceniu'}
            style={{ color: v.code ? K.text : K.muted, fontSize: v.code ? 20 : 14, fontWeight: '800', letterSpacing: v.code ? 1.5 : 0, fontFamily: v.code ? mono : undefined }}>
            {v.code ?? 'pojawi się po opłaceniu'}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ color: K.muted, fontSize: 10, letterSpacing: 1.2 }}>WAŻNY DO</Text>
          <Text style={{ color: K.text, fontSize: 15, fontWeight: '700' }}>{v.validUntil ? plDate(v.validUntil) : `${v.validMonths} mies. od opłacenia`}</Text>
        </View>
      </View>
      <Text style={{ color: K.muted, fontSize: 11 }}>ul. Podgórna 11, Studzianki · rezerwacja w aplikacji Zapiecek</Text>
      {faded ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 54, right: -6, transform: [{ rotate: '-12deg' }], borderWidth: 2, borderColor: STATE_COLOR[v.state],
          borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: 'rgba(33,26,22,0.85)' }}>
          <Text style={{ color: STATE_COLOR[v.state], fontWeight: '800', fontSize: 14, letterSpacing: 1 }}>{STATE_LABEL[v.state].toUpperCase()}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function StateBadge({ state, light }: { state: VoucherState; light?: boolean }) {
  return <Text style={{ color: ((light ?? !C.dark) ? STATE_COLOR_LIGHT : STATE_COLOR)[state], fontSize: 12, fontWeight: '800' }}>{STATE_LABEL[state]}</Text>;
}

// ---------- druk i PDF ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Wygląd bonu z ustawień właściciela: nazwa, logo (własne z kosza media albo baner z aplikacji), nagłówek, stopka, kolor. */
export type VoucherLook = { brand: string; logoSrc: string | null; headline: string; footer: string; accent: string };
const lookFromConfig = (logoSrc: string | null): VoucherLook => {
  const { brand, documents } = getConfig();
  return { brand: brand.name, logoSrc: documents.voucherLogoOn ? logoSrc : null, headline: documents.voucherHeadline, footer: documents.voucherFooter, accent: documents.voucherAccent };
};
/** Bez logo (do podglądu i testów, synchronicznie). */
export const plainLook = (): VoucherLook => lookFromConfig(null);
let defaultLogo: Promise<string | null> | null = null;
// Baner z aplikacji: na webie adres pliku, na telefonie dane w base64 (drukarka PDF nie czyta plików z paczki aplikacji).
function bundledLogoSrc(): Promise<string | null> {
  defaultLogo ??= (async () => {
    try {
      const asset = Asset.fromModule(require('../assets/images/logo-banner.png'));
      if (Platform.OS === 'web') return asset.uri;
      await asset.downloadAsync();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { File } = require('expo-file-system') as typeof import('expo-file-system');
      return `data:image/png;base64,${await new File(asset.localUri ?? asset.uri).base64()}`;
    } catch { return null; }
  })();
  return defaultLogo;
}
/** Pełny wygląd z logo: własne logo właściciela (adres w sieci) albo baner z aplikacji. */
export async function voucherLook(): Promise<VoucherLook> {
  const { brand, documents } = getConfig();
  if (!documents.voucherLogoOn) return lookFromConfig(null);
  return lookFromConfig(mediaUrl(brand.logoPath) ?? await bundledLogoSrc());
}

// Jasna wersja do druku (oszczędza tusz), A4 z linią cięcia wokół bonu.
export function voucherHtml(v: Voucher, look: VoucherLook = plainLook()): string {
  const partial = v.kind === 'amount' && v.balance != null && v.balance !== v.value;
  const who = [v.recipientName ? `<div><span class="l">Dla:</span> ${esc(v.recipientName)}</div>` : '', v.fromName ? `<div><span class="l">Od:</span> ${esc(v.fromName)}</div>` : ''].join('');
  const accent = /^#[0-9A-Fa-f]{6}$/.test(look.accent) ? look.accent : '#9A5F24';
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Bon ${esc(v.title)}</title><style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; color: #1C1714; font-family: Georgia, 'Times New Roman', serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 210mm; height: 297mm; display: flex; align-items: center; justify-content: center; }
.cut { padding: 6mm; border: 0.3mm dashed #BFB2A3; border-radius: 9mm; }
.card { width: 168mm; min-height: 104mm; border: 0.7mm solid ${accent}; border-radius: 6mm; padding: 10mm 12mm; background: #FBF6EF; }
.logo { display: block; max-height: 18mm; max-width: 72mm; margin: 0 0 4mm; }
.brand { font-family: Helvetica, Arial, sans-serif; letter-spacing: 1.4mm; font-size: 3.6mm; color: ${accent}; font-weight: 700; display: flex; justify-content: space-between; }
.kick { font-family: Helvetica, Arial, sans-serif; letter-spacing: 0.9mm; font-size: 3mm; color: #6B5A4C; margin-top: 1.5mm; }
h1 { font-size: 10mm; margin: 6mm 0 2mm; line-height: 1.1; }
.sub { font-size: 4.6mm; color: ${accent}; margin-bottom: 2mm; }
.who { display: flex; gap: 10mm; font-size: 4.4mm; margin-top: 3mm; }
.l { color: #6B5A4C; }
.msg { font-style: italic; font-size: 4.8mm; margin-top: 4mm; }
.foot { display: flex; justify-content: space-between; align-items: flex-end; border-top: 0.3mm solid #E6DCCF; margin-top: 7mm; padding-top: 4mm; font-family: Helvetica, Arial, sans-serif; }
.lab { font-size: 2.6mm; letter-spacing: 0.5mm; color: #6B5A4C; }
.code { font-family: 'Courier New', Courier, monospace; font-size: 7mm; font-weight: 700; letter-spacing: 0.8mm; }
.date { font-size: 4.6mm; font-weight: 700; }
.addr { font-family: Helvetica, Arial, sans-serif; font-size: 3mm; color: #6B5A4C; margin-top: 4mm; }
</style></head><body><div class="page"><div class="cut"><div class="card">
${look.logoSrc ? `<img class="logo" src="${look.logoSrc.replace(/"/g, '&quot;')}" alt="">` : ''}
<div class="brand"><span>${esc(look.brand.toUpperCase())}</span><span>nr ${v.number}</span></div>
<div class="kick">${esc(look.headline.toUpperCase())}</div>
<h1>${esc(v.title)}</h1>
${voucherAtLine(v) ? `<div class="sub">${esc(voucherAtLine(v)!)}</div>` : ''}
${partial ? `<div class="sub">Zostało ${esc(money(v.balance))} z ${esc(money(v.value))}</div>` : ''}
${v.evening ? '<div class="sub">masaż + wejście na saunę</div>' : ''}
${v.people > 1 ? `<div class="sub">dla ${v.people} osób</div>` : ''}
${who ? `<div class="who">${who}</div>` : ''}
${v.message ? `<div class="msg">„${esc(v.message)}”</div>` : ''}
<div class="foot"><div><div class="lab">KOD</div><div class="code">${esc(v.code ?? '')}</div></div>
<div style="text-align:right"><div class="lab">WAŻNY DO</div><div class="date">${esc(plDate(v.validUntil))}</div></div></div>
<div class="addr">${esc(look.brand)} · ${esc(look.footer)}</div>
</div></div></div></body></html>`;
}

function printHtmlOnWeb(html: string) {
  const f = document.createElement('iframe');
  Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(f);
  const d = f.contentDocument;
  if (!d || !f.contentWindow) { f.remove(); throw new Error('Drukowanie niedostępne'); }
  d.open(); d.write(html); d.close();
  setTimeout(() => {
    try { f.contentWindow!.focus(); f.contentWindow!.print(); } finally { setTimeout(() => f.remove(), 60_000); }
  }, 300);
}

// Drukuj (w telefonie: systemowe okno drukowania, można też „Zapisz jako PDF”).
export async function printVoucher(v: Voucher) {
  const html = voucherHtml(v, await voucherLook());
  if (Platform.OS === 'web') printHtmlOnWeb(html);
  else await Print.printAsync({ html });
}

// Wyślij jako PDF (telefon: arkusz udostępniania — WhatsApp, Messenger, e-mail). W przeglądarce — okno drukowania (zapis do PDF).
export async function shareVoucherPdf(v: Voucher) {
  if (Platform.OS === 'web') return printVoucher(v);
  const { uri } = await Print.printToFileAsync({ html: voucherHtml(v, await voucherLook()), width: 595, height: 842 });
  try {
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Wyślij bon' });
    else await Print.printAsync({ uri });
  } finally {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    forgetFile(new File(uri)); // na bonie jest kod i imiona: plik nie zostaje w telefonie
  }
}

export function shareVoucherWhatsApp(v: Voucher) {
  return Linking.openURL(`https://wa.me/?text=${encodeURIComponent(shareText(v))}`);
}
