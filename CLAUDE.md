# Fyndradar: regler för Claude

- Läs README.md för helheten och SCAN.md för hur en sökrunda går till.
- Rör aldrig något utanför schemat `fynd` i databasen. Den delas med Beyond Self, som har riktiga användare.
- Ändras poängreglerna ska `fynd.score` (SQL) och `scoreParts` (app/logic.js) ändras samtidigt. Kör `npm test`.
- Ändrade SQL-filer körs aldrig om. Lägg nya ändringar i nästa numrerade fil.
- Höj `CACHE` i app/sw.js när filer läggs till eller tas bort.
- Allt gränssnitt är på svenska. Text från databasen ska alltid genom `esc()`.
- Lägg aldrig hemligheter i koden. Repot är publikt.
