// Treści startowe: artykuły w zakładce Wiedza i przykładowy wpis na ekran Start (szkic).
// Źródło dla bazy (tools/gen-content-seed.ts → supabase/seed_content.sql) i dla trybu przykładowego.
// Właściciel zmienia je potem sam w Panelu → Wiedza / Aktualności.
// Bez zdania, że to nie porada lekarska: aplikacja sama dopisuje je pod każdym artykułem (disclaimer.ts).

export type SeedArticle = { key: string; title: string; topic: string; body: string };
export type SeedPost = { key: string; kind: 'news' | 'promo' | 'event'; title: string; body: string; ctaTarget: string | null; published: boolean };

export const seedArticles: SeedArticle[] = [
  {
    key: 'a-zasady',
    title: '5 zasad dobrego saunowania',
    topic: 'Saunowanie',
    body: `1. Prysznic i ręcznik
Przed pierwszym wejściem weź ciepły prysznic i dokładnie się osusz — sucha skóra szybciej zaczyna się pocić. W saunie siadaj albo kładź się na ręczniku tak, żeby całe ciało (także stopy) było na nim.

2. Krótko na start
Pierwsze wejście: 8–12 minut. Im wyżej siedzisz, tym goręcej. Gdy poczujesz dyskomfort, zawroty głowy albo kołatanie serca — wyjdź od razu. W saunie nie ma rekordów do bicia.

3. Schładzanie stopniowo
Po saunie najpierw chwila na świeżym powietrzu, potem zimny prysznic albo basen. Polewaj się od stóp i dłoni w stronę serca. Jeśli nie masz wprawy, nie wskakuj do zimnej wody od razu po wyjściu.

4. Odpoczynek i woda
Odpoczywaj co najmniej tyle, ile trwał seans — leżak, koc, ciepła herbata. Pij wodę między wejściami. Alkohol i sauna to złe połączenie.

5. Dwa, trzy seanse wystarczą
Najlepiej 2–3 wejścia z odpoczynkiem pomiędzy. Nie saunuj na pełny żołądek ani tuż po ciężkim treningu. Po ostatnim seansie daj ciału 20–30 minut spokoju.`,
  },
  {
    key: 'a-przeciwwskazania',
    title: 'Kiedy nie korzystać z sauny',
    topic: 'Bezpieczeństwo',
    body: `Sauna jest bezpieczna dla większości zdrowych dorosłych, ale są sytuacje, w których trzeba z niej zrezygnować albo najpierw zapytać lekarza.

Nie korzystaj z sauny, gdy:
• masz gorączkę albo ostrą infekcję,
• piłeś alkohol,
• masz świeży uraz, stłuczenie, oparzenie słoneczne albo stan zapalny skóry,
• źle się czujesz — masz zawroty głowy, osłabienie, nudności.

Zapytaj lekarza przed sauną, jeśli:
• chorujesz na serce albo masz nieustabilizowane ciśnienie (za wysokie lub za niskie),
• niedawno przeszedłeś zawał, udar albo operację,
• masz zakrzepicę, mocno nasilone żylaki albo zaburzenia krzepnięcia,
• jesteś w ciąży,
• chorujesz na padaczkę, cukrzycę z dużymi wahaniami cukru, choroby nerek albo jesteś w trakcie leczenia onkologicznego,
• przyjmujesz leki, które wpływają na ciśnienie lub tętno.

Dzieci mogą korzystać z sauny krócej, w niższej temperaturze i zawsze pod opieką dorosłego.

Jeśli w trakcie seansu poczujesz się źle — wyjdź, usiądź, schładzaj się powoli i daj znać obsłudze.

W razie wątpliwości porozmawiaj z lekarzem.`,
  },
  {
    key: 'a-ceremonia',
    title: 'Czym jest ceremonia zapachowa (Aufguss)?',
    topic: 'Ceremonie',
    body: `Ceremonia zapachowa (z niemieckiego Aufguss — „polewanie”) to seans prowadzony przez saunamistrza. Polewa on rozgrzane kamienie wodą z olejkami eterycznymi, a potem ręcznikiem rozprowadza gorące, pachnące powietrze po saunie.

Jak to wygląda?
Ceremonia trwa zwykle 10–15 minut i ma trzy rundy. Z każdą rundą robi się goręcej — to krótkie, intensywne fale ciepła. Między rundami saunamistrz opowiada o aromatach: cytrusy, mięta, eukaliptus, lawenda, a zimą pomarańcza i goździk.

Jak się przygotować?
• Wejdź przed rozpoczęciem — w trakcie drzwi są zamknięte.
• Na pierwszą ceremonię usiądź niżej, tam jest chłodniej.
• Możesz wyjść w każdej chwili, najlepiej w przerwie między rundami.
• Po ceremonii: świeże powietrze, schłodzenie, odpoczynek i woda.

W Zapiecku ceremonie odbywają się podczas nocy saunowych i wydarzeń — terminy znajdziesz w zakładce Wydarzenia.`,
  },
  {
    key: 'a-masaz',
    title: 'Jak przygotować się do masażu',
    topic: 'Masaże',
    body: `• Przyjdź 10 minut wcześniej — spokojnie się przebierzesz i odetchniesz.
• Nie jedz ciężkiego posiłku na 1,5–2 godziny przed masażem.
• Zanim masaż się zacznie, powiedz masażyście na miejscu o wszystkim, co może mieć znaczenie, np. o urazie, ciąży albo alergii na olejki. W aplikacji nie wpisuj informacji o zdrowiu.
• W trakcie mów, jeśli ucisk jest za mocny albo za słaby. To Twój czas.
• Po masażu wypij wodę i nie planuj od razu wysiłku.
• Łączysz masaż z sauną? Najlepiej najpierw sauna, potem masaż — rozgrzane mięśnie lepiej się rozluźniają.

Zmiana planów? Odwołaj wizytę w aplikacji (Konto → Moje wizyty) najpóźniej 3 godziny przed. Później zadzwoń do nas.`,
  },
];

export const seedPosts: SeedPost[] = [
  {
    key: 'p-masaz-sauna',
    kind: 'promo',
    title: 'Masaż + wieczór w saunie we dwoje',
    body: 'Prezent, który naprawdę cieszy. Zarezerwuj masaż i zostań na wieczór w saunie — basen, ognisko, domki.',
    ctaTarget: '/masaz',
    published: false, // szkic — właściciel publikuje jednym przełącznikiem w Panelu → Aktualności
  },
];
