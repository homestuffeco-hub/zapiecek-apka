// Copies one finished APK from Expo to the public bucket "apk" (Expo links expire after about 14 days).
// For the next APK: change the constants below, deploy again and call it once.
// Safe without a login: source, name and SHA-256 are fixed in the code and an existing file is never overwritten.
const SOURCE = 'https://expo.dev/artifacts/eas/5fbUtgnInqtW4L2ADRrjeKyPApGcxMdN-u5MSBS_ylo.apk';
const NAME = 'zapiecek-1.1.0-3.apk';
const SHA256 = '5754e562ccd6f711ff00a2ec488f1b1d89d57ee14c3ff3c5862fcab181eaf493';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const base = Deno.env.get('SUPABASE_URL')!, key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const publicUrl = `${base}/storage/v1/object/public/apk/${NAME}`;
  const head = await fetch(publicUrl, { method: 'HEAD' });
  if (head.ok) return json(200, { already: true, url: publicUrl, bytes: Number(head.headers.get('content-length')) });

  const src = await fetch(SOURCE);
  if (!src.ok) return json(502, { error: `source ${src.status}` });
  const file = await src.arrayBuffer();
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', file))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (sha !== SHA256) return json(409, { error: 'different file', sha });

  const up = await fetch(`${base}/storage/v1/object/apk/${NAME}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, apikey: key, 'content-type': 'application/vnd.android.package-archive', 'cache-control': 'max-age=31536000', 'x-upsert': 'false' },
    body: file,
  });
  if (!up.ok) return json(502, { error: `storage ${up.status}`, detail: (await up.text()).slice(0, 300) });
  return json(200, { url: publicUrl, bytes: file.byteLength, sha });
});
