<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/0cce6649-4f8f-4e4b-ab4a-54ee28c188f0

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`


## Novità: agenda del docente

**Installazione:** usa `npm install --legacy-peer-deps` (senza l'opzione l'installazione si ferma per un conflitto tra dipendenze).

- **Lezioni divise in attività**: spiegazione, esercitazione, laboratorio, ripasso, verifiche, correzione, ora di riserva, ora libera. Ogni attività ha i suoi minuti; si modificano da "Calendario & Piano".
- **Sequenze tipo per classe** ("Classi & PDF" → "Modifica orario e date"): quanta spiegazione nella prima lezione di un argomento e nelle successive, esercitazione o laboratorio, ripasso prima della verifica, ora di riserva ogni N settimane, giorni per consegnare le verifiche corrette, trimestre/pentamestre oppure due quadrimestri.
- **Prove collegate** a una verifica: correzione e consegna, prova suppletiva, interrogazione compensativa, verifica di recupero. Quelle brevi vengono inserite dentro la lezione del giorno. Nessun dato sugli studenti.
- **Agenda settimanale** di tutte le classi con impegni (consigli di classe, collegi, ricevimento anche settimanale, scrutini, corsi...), verifiche da correggere con scadenza ed export `.ics` per Google Calendar, Outlook o iPhone.
- **Riepilogo**: ore svolte e in programma per tipo di attività, verifiche rispetto al minimo, prove collegate aperte, correzioni in ritardo.
- **Avvisi**: due prove scritte nello stesso giorno per la stessa classe, correzioni in scadenza o in ritardo.

- **Lezioni di sola esercitazione**: una lezione il cui titolo inizia con "Esercizi", "Esercitazione", "Problemi", "Lavoro di gruppo", "Laboratorio" o "Simulazione", oppure la cui spiegazione è solo il riassunto dell'unità, non riceve una parte di spiegazione: tutta l'ora va all'esercitazione (o al laboratorio). Una spiegazione scritta a mano dal docente resta. Il ripasso prima della verifica segue sempre il profilo didattico.
- **Periodi con tutte le ore a un solo filone**: in *Classi → Filoni in parallelo* si possono aggiungere periodi (dal… al…) in cui il giorno della settimana non conta e tutte le ore vanno a un filone, per esempio recupero e retta dal 7 al 30 gennaio anche il giovedì e il sabato. I periodi si salvano e si ricaricano con la programmazione su file (`settings.tracks.periodOverrides`).

Test del motore di pianificazione:

```
npx tsx tests/engine.test.ts
npx tsx tests/agenda.test.ts
npx tsx tests/practice.test.ts
npx tsx tests/periods.test.ts
npx tsx tests/pdfparser.test.ts
```

## Versione di prova "solo browser"

`VITE_STANDALONE=true npx vite build` crea in `dist/` una versione che funziona senza server: dati salvati nel browser, niente sincronizzazione né AI. L'import del PDF "senza AI" legge il file direttamente nel browser, in entrambe le versioni.
