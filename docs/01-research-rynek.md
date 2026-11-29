# 01 — Research rynku aplikacji dla małych firm usługowych

Data: 29.11.2026. Źródła na dole.

## Najważniejszy wniosek
Sauna i masaż to **dwa różne modele rezerwacji**:
- **Masaż** = wizyta: konkretna osoba + konkretna godzina + pokój.
- **Sauna** = sesja z limitem miejsc („spaces, not appointments”): wiele osób w jednym slocie.
Większość aplikacji dla salonów obsługuje tylko pierwszy model. Nasza musi obsłużyć oba + wydarzenia + najem pokoi + wynajem całego obiektu.

## Salony beauty / fryzjer / kosmetyka / SPA / fizjo
**Booksy (PL lider, połączony z Versum/Moment.pl)**
- automatyczne przypomnienia o wizytach, promocje dla klientów, lista oczekujących
- kampanie e‑mail i SMS, centrum social media, automatyczne zbieranie opinii
- integracja z Facebookiem, Instagramem i Google
- rezerwacje dla rodziny i znajomych (przyda się: pary, vouchery)
- 2026: skrót WhatsApp w karcie klienta, preautoryzacja opłat za odwołanie, automatyczna lista oczekujących
- warianty cenowe i czasowe usług, rezerwacje równoległe, pakiety usług
- model: abonament + prowizja od klientów z marketplace

**Bookero (PL)** — koszyk usług: kilka zabiegów w jednej rezerwacji; własne pola formularza wpływające na cenę; karnety, kody QR.
→ Dla nas: „sauna + masaż” w jednej rezerwacji, upsell w koszyku.

**Fresha** — jednorazowe kampanie e‑mail/SMS z nowościami i przyciskiem rezerwacji; rezerwacje z Google Search/Maps; automatyczny marketing spersonalizowany per klient; program lojalnościowy.

**Mindbody (aplikacje z logo obiektu — „branded app”)**
- push: oferty, zapowiedzi wydarzeń, automatyczne „tęsknimy za Tobą”, odwołania zajęć
- gamifikacja: kamienie milowe, serie wizyt, „ile brakuje do kolejnego celu”
- deklarują: +36% rezerwacji r/r po uruchomieniu aplikacji (dane marketingowe dostawcy)

**Zenoti** — niejasne logowanie to największa bariera w korzystaniu z aplikacji klienta → logowanie musi być banalne.

## Systemy dla saun (najbliżej nas)
**Session (UK/AU), Periode (NO), BookSpot (Nordics), EasyWeek**
- sesje z limitem miejsc, bez nadrezerwacji, limit zmieniany na konkretny dzień
- **prywatny wynajem całej sauny w tym samym czasie co pojedyncze miejsca — co sprzeda się pierwsze**
- członkostwa/karnety, elektroniczne oświadczenia (waivers), check‑in na miejscu
- ceny w godzinach szczytu i poza nimi, integracja z kontrolą dostępu (drzwi)
- zasoby: sauny, balie/zimne wanny, instruktorzy (saunamistrzowie) w jednym miejscu

**Aplikacje klubów saunowych (Secret Sauna Club, Sauna Social Club, Güs, Saunatica)**
- bilety z kodem QR + krótko ważny kod QR przy wejściu
- logowanie: Apple, Google, Facebook, jednorazowy link e‑mail
- członkostwa, saldo/kredyty, historia wizyt, „przyprowadź znajomego”
- program wydarzeń (rytuały, muzyka, społeczność), opisy sesji
- okna rezerwacji tylko dla członków / pierwszeństwo

## Warsztaty samochodowe (Tekmetric, Shopmonkey) — co podpatrzyć
- przypomnienia „czas na kolejny serwis” → u nas „czas na kolejny masaż / sezon saunowy”
- prośby o opinię w Google + **prywatna prośba o feedback**: złą opinię łapiesz w aplikacji, dobrą kierujesz do Google
- dwustronny czat/SMS z klientem, aktualizacje statusu ze zdjęciami

## Gotowy kod open source — ocena
- **Cal.com / Cal.diy (MIT)**: rezerwuje czas ludzi (spotkania). W darmowej wersji usunięto zespoły, organizacje, statystyki i workflowy (przypomnienia). Nie pasuje jako baza.
- **LibreBooking / MRBS**: rezerwacja zasobów (pokoje), stare PHP, web, bez aplikacji mobilnej. Nie pasuje.
- **Szablony Expo + Supabase / CodeCanyon**: proste dema. Za mało.
**Decyzja: własny system na Expo + Supabase, pomysły podpatrujemy.**

## Źródła
- https://biz.booksy.com/pl-pl/funkcje
- https://biz.booksy.com/pl-pl/dla-kogo/salony-kosmetyczne
- https://biz.booksy.com/pl-pl/dla-kogo/fryzjerstwo
- https://biz.booksy.com/whats-new
- https://www.instalki.pl/news/internet/systemy-rezerwacji-online-dla-salonow/
- https://meetergo.com/pl/blog/booksy-alternatywa
- https://www.fresha.com/blog/use-freshas-communication-and-marketing-tools-for-a-brighter-summer
- https://www.mindbodyonline.com/business/branded-app
- https://www.zenoti.com/blog/the-new-and-improved-mobile-app-for-your-customers
- https://www.getapp.com/all-software/a/session-sauna-booking/
- https://www.periode.no/blog/best-booking-software-for-saunas
- https://bookspot.io/solution/sauna-wellness
- https://apps.apple.com/app/id6806963525 (Secret Sauna Club)
- https://apps.apple.com/gb/app/sauna-social-club/id6618162173
- https://tekmetric.com/feature/automated-reminders
- https://cal.com/blog/cal-diy-open-source-to-closed-source
- https://www.lilachbullock.com/?p=215910 (przegląd open source booking)
