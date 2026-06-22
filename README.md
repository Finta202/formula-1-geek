# Formula 1 Geek

Web aplikacija za predikciju završnog poretka Formula 1 Grand Prix utrka. Korisnik predviđa prvih deset vozača, skuplja bodove i uspoređuje se na globalnoj i grupnim ljestvicama.

> Studentski projekt za kolegij Web programiranje. Projekt je neslužben i nije povezan s Formula 1 kompanijama.

## Funkcionalnosti

- prijava i registracija preko Firebase Authenticationa
- korisničke uloge: `user` i `admin`
- predikcija prvih 10 vozača samo od **72 sata prije** utrke do njezina početka
- bodovanje: točna pozicija `+5`; pogrešna pozicija `-razlika`, maksimalno `-9`; DNF `-9`
- prikaz kvalifikacija, slobodnih treninga i Sprinta; prije završetka sesije prikazuje se datum i vrijeme početka
- pregled bodova posljednje predikcije po vozaču
- vozačko i konstruktorsko prvenstvo
- globalna ljestvica, javne grupe, pridruživanje grupama i grupne ljestvice
- poredane staze sezone s opisom i povećanim prikazom odabrane staze
- administratorski panel: osnovne statistike i stvaranje javnih grupa
- vlastiti Express REST API; front-end i back-end razmjenjuju JSON
- Firestore se ne poziva iz preglednika: sav pristup bazi ide kroz Express API

## Tehnologije

- HTML, CSS i JavaScript (obavezne tehnologije)
- Node.js + Express
- Firebase Authentication
- Firebase Firestore
- FastF1 Python paket za sinkronizaciju rasporeda i rezultata

## Struktura projekta

```text
formula-1-geek/
├─ public/
│  ├─ assets/circuit-placeholder.svg
│  ├─ css/style.css
│  ├─ js/auth.js
│  ├─ js/firebase.js
│  ├─ js/app.js
│  ├─ config.js
│  └─ index.html
├─ scripts/
│  ├─ setAdmin.js
│  ├─ scorePredictions.js
│  └─ sync_fastf1.py
├─ docs/PROJECT_SPEC.md
├─ .env.example
├─ .gitignore
├─ firestore.rules
├─ package.json
├─ requirements.txt
└─ server.js
```

## Kolekcije u Firestoreu

Projekt koristi najmanje pet kolekcija:

| Kolekcija | Namjena |
|---|---|
| `users` | Profil, naziv korisnika, email, uloga i vrijeme prijave |
| `races` | Raspored, sesije, rezultati, kvalifikacije i podaci za prvenstvo |
| `drivers` | Aktivni vozači koji se prikazuju u obrascu predikcije |
| `predictions` | Predikcije pojedinog korisnika za pojedinu utrku |
| `groups` | Javne grupe koje administrator stvara |
| `groupMembers` | Poveznica korisnika i grupe |

## Pokretanje u VS Codeu

### 1. Preduvjeti

Instaliraj:

- Node.js 20 ili noviji
- Python 3.10 ili noviji
- Visual Studio Code
- Firebase projekt

### 2. Otvori projekt i instaliraj Node pakete

U VS Codeu odaberi **File → Open Folder** i otvori mapu `formula-1-geek`.

U terminalu:

```bash
npm install
```

### 3. Kreiraj Firebase projekt

1. U Firebase Console stvori novi projekt.
2. U **Authentication → Sign-in method** uključi **Email/Password**.
3. U **Firestore Database** kreiraj Firestore bazu.
4. U **Project settings → Your apps** dodaj Web App i kopiraj `firebaseConfig`.
5. Uredi `public/config.js` i zamijeni sva `PASTE_...` polja stvarnim vrijednostima.
6. U **Project settings → Service accounts** izradi novi privatni ključ za Firebase Admin SDK.
7. Preuzetu datoteku preimenuj u `serviceAccountKey.json` i spremi u korijen projekta.

**Važno:** `serviceAccountKey.json` je tajna datoteka. Već je naveden u `.gitignore` i nikada se ne šalje na GitHub.

### 4. Postavi Firestore pravila

U Firebase Console → Firestore Database → Rules zalijepi sadržaj datoteke `firestore.rules` i klikni **Publish**.

Tim pravilima se blokira direktan pristup Firestoreu iz browsera. Express server koristi Firebase Admin SDK i nije ograničen tim pravilima.

### 5. Uvezi F1 raspored i rezultate iz FastF1

Windows PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python scripts/sync_fastf1.py --season 2026
```

macOS / Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python scripts/sync_fastf1.py --season 2026
```

Nakon sinkronizacije možeš spremiti predizračun bodova:

```bash
npm run score
```

Aplikacija i bez ove naredbe računa bodove u API-ju prilikom prikaza; skripta samo sprema kopiju rezultata uz predikciju.

### 6. Pokreni aplikaciju

```bash
npm run dev
```

Otvori adresu koju ispiše terminal, najčešće `http://localhost:3000`.

### 7. Kreiraj prvog administratora

1. Najprije se normalno registriraj kroz aplikaciju.
2. U terminalu pokreni:

```bash
npm run make-admin -- tvoj-email@example.com
```

3. Odjavi se i ponovno prijavi. U navigaciji će se pojaviti kartica **Statistika**.

## API rute

| Metoda | Ruta | Namjena |
|---|---|---|
| `POST` | `/api/auth/sync` | Stvara/ažurira korisnički profil nakon Firebase prijave |
| `GET` | `/api/home` | Podaci za početni zaslon, sesije, predikcije i prvenstvo |
| `POST` | `/api/predictions` | Sprema ili mijenja predikciju |
| `GET` | `/api/leaderboards/global` | Globalna ljestvica |
| `GET` | `/api/groups` | Pretraživanje javnih grupa |
| `POST` | `/api/groups/:groupId/join` | Pridruživanje korisnika grupi |
| `GET` | `/api/groups/mine/leaderboards` | Ljestvice grupa korisnika |
| `GET` | `/api/tracks` | Raspored staza sezone |
| `POST` | `/api/admin/groups` | Kreiranje nove javne grupe (admin) |
| `GET` | `/api/admin/stats` | Statistika korištenja (admin) |

## Uloge i sigurnost

- Korisnik sam ne može promijeniti svoju ulogu u `admin`.
- Custom claim za administratora postavlja se samo skriptom `setAdmin.js` koja koristi Firebase Admin SDK.
- API provjerava Firebase ID token za svaku zaštićenu rutu.
- API provjerava termin otvaranja i zaključavanja predikcije na serveru, a ne samo u browseru.
- API provjerava da postoji točno deset različitih aktivnih vozača.

## Predaja na GitHub i Railway

1. Stvori novi privatni ili javni GitHub repozitorij za projekt.
2. Dodaj sve datoteke osim `node_modules`, `.env`, `serviceAccountKey.json`, `.venv` i `fastf1_cache`.
3. Na Railwayu napravi novi servis iz GitHub repozitorija.
4. U Railway Variables dodaj `FIREBASE_SERVICE_ACCOUNT` kao cijeli JSON sadržaj privatnog Firebase ključa u jednom retku.
5. Railway automatski koristi `npm start`.
6. U Firebase Authentication dodaj Railway domenu u **Authorized domains**.

## Literatura i izvori

- FastF1: https://github.com/theOehrly/Fast-F1
- FastF1 dokumentacija: https://docs.fastf1.dev/
- Firebase dokumentacija: https://firebase.google.com/docs
- Formula 1 službeni kalendar: https://www.formula1.com/en/racing/2026
- Formula 1 zaštitni znakovi pripadaju Formula One Licensing B.V.
