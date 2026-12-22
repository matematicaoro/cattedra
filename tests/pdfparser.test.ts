import { parseLessonPlanText, parseSyllabusText } from '../src/engine/pdfParser';

let fails = 0;
const check = (cond: boolean, msg: string) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };

// Piano "lezione per lezione" inventato, con la stessa forma dei piani reali
const plan = `Piano delle lezioni – Fisica classe terza
Corrispondenza settimane-date: 1 = 11 gen, 2 = 18 gen, 3 = 25 gen, 4 = 1 feb.
Meccanica (2 ore a settimana)
Ogni riga è una lezione di un'ora.
M1 – Cinematica (5 lezioni)
N. Sett. Lezione
1 1 Moto rettilineo uniforme
2 1 Moto uniformemente accelerato; grafici
spazio-tempo e velocità-tempo
3 2 Esercitazione sui grafici
4 2 Verifica
5 3 Correzione e recupero
M2 – Dinamica (4 lezioni)
N. Sett. Lezione
6 3 Correzione della verifica M1 (mezz'ora); primo principio
7 4 Secondo principio
8 4 Verifica
1 / 2
Laboratorio (1 ore a settimana)
L1 – Misure (3 lezioni)
N. Sett. Lezione
1 1 Strumenti e incertezza
2 2 Laboratorio: pendolo
3–4 3–4 Margine: recuperi`;

const u = parseLessonPlanText(plan, { schoolYearStart: '2026-09-14' });
check(u !== null && u.length === 3, `riconosce il formato: ${u?.length} unità`);
if (u) {
  const by = (c: string) => u.find(x => x.code === c)!;
  const [m1, m2, l1] = [by('M1'), by('M2'), by('L1')];
  check(m1.title === 'M1 — Cinematica' && m1.code === 'M1', `titolo e codice: ${m1.title}`);
  check(m1.plannedHours === 3, `M1: 3 ore di lezione (esclusi verifica e correzione), trovate ${m1.plannedHours}`);
  check(m1.subtopics[1].title.endsWith('grafici spazio-tempo e velocità-tempo'), 'righe che vanno a capo unite alla lezione');
  check(m1.subtopics[2].explanation === '' && m1.subtopics[2].exercises.startsWith('Esercitazione'), "un'esercitazione non diventa spiegazione");
  check(m1.tests?.length === 1 && m1.tests[0].weekStartDate === '2027-01-18' && m1.tests[0].correctionLessonAfter, `verifica M1 nella settimana 2 (${m1.tests?.[0].weekStartDate}) con lezione di correzione`);
  check(m2.subtopics[0].title === 'Primo principio', `correzione da mezz'ora tolta dall'argomento: "${m2.subtopics[0].title}"`);
  check(m1.tests?.[0].correctionMinutes === undefined && m2.tests?.[0].correctionMinutes === undefined, 'nessuna doppia correzione per M1');
  check(m1.startDate === '2027-01-11' && m1.term === 'pentamestre', `inizio ${m1.startDate}, periodo ${m1.term}`);
  check(m1.track === 'primary' && l1.track === 'secondary' && l1.trackLabel === 'Laboratorio', 'due filoni riconosciuti (Meccanica, Laboratorio)');
  check(l1.plannedHours === 2, `righe "Margine" escluse dalle ore (L1: ${l1.plannedHours}h)`);
}

