# Fyndradar

Adrians personliga deal-radar. Claude letar priser två gånger om dagen, sätter poäng på dem och skickar en notis när något på listan får bra pris. Fungerar som app på iPhone (via hemskärmen) och i webbläsaren på datorn.

**Appen:** https://addebananen.github.io/fyndradar/

## Så hänger det ihop

1. **Claude** kör en sökrunda (instruktionen finns i [SCAN.md](SCAN.md)) och sparar fynden i databasen.
2. **Databasen** (Supabase, schemat `fynd`) räknar poäng, för prishistorik, matchar mot listan och skapar notiser.
3. **`fynd-api`** (Edge Function) är enda vägen in för appen och skickar push-notiserna.
4. **Appen** (`app/`) är ren HTML, CSS och JavaScript utan byggsteg.

## Poängen

| Del | Poäng |
| --- | --- |
| Rabatt mot jämförelsepriset | 0–70 (10 % ger 27, 25 % ger 46, 50 % eller mer ger 70) |
| Lägsta kända pris | 20, eller 12 inom 3 % från det |
| Minst tre butiker att jämföra | 10 |

Butikens uppgivna 30-dagarslägsta räknas till 80 % och butikens eget förepris till 60 %. Osäkra priser, och priser som inte är kontrollerade på produktsidan, stannar på 64. Toppfynd är 65 poäng eller mer, bra pris 40 eller mer. Samma regler finns i `supabase/003_facts.sql` och `004_accuracy.sql` och `app/logic.js`, och testerna kontrollerar att de stämmer överens.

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
