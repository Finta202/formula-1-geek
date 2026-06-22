# Formula 1 Geek – kontrolna lista projektnih zahtjeva

| Zahtjev | Implementacija |
|---|---|
| WordPress/CMS nije korišten | Aplikacija je izrađena ručno u HTML, CSS, JavaScript, Node.js i Expressu. |
| HTML, CSS i JavaScript | `public/index.html`, `public/css/style.css`, `public/js/*.js`. |
| Poslužiteljski dio | `server.js` s Express API-jem. |
| Responzivni dizajn | CSS Grid, Flexbox i media queries. |
| Baza podataka | Firebase Firestore. |
| Vlastiti back-end API | Sve Firestore operacije prolaze kroz `/api/*` Express rute. |
| Najmanje 3 kolekcije | `users`, `races`, `drivers`, `predictions`, `groups`, `groupMembers`. |
| Smisleni sadržaj | Podaci F1 rasporeda, sesija, rezultata, grupa i predikcija; nema Lorem ipsum sadržaja. |
| Dinamički sadržaj | `fetch`, DOM generiranje tablica, prikaz sesija, predikcija, ljestvica, grupa i staza bez osvježavanja stranice. |
| Navigacija | Predikcije, Ljestvice, Staze i admin Statistika. |
| Client-side validacija | Prijava, registracija, 10 odabranih vozača bez duplikata i stvaranje grupe. |
| AJAX | `fetch()` prema vlastitom Express API-ju. |
| JSON komunikacija | Front-end šalje i prima JSON. |
| Prijava i registracija | Firebase Authentication, Email/Password. |
| Role-based pristup | `user` i `admin`, provjera tokena i custom claim-a na serveru. |
| Literatura | Navedena u README.md. |
| Zaseban logički dio | Staze su zasebna navigacijska komponenta, a Statistika je zaseban admin dio. |
