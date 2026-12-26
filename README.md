# Fyndradar

Adrians personliga deal-radar. Servern läser pris, lager och bild direkt från butikernas egna sidor varje timme. Claude väljer ut det bästa två gånger om dagen, och du får en notis när något på listan får bra pris. Fungerar som app på iPhone (via hemskärmen) och i webbläsaren på datorn.

**Appen:** https://addebananen.github.io/fyndradar/

## Så hänger det ihop

1. **Roboten** (`fynd-api` och schemat `fynd`) läser butikernas reasidor morgon och kväll och öppnar varje vara. Den läser om alla fynd i appen varje timme, och en gång till när du öppnar ett fynd.
2. **Claude** kör en sökrunda (instruktionen finns i [SCAN.md](SCAN.md)): väljer, granskar och skriver omdömen. Claude anger aldrig ett pris, det tas alltid från butikens sida.
3. **Databasen** (Supabase, schemat `fynd`) räknar poäng, för prishistorik, matchar mot listan och skapar notiser.
4. **Appen** (`app/`) är ren HTML, CSS och JavaScript utan byggsteg.

Ett fynd visas bara om butiken har det i lager, priset är läst de senaste fyra timmarna och det är lägre än jämförelsen. Slutar något stämma försvinner det av sig självt.

Roboten presenterar sig som `Fyndradar/1.0`, följer butikernas robots.txt och slutar läsa så fort en butik säger nej. Butiker som inte släpper in den (bland andra Elgiganten, NetOnNet, Webhallen, Inet och Ikea) är inte med.

## Poängen

| Del | Poäng |
| --- | --- |
| Rabatt mot jämförelsepriset | 0–70 (10 % ger 27, 25 % ger 46, 50 % eller mer ger 70) |
| Lägsta kända pris | 20, eller 12 inom 3 % från det |
| Minst tre butiker att jämföra | 10 |

Butikens uppgivna 30-dagarslägsta räknas till 80 % och butikens eget förepris till 60 %. Fynd med en varning stannar på 64. Toppfynd är 65 poäng eller mer, bra pris 40 eller mer. Samma regler finns i `supabase/003_facts.sql` och `004_accuracy.sql` och `app/logic.js`, och testerna kontrollerar att de stämmer överens.

## Utveckla

```
npm ci
npm test        # databas (PGlite) och logik
npm run dev     # http://localhost:4180 med testdata
```

Allt som hamnar i `main` publiceras automatiskt.

## Bra att veta

- Databasen delas med Beyond Self (`winter-arc`), men allt här ligger i ett eget schema. `supabase/999_remove.sql` tar bort det utan att röra den andra appen.
- Hemligheter (privat push-nyckel och cron-nyckel) ligger bara i Supabase Vault.
- Nya enheter kopplas med en kod som godkänns på en redan kopplad enhet. Den allra första godkänner Claude (`supabase/006_approve.sql`).
- Prisjakt har ett officiellt API för partners. Får du en nyckel därifrån kan det kopplas in som källa.

Typsnitt: Kanit och Outfit (SIL Open Font License). Ikoner: Lucide (ISC). Färger och känsla från Neon Tokyo.