// Quadro annuale aggiornato + dettaglio rimasto con un'altra numerazione delle settimane
const yearPlan = `Quadro annuale
Unità Lezioni Settimane Periodo
M1 Cinematica 5 1–3 14 set – 2 ott
M2 Dinamica 4 4–5 5 – 16 ott
M3 Energia 6 16–18 18 gen – 5 feb
Meccanica (2 ore a settimana)
M3 – Energia (6 lezioni)
N. Sett. Lezione
1 1 Lavoro e potenza
2 1 Energia cinetica
3 2 Energia potenziale
4 2 Conservazione dell'energia
5 3 Verifica
6 3 Correzione e recupero
M9 – Unità che non è nel quadro (3 lezioni)
N. Sett. Lezione
7 4 Argomento A
8 4 Argomento B`;
const y = parseSyllabusText(yearPlan, 'Fisica', 2, { schoolYearStart: '2026-09-14' });
check(y.map(u => u.code).join() === 'M1,M2,M3,M9', `quadro + dettaglio uniti (M9 c'è solo nel dettaglio): ${y.map(u => u.code).join(', ')}`);
check(y[0].term === 'trimestre' && y[0].startDate === '2026-09-14' && y[0].plannedHours === 5, 'M1 nel trimestre dal 14 settembre, 5 ore');
check(y[2].term === 'pentamestre' && y[2].subtopics.length === 4, `M3 usa il dettaglio delle lezioni (${y[2].subtopics.length} argomenti)`);
check(y[2].tests?.[0]?.weekStartDate === '2027-02-01', `verifica M3 contata dall'inizio dell'unità nel quadro: ${y[2].tests?.[0]?.weekStartDate}`);

// Righe con la data, verifiche con un nome, correzione che apre l'unità successiva, codici A-R
const dated = `Settimane gennaio–giugno: 16 = 7–8 gen, 17 = 11 gen, 18 = 18 gen.
Algebra
Trimestre
A1 – Numeri (4 lezioni)
N. Data Lezione
1 lun 14/9 Numeri naturali
2 mar 15/9 Esercitazione sui naturali
3 gio 17/9 Verifica su N e Z
4 ven 18/9 Correzione della verifica
A2 – Insiemi (3 lezioni)
N. Sett. Lezione
5 16 (ven 8/1) Correzione della verifica e ripasso degli insiemi
6 17 Unione e intersezione
7 17 Verifica finale, con voto anche di educazione civica
Geometria (2 ore a settimana dal 2 novembre)
G1 – Enti geometrici (2 lezioni)
N. Sett. Lezione
1 16 (gio 7/1) Concetti primitivi
2 17 Gara di geometria a squadre, valutata
G-R – Riepilogo (2 lezioni)
N. Sett. Lezione
3 18 Correzione (mezz’ora); problemi di riepilogo
4 18 Laboratorio GeoGebra`;
const d = parseLessonPlanText(dated, { schoolYearStart: '2026-09-14' });
const byD = (c: string) => d?.find(x => x.code === c);
check(d?.length === 4 && Boolean(byD('G-R')), `righe con data e codici come G-R: ${d?.map(x => x.code).join(', ')}`);
check(byD('A1')?.tests?.[0]?.date === '2026-09-17' && byD('A1')?.tests?.[0]?.correctionLessonAfter === true, 'verifica con data esatta e ora di correzione');
check(byD('A1')?.tests?.[0]?.title === 'Verifica su N e Z (A1)', `verifica con un nome: ${byD('A1')?.tests?.[0]?.title}`);
check(byD('A2')?.subtopics[0]?.title === 'Ripasso degli insiemi', `correzione all'inizio dell'unità successiva tolta dall'argomento: "${byD('A2')?.subtopics[0]?.title}"`);
check(byD('A2')?.tests?.[0]?.correctionMinutes === undefined, 'la correzione di A1 non viene attribuita a A2');
check((byD('G1')?.tests?.length ?? 0) === 0, 'gara a squadre: nessuna verifica in calendario');
check(byD('G1')?.subtopics.some(x => x.title.startsWith('Gara di geometria a squadre') && x.explanation === '') === true, 'la gara resta una lezione di attività pratica');
check(byD('A1')?.track === 'primary' && byD('G1')?.track === 'secondary' && byD('A1')?.trackLabel === 'Algebra', `filoni dal prefisso dei codici: ${byD('A1')?.trackLabel} / ${byD('G1')?.trackLabel}`);

// Titoli con note tra parentesi, spezzati su due righe, e sezioni senza codice
const notes = `Algebra
A1 – Numeri (2 lezioni, fino a ottobre)
N. Data Lezione
1 lun 14/9 Numeri naturali
2 mar 15/9 Verifica
Recupero curriculare (8–15 gennaio, 2 ore, solo algebra)
In questi giorni non si fa geometria.
N. Data Lezione
3 ven 8/1 Ripasso guidato
4 lun 11/1 Esercizi di recupero
A4 – Divisione tra polinomi (2 lezioni + verifica di recupero, 18 gennaio – 26
febbraio)
N. Data Lezione
5 lun 18/1 Divisione tra polinomi
6 ven 22/1 Verifica di recupero del trimestre`;
const n = parseLessonPlanText(notes, { schoolYearStart: '2026-09-14' });
check(n?.map(u => u.title).join(' | ') === 'A1 — Numeri | Recupero curriculare | A4 — Divisione tra polinomi', `titoli con note e spezzati: ${n?.map(u => u.title).join(' | ')}`);
check(n?.[2]?.tests?.[0]?.title === 'Verifica di recupero del trimestre (A4)', `verifica assegnata all'unità giusta: ${n?.[2]?.tests?.[0]?.title}`);

// Stessa unità divisa in due sezioni a cavallo dei periodi: una sola unità per l'insegnante
const split = `Geometria
G1 – Enti geometrici (2 lezioni)
N. Data Lezione
1 gio 5/11 Punti, rette, piani
2 ven 6/11 Segmenti e angoli
G2 – Triangoli (2 lezioni)
N. Data Lezione
3 gio 3/12 Criteri di congruenza
4 ven 4/12 Esercizi sui criteri
G2 – Triangoli: verifiche e disuguaglianze (2 lezioni)
N. Data Lezione
5 gio 7/1 Disuguaglianze triangolari
6 ven 8/1 Verifica
G3 – Parallelismo (2 lezioni)
N. Data Lezione
7 gio 14/1 Rette parallele
8 ven 15/1 Esercizi`;
const sp = parseLessonPlanText(split, { schoolYearStart: '2026-09-14' }) ?? [];
const g2 = sp.filter(u => u.code === 'G2');
check(g2.length === 2 && g2[0].title === 'G2 — Triangoli' && g2[1].title === 'G2 — Triangoli' && g2[1].continuesPrevious === true && !g2[0].continuesPrevious, `G2 a cavallo dei periodi: ${g2.map(u => `${u.title}/${u.term}/${u.continuesPrevious ?? ''}`).join(' | ')}`);
check(g2[1]?.tests?.[0]?.title === 'Verifica G2 — Triangoli', `verifica della seconda parte col titolo dell'unità: ${g2[1]?.tests?.[0]?.title}`);
const same = parseLessonPlanText(split.replace('5 gio 7/1', '5 gio 10/12').replace('6 ven 8/1', '6 ven 11/12'), { schoolYearStart: '2026-09-14' }) ?? [];
check(same.filter(u => u.code === 'G2').length === 1 && same.find(u => u.code === 'G2')?.subtopics.length === 3, `G2 nello stesso periodo: unita ${same.filter(u => u.code === 'G2').length}, lezioni ${same.find(u => u.code === 'G2')?.subtopics.length}`);

// Un documento libero continua a usare il metodo generico
const free = `TRIMESTRE\nUD1 - Equazioni (12 ore)\nPrincipi di equivalenza\nUD2 - Disequazioni (10 ore)\nStudio del segno`;
check(parseLessonPlanText(free) === null, 'documento libero: formato lezione-per-lezione non applicato');
check(parseSyllabusText(free, 'Matematica', 4).length === 2, 'documento libero: letto con il metodo generico');

console.log(fails === 0 ? '\nTUTTI I TEST SUPERATI' : `\n${fails} TEST FALLITI`);
process.exit(fails ? 1 : 0);
