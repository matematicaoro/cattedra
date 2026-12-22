/**
 * Lettura "senza AI" di una programmazione: divide il testo estratto dal PDF
 * in unità didattiche e sotto-argomenti con regole fisse.
 * Usato sia dal browser sia dal server.
 */
export interface ExtractedTestDraft {
  title: string;
  /** Inizio della settimana indicata nel piano (YYYY-MM-DD), se ricavabile. */
  weekStartDate?: string;
  /** La lezione dopo la verifica è dedicata a correzione e recupero. */
  correctionLessonAfter: boolean;
  /** Minuti di correzione all'inizio di una lezione successiva (es. "mezz'ora"). */
  correctionMinutes?: number;
  /** Data esatta della verifica, quando il piano la indica. */
  date?: string;
  /** Posizione della verifica tra le lezioni del suo filone in quella settimana (0 = la prima). */
  weekLessonIndex?: number;
  kind?: 'scritta' | 'orale' | 'pratica';
  /** Ultima prova dell'unità (chiude l'unità) o prova intermedia. */
  scope?: 'conclusiva' | 'intermedia';
  /** Dove il piano colloca la correzione: data esatta o settimana + posizione nel filone. */
  correctionDate?: string;
  correctionWeekStartDate?: string;
  correctionWeekLessonIndex?: number;
}

export interface ExtractedUnitDraft {
  /** Codice dell'unità nel documento (es. "A3"), se presente. */
  code?: string;
  /** Filone (es. algebra/geometria) quando il piano ne ha due. */
  track?: 'primary' | 'secondary';
  trackLabel?: string;
  /**
   * L'unità prosegue una precedente con lo stesso codice nel periodo successivo
   * (es. G2 iniziata a novembre e conclusa a febbraio): nell'app appare come una sola unità.
   */
  continuesPrevious?: boolean;
  /** Data della prima lezione dell'unità secondo il piano, se ricavabile. */
  startDate?: string;
  /** Verifiche indicate nel piano per questa unità. */
  tests?: ExtractedTestDraft[];
  title: string;
  term: 'trimestre' | 'pentamestre';
  plannedHours: number;
  priority: 'essenziale' | 'standard' | 'approfondimento';
  prerequisites: string[];
  explanationSummary: string;
  exercisesSummary: string;
  subtopics: Array<{
    title: string;
    explanation: string;
    exercises: string;
    estimatedHours: number;
  }>;
}

export function parsePdfTextDeterministically(
  rawText: string,
  subject: string,
  weeklyHours: number,
): ExtractedUnitDraft[] {
  const rawLines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 3);

  // Skip boilerplate lines such as page numbers or purely punctuation lines
  const lines = rawLines.filter(
    (l) => !/^(pag\.?|pagina)\s*\d+(\s*\/\s*\d+)?$/i.test(l) && !/^\d+$/.test(l),
  );

  const headingRegex =
    /^(?:u\.?\s*d\.?|unit[àa]\s*(?:didattica)?|modulo|capitolo|argomento|tema|percorso)\s*\d*[:.\-–]?\s+|^(?:\d{1,2}[.)]\s+|[IVX]{1,4}[.)]\s+)/i;

  const isTrimMarker = (s: string) =>
    /\b(trimestre|primo\s*periodo|1°?\s*periodo|settembre|ottobre|novembre|dicembre)\b/i.test(
      s,
    );
  const isPentMarker = (s: string) =>
    /\b(pentamestre|secondo\s*periodo|2°?\s*periodo|gennaio|febbraio|marzo|aprile|maggio|giugno)\b/i.test(
      s,
    );

  const extractHoursFromLine = (s: string): number | null => {
    const m = s.match(/(\d{1,2})\s*(?:ore|ora|h)\b/i);
    if (!m) return null;
    const val = Number(m[1]);
    return val >= 2 && val <= 60 ? val : null;
  };

  let currentTerm: 'trimestre' | 'pentamestre' = 'trimestre';
  const grouped: Array<{
    title: string;
    term: 'trimestre' | 'pentamestre';
    explicitHours: number | null;
    bodyLines: string[];
  }> = [];

  // Intestazioni del documento (non sono unità didattiche)
  const isDocumentHeader = (s: string) =>
    /\b(programmazione|piano\s+di\s+lavoro|anno\s+scolastico|a\.\s*s\.|docente|prof\.)\b|\bclasse\s+\d/i.test(
      s,
    ) && extractHoursFromLine(s) === null;

  for (const line of lines) {
    if (!headingRegex.test(line) && isDocumentHeader(line)) continue;
    if (isPentMarker(line) && line.length < 70) {
      currentTerm = 'pentamestre';
      if (!headingRegex.test(line)) continue;
    } else if (isTrimMarker(line) && line.length < 70) {
      currentTerm = 'trimestre';
      if (!headingRegex.test(line)) continue;
    }

    const isUpperHeading =
      line.length >= 6 &&
      line.length <= 80 &&
      line === line.toUpperCase() &&
      /[A-ZÀÈÉÌÒÙ]/.test(line);

    const looksLikeHeading =
      headingRegex.test(line) ||
      isUpperHeading ||
      (/[:\-–]$/.test(line) && line.length <= 80);

    if (looksLikeHeading) {
      const cleanTitle = line
        .replace(/^(?:u\.?\s*d\.?|unit[àa]\s*(?:didattica)?|modulo|capitolo)\s*\d*\s*[:.\-–]?\s*/i, '')
        .replace(/^(\d{1,2}|[IVX]{1,4})[.)]\s+/, '')
        .replace(/^[\-–:.•]\s*/, '')
        .replace(/\s*[([]\s*\d{1,2}\s*(?:ore|ora|h)\s*[)\]]\s*/i, ' ')
        .replace(/[:\-–]$/, '')
        .trim();
      if (cleanTitle.length >= 3) {
        grouped.push({
          title: cleanTitle,
          term: currentTerm,
          explicitHours: extractHoursFromLine(line),
          bodyLines: [],
        });
        continue;
      }
    }

    if (grouped.length === 0) {
      grouped.push({
        title: line.slice(0, 80),
        term: currentTerm,
        explicitHours: extractHoursFromLine(line),
        bodyLines: [],
      });
    } else {
      grouped[grouped.length - 1].bodyLines.push(line);
    }
  }

  // If flat text produced 1 giant block, split bodyLines cleanly into chunks of 3-4 lines
  let blocks = grouped;
  if (blocks.length === 1 && blocks[0].bodyLines.length >= 6) {
    const flat = [blocks[0].title, ...blocks[0].bodyLines];
    blocks = [];
    const chunkSize = Math.max(2, Math.ceil(flat.length / 6));
    for (let i = 0; i < flat.length; i += chunkSize) {
      const slice = flat.slice(i, i + chunkSize);
      const ratio = i / flat.length;
      blocks.push({
        title: slice[0].slice(0, 85),
        term: ratio < 0.38 ? 'trimestre' : 'pentamestre',
        explicitHours: extractHoursFromLine(slice[0]),
        bodyLines: slice.slice(1),
      });
    }
  }

  // Cap at max 12 units by merging tail if overly fragmented
  if (blocks.length > 12) {
    const merged: typeof blocks = [];
    const step = Math.ceil(blocks.length / 10);
    for (let i = 0; i < blocks.length; i += step) {
      const group = blocks.slice(i, i + step);
      merged.push({
        title: group[0].title,
        term: group[0].term,
        explicitHours: group.reduce((s, g) => s + (g.explicitHours ?? 0), 0) || null,
        bodyLines: group.flatMap((g, idx) =>
          idx === 0 ? g.bodyLines : [g.title, ...g.bodyLines],
        ),
      });
    }
    blocks = merged;
  }

  // If no explicit trimestre/pentamestre split occurred, assign first ~38% to trimestre, rest to pentamestre
  const hasBothTerms =
    blocks.some((b) => b.term === 'trimestre') &&
    blocks.some((b) => b.term === 'pentamestre');
  if (!hasBothTerms && blocks.length >= 2) {
    const splitIdx = Math.max(1, Math.round(blocks.length * 0.38));
    blocks = blocks.map((b, idx) => ({
      ...b,
      term: idx < splitIdx ? 'trimestre' : 'pentamestre',
    }));
  }

  const annualTargetHours = Math.max(24, Math.round((weeklyHours || 3) * 30));
  const avgHours = Math.max(6, Math.round(annualTargetHours / Math.max(1, blocks.length)));

  return blocks.map((b, idx) => {
    const plannedHours = b.explicitHours ?? avgHours;
    const cleanBullets = b.bodyLines
      .map((l) => l.replace(/^[•\-–*]\s*/, '').trim())
      .filter((l) => l.length >= 3);

    const subtopicSource =
      cleanBullets.length > 0 ? cleanBullets.slice(0, 6) : [b.title];
    const perSubHours = Math.max(
      1,
      Math.round(plannedHours / Math.max(1, subtopicSource.length)),
    );

    const explanationLines = cleanBullets.filter(
      (l) => !/\b(eserciz|problem|sched|laboratorio|verifica)\b/i.test(l),
    );
    const exerciseLines = cleanBullets.filter((l) =>
      /\b(eserciz|problem|sched|laboratorio|verifica)\b/i.test(l),
    );

    const explanationSummary =
      explanationLines.slice(0, 3).join('; ') ||
      `Spiegazione e inquadramento teorico di "${b.title}" (${subject}).`;
    const exercisesSummary =
      exerciseLines.slice(0, 3).join('; ') ||
      `Esercitazioni guidate, applicazioni pratiche e verifica formativa su "${b.title}".`;

    const subtopics = subtopicSource.map((subTitle, sIdx) => ({
      title: subTitle.slice(0, 95),
      explanation: `Trattazione e analisi guidata: ${subTitle}.`,
      exercises:
        exerciseLines[sIdx] ||
        `Esercizi applicativi e consolidamento su ${subTitle.slice(0, 50)}.`,
      estimatedHours: perSubHours,
    }));

    return {
      title: b.title,
      term: b.term,
      plannedHours,
      priority: idx === blocks.length - 1 ? 'approfondimento' : idx < 2 ? 'essenziale' : 'standard',
      prerequisites: idx > 0 ? [blocks[idx - 1].title] : [],
      explanationSummary,
      exercisesSummary,
      subtopics,
    };
  });
}


/* ------------------------------------------------------------------ */
/* Piani "lezione per lezione" (unità con codice e righe numerate)     */
/* ------------------------------------------------------------------ */

const MONTHS: Record<string, number> = {
  gen: 1, gennaio: 1, feb: 2, febbraio: 2, mar: 3, marzo: 3, apr: 4, aprile: 4,
  mag: 5, maggio: 5, giu: 6, giugno: 6, lug: 7, luglio: 7, ago: 8, agosto: 8,
  set: 9, settembre: 9, ott: 10, ottobre: 10, nov: 11, novembre: 11, dic: 12, dicembre: 12,
};
const MONTH_RE =
  'gen(?:naio)?|feb(?:braio)?|mar(?:zo)?|apr(?:ile)?|mag(?:gio)?|giu(?:gno)?|lug(?:lio)?|ago(?:sto)?|set(?:tembre)?|ott(?:obre)?|nov(?:embre)?|dic(?:embre)?';
const WEEKDAY_RE = '(?:lun|mar|mer|gio|ven|sab)(?:ed[iì]|ted[iì]|coled[iì]|ved[iì]|erd[iì]|ato)?\\.?';
/** Codice di unità: A3, A10, G2a, A-R, G-R... */
const CODE_RE = '[A-Z]{1,3}(?:\\d{1,2}[a-z]?|-[A-Z]{1,2})';

/** Data ISO per giorno/mese nell'anno scolastico che inizia a `schoolYearStart`. */
function resolveSchoolDate(day: number, month: number, schoolYearStart?: string): string | undefined {
  if (!schoolYearStart || !month || day < 1 || day > 31) return undefined;
  const startYear = Number(schoolYearStart.slice(0, 4));
  const startMonth = Number(schoolYearStart.slice(5, 7));
  const year = month >= startMonth || month >= 8 ? startYear : startYear + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Legge "Corrispondenza settimane-date: 1 = 14 set, 16 = 7–8 gen, ..." */
function parseWeekDates(text: string, schoolYearStart?: string): Map<number, string> {
  const map = new Map<number, string>();
  const flat = text.replace(/\s+/g, ' ');
  const re = new RegExp(`(\\d{1,2})\\s*=\\s*(\\d{1,2})(?:\\s*[–—-]\\s*\\d{1,2})?\\s+(${MONTH_RE})\\b`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(flat))) {
    const week = Number(m[1]);
    const iso = resolveSchoolDate(Number(m[2]), MONTHS[m[3].toLowerCase()], schoolYearStart);
    if (iso && !map.has(week)) map.set(week, iso);
  }
  return map;
}

// "A4 – Titolo (15 lezioni)" anche con note: "(15 lezioni + verifica di recupero, 18 gennaio – 26 febbraio)"
const UNIT_HEADING = new RegExp(
  `^(${CODE_RE})\\s*[–—-]\\s*(.{3,160}?)\\s*\\(\\s*(\\d{1,3})\\s*(?:lezioni|lezione|ore|h)\\b[^)]*\\)\\s*$`,
);
// Sezione senza codice: "Recupero curriculare (8–15 gennaio, 6 ore, solo algebra)"
const UNCODED_HEADING = /^([A-ZÀ-Ý][^()]{3,80}?)\s*\(([^)]*?)\b(\d{1,3})\s*(?:lezioni|ore)\b[^)]*\)\s*$/;
const TRACK_HEADING =
  /^([A-ZÀ-Ý][\p{L}' ]{2,40}?)\s*\(\s*(\d{1,2})\s*or[ae]\s*(?:a|alla|per|di)?\s*settiman[ae][^)]*\)\s*$/u;
/** "36 8 Insiemi..." oppure "57 16 (ven 8/1) Correzione..." */
const LESSON_ROW_WEEK = new RegExp(
  `^(\\d{1,3})(?:\\s*[–—-]\\s*(\\d{1,3}))?\\s+(\\d{1,2})(?:\\s*[–—-]\\s*\\d{1,2})?(?:\\s*\\(\\s*${WEEKDAY_RE}\\s*(\\d{1,2})\\/(\\d{1,2})\\s*\\))?\\s+(.+)$`,
  'i',
);
/** "14 gio 1/10 Verifica su N e Z" */
const LESSON_ROW_DATE = new RegExp(`^(\\d{1,3})\\s+${WEEKDAY_RE}\\s+(\\d{1,2})\\/(\\d{1,2})\\s+(.+)$`, 'i');
const PAGE_FOOTER = /^\d{1,3}\s*\/\s*\d{1,3}$/;
const TABLE_HEADER = /^n\.?\s*(?:sett\.?|data)\s*lezione$/i;

interface PlanLesson {
  num: number;
  week?: number;
  date?: string;
  count: number;
  text: string;
}
interface PlanUnit {
  code: string;
  /** Sezione senza codice nel documento (il codice è solo interno). */
  uncoded?: boolean;
  title: string;
  trackIndex: number;
  lessons: PlanLesson[];
}

const isTestText = (t: string) =>
  /^(verifica|prova\s+(?:scritta|orale|pratica|di\s+recupero)|compito\s+in\s+classe|interrogazion[ei]\s+programmat)/i.test(t.trim()) ||
  /\bvalutat[oa]\b/i.test(t);
/** Attività di gruppo (lavori di gruppo, gare a squadre): restano lezioni, non diventano verifiche. */
const isGroupActivity = (t: string) =>
  /\b(lavor[oi] di gruppo|di gruppo|a squadre|in squadra|cooperativ[oa]|peer)\b/i.test(t);
const isWholeCorrection = (t: string) =>
  /^correzione(?:\s+della\s+verifica)?(?:\s+e\s+recupero)?\s*\.?$/i.test(t.trim());
const PARTIAL_CORRECTION = new RegExp(
  `^correzione\\b(?:\\s+della\\s+verifica)?(?:\\s+(${CODE_RE}))?\\s*(?:\\((mezz[’']ora|\\d{1,2}\\s*(?:min|minuti|'|’))\\))?\\s*(?:[;,:.]|\\s+e\\s+)\\s*(.+)$`,
  'i',
);
const isMarginText = (t: string) => /^margine\b/i.test(t.trim());
const isPracticeText = (t: string) =>
  /^(esercitazione|esercizi|laboratorio|lavoro di gruppo|problemi|gara)\b/i.test(t.trim()) ||
  isGroupActivity(t);
const testKindOf = (t: string): 'scritta' | 'orale' | 'pratica' =>
  /laboratorio|lavoro di gruppo|gara|pratic/i.test(t) ? 'pratica' : /orale|interrogazion/i.test(t) ? 'orale' : 'scritta';

/** Legge le unità del dettaglio lezione per lezione. */
function parseDetail(lines: string[], schoolYearStart?: string) {
  const tracks: string[] = [];
  const units: PlanUnit[] = [];
  let current: PlanUnit | null = null;
  let lastWasRow = false;

  for (const line of lines) {
    if (PAGE_FOOTER.test(line) || TABLE_HEADER.test(line)) continue;
    const track = line.match(TRACK_HEADING);
    if (track && !LESSON_ROW_WEEK.test(line)) {
      tracks.push(track[1].trim());
      current = null;
      lastWasRow = false;
      continue;
    }
    const heading = line.match(UNIT_HEADING);
    if (heading) {
      current = {
        code: heading[1],
        title: heading[2].replace(/[,;:\s]+$/, '').trim(),
        trackIndex: Math.max(0, tracks.length - 1),
        lessons: [],
      };
      units.push(current);
      lastWasRow = false;
      continue;
    }
    // Sezione senza codice seguita da una tabella di lezioni
    const uncoded = line.match(UNCODED_HEADING);
    if (uncoded && !TRACK_HEADING.test(line)) {
      const idx = lines.indexOf(line);
      const ahead = lines.slice(idx + 1, idx + 4);
      if (ahead.some((l) => TABLE_HEADER.test(l))) {
        const title = uncoded[1].trim();
        const code = title
          .split(/\s+/)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('')
          .slice(0, 3);
        current = {
          code: `${code || 'U'}${units.length + 1}`,
          uncoded: true,
          title,
          trackIndex: Math.max(0, tracks.length - 1),
          lessons: [],
        };
        units.push(current);
        lastWasRow = false;
        continue;
      }
    }
    if (current) {
      const byDate = line.match(LESSON_ROW_DATE);
      if (byDate) {
        current.lessons.push({
          num: Number(byDate[1]),
          date: resolveSchoolDate(Number(byDate[2]), Number(byDate[3]), schoolYearStart),
          count: 1,
          text: byDate[4].trim(),
        });
        lastWasRow = true;
        continue;
      }
      const byWeek = line.match(LESSON_ROW_WEEK);
      if (byWeek) {
        const from = Number(byWeek[1]);
        const to = byWeek[2] ? Number(byWeek[2]) : from;
        current.lessons.push({
          num: from,
          week: Number(byWeek[3]),
          date:
            byWeek[4] && byWeek[5]
              ? resolveSchoolDate(Number(byWeek[4]), Number(byWeek[5]), schoolYearStart)
              : undefined,
          count: Math.max(1, Math.min(10, to - from + 1)),
          text: byWeek[6].trim(),
        });
        lastWasRow = true;
        continue;
      }
      // Testo che va a capo: continua la lezione precedente
      if (lastWasRow && /^[a-zà-ý(0-9]/.test(line) && current.lessons.length > 0) {
        const last = current.lessons[current.lessons.length - 1];
        last.text = `${last.text} ${line}`.trim();
        continue;
      }
    }
    lastWasRow = false;
  }

  // Senza intestazioni "Nome (N ore a settimana)" per ogni filone, i filoni si ricavano
  // dal prefisso dei codici (A… / G…) e il nome dalla riga di sezione che li precede.
  if (tracks.length < 2) {
    const prefixOf = (code: string) => code.replace(/[\d-].*$/, '');
    const byPrefix = new Map<string, PlanUnit[]>();
    for (const u of units) {
      const list = byPrefix.get(prefixOf(u.code)) ?? [];
      list.push(u);
      byPrefix.set(prefixOf(u.code), list);
    }
    const prefixes = [...byPrefix.entries()].filter(([, l]) => l.length >= 2).map(([p]) => p);
    if (prefixes.length >= 2) {
      const skip = /^(trimestre|pentamestre|gennaio\b.*|quadrimestre.*|criteri|quadro annuale|se si è in ritardo)$/i;
      const labelFor = (u: PlanUnit): string => {
        const idx = lines.findIndex((l) => UNIT_HEADING.test(l) && l.startsWith(u.code));
        for (let j = idx - 1; j >= 0 && j >= idx - 8; j--) {
          const cand = lines[j].replace(/\s*\(.*\)\s*$/, '').trim();
          if (skip.test(cand) || UNIT_HEADING.test(lines[j])) continue;
          if (/^[A-ZÀ-Ý][\p{L}' ]{2,30}$/u.test(cand) && cand.split(' ').length <= 3) return cand;
        }
        return `Filone ${prefixOf(u.code)}`;
      };
      tracks.length = 0;
      prefixes.forEach((p, i) => {
        const first = byPrefix.get(p)![0];
        tracks.push(labelFor(first));
        for (const u of units) if (prefixOf(u.code) === p) u.trackIndex = i;
      });
      for (const u of units) {
        if (!prefixes.includes(prefixOf(u.code))) u.trackIndex = 0;
      }
    }
  }
  return { tracks, units };
}

interface OverviewUnit {
  code: string;
  title: string;
  lessons: number;
  startDate?: string;
}

/** Legge la tabella riassuntiva (unità, lezioni, settimane, periodo), anche se va a capo. */
function parseOverview(lines: string[], schoolYearStart?: string): OverviewUnit[] {
  // Ricompone le righe della tabella spezzate su più linee
  const rowStart = new RegExp(`^(${CODE_RE})\\s+(?![–—-])`);
  const stop = /^(trimestre|gennaio|pentamestre|quadrimestre|margine|settimane|algebra|geometria|unità\s+lezioni|n\.\s)/i;
  const rows: string[] = [];
  let buf: string | null = null;
  for (const line of lines) {
    if (UNIT_HEADING.test(line) || PAGE_FOOTER.test(line) || stop.test(line)) {
      if (buf) rows.push(buf);
      buf = null;
      continue;
    }
    if (rowStart.test(line)) {
      if (buf) rows.push(buf);
      buf = line;
    } else if (buf !== null) {
      buf = `${buf} ${line}`;
    }
    if (buf && buf.length > 400) {
      rows.push(buf);
      buf = null;
    }
  }
  if (buf) rows.push(buf);

  const re = new RegExp(
    `^(${CODE_RE})\\s+(.+?)\\s+(\\d{1,3})\\s+\\d{1,2}(?:\\s*[–—-]\\s*\\d{1,2})?\\s+(\\d{1,2})(?:\\s+(${MONTH_RE}))?\\s*[–—-]\\s*\\d{1,2}\\s+(${MONTH_RE})\\b`,
    'i',
  );
  const out: OverviewUnit[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const m = row.match(re);
    if (!m) continue;
    const title = m[2].replace(/[,;:\s]+$/, '').trim();
    const key = `${m[1]}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      code: m[1],
      title,
      lessons: Number(m[3]),
      startDate: resolveSchoolDate(Number(m[4]), MONTHS[(m[5] ?? m[6]).toLowerCase()], schoolYearStart),
    });
  }
  return out;
}

function titleWords(t: string): Set<string> {
  return new Set(
    t
      .toLowerCase()
      .replace(/[^\p{L}\d ]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3 && !['completamento', 'ripasso', 'introduzione'].includes(w)),
  );
}

function titleSimilarity(a: string, b: string): number {
  const wa = titleWords(a);
  const wb = titleWords(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  const common = [...wb].filter((w) => wa.has(w)).length;
  return common / Math.min(wa.size, wb.size);
}

/**
 * Riconosce i piani con unità del tipo "A3 – Titolo (5 lezioni)" seguite da righe
 * "N. Sett. Lezione" o "N. Data Lezione", e/o una tabella riassuntiva delle unità.
 * Restituisce null se il documento non ha questa forma.
 */
export function parseLessonPlanText(
  rawText: string,
  options: { schoolYearStart?: string } = {},
): ExtractedUnitDraft[] | null {
  const rawLines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
  // Ricompone i titoli di unità spezzati su più righe ("... (15 lezioni + verifica, 18 gennaio – 26" / "febbraio)")
  const lines: string[] = [];
  const unitStart = new RegExp(`^(${CODE_RE})\\s*[–—-]\\s*\\S`);
  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i];
    const open = (t: string) => (t.match(/\(/g) ?? []).length - (t.match(/\)/g) ?? []).length;
    if ((unitStart.test(line) || /^[A-ZÀ-Ý][^()]{3,80}\(/.test(line)) && open(line) > 0) {
      let j = i + 1;
      while (j < rawLines.length && j <= i + 2 && open(line) > 0 && rawLines[j].length < 80) {
        line = `${line} ${rawLines[j]}`;
        j++;
      }
      if (open(line) === 0) i = j - 1;
      else line = rawLines[i];
    }
    lines.push(line);
  }

  const weekDates = parseWeekDates(rawText, options.schoolYearStart);
  const detail = parseDetail(lines, options.schoolYearStart);
  const overview = parseOverview(lines, options.schoolYearStart);
  const detailUnits = detail.units.filter((u) => u.lessons.length > 0);
  const lessonCount = detailUnits.reduce((s, u) => s + u.lessons.length, 0);
  const hasDetail = detailUnits.length >= 2 && lessonCount >= detailUnits.length * 2;
  if (!hasDetail && overview.length < 2) return null;

  const useTracks = detail.tracks.length >= 2;
  const trackFields = (trackIndex: number | undefined) =>
    useTracks && trackIndex !== undefined
      ? {
          track: (trackIndex === 0 ? 'primary' : 'secondary') as 'primary' | 'secondary',
          trackLabel: detail.tracks[trackIndex],
        }
      : {};
  const lessonDate = (l: PlanLesson) => l.date ?? (l.week !== undefined ? weekDates.get(l.week) : undefined);

  // 1. Abbina ogni unità del dettaglio alla riga del quadro (stesso codice, titolo compatibile)
  const usedOverview = new Set<OverviewUnit>();
  const matchFor = new Map<PlanUnit, OverviewUnit>();
  const staleDetail = new Set<PlanUnit>();
  for (const u of detailUnits) {
    const candidates = overview.filter((o) => o.code === u.code && !usedOverview.has(o));
    if (candidates.length === 0) continue;
    const best = candidates
      .map((o) => ({ o, sim: titleSimilarity(o.title, u.title) }))
      .sort((a, b) => b.sim - a.sim)[0];
    const lessons = u.lessons.filter((l) => !isMarginText(l.text)).reduce((s, l) => s + l.count, 0);
    const countOk = lessons >= best.o.lessons * 0.7 && lessons <= best.o.lessons * 1.3;
    if (best.sim >= 0.5 && countOk) {
      matchFor.set(u, best.o);
      usedOverview.add(best.o);
    } else if (candidates.length === 1 && best.sim < 0.5) {
      // Dettaglio non allineato al quadro (es. rimasto da una versione precedente)
      staleDetail.add(u);
    } else if (!countOk && best.sim >= 0.5) {
      staleDetail.add(u);
    }
  }

  // Se il dettaglio ha date proprie coerenti con il quadro, le settimane si leggono così come sono;
  // altrimenti si contano dall'inizio dell'unità nel quadro.
  const detailDatesReliable = [...matchFor.entries()].every(([u, o]) => {
    const d = u.lessons.map(lessonDate).find(Boolean);
    if (!d || !o.startDate) return true;
    const diff = Math.abs(new Date(d).getTime() - new Date(o.startDate).getTime()) / 86_400_000;
    return diff <= 10;
  });

  // 2. Verifiche e correzioni lungo la sequenza di ciascun filone
  interface TestRef {
    unit: PlanUnit;
    lesson: PlanLesson;
    draft: ExtractedTestDraft;
    corrLesson?: PlanLesson;
  }
  const testsByUnit = new Map<PlanUnit, TestRef[]>();
  const teachingByUnit = new Map<PlanUnit, PlanLesson[]>();
  const trackIndexes = [...new Set(detailUnits.map((u) => u.trackIndex))];
  for (const ti of trackIndexes) {
    const seq = detailUnits.filter((u) => u.trackIndex === ti && !staleDetail.has(u));
    let lastTest: TestRef | null = null;
    const allTests: TestRef[] = [];
    for (const u of seq) {
      const teaching: PlanLesson[] = [];
      for (const l of u.lessons) {
        const text = l.text.trim();
        if (isMarginText(text)) continue;
        if (isWholeCorrection(text)) {
          if (lastTest) {
            lastTest.draft.correctionLessonAfter = true;
            lastTest.corrLesson = l;
          }
          continue;
        }
        const partial = /^correzione\b/i.test(text) ? text.match(PARTIAL_CORRECTION) : null;
        if (partial) {
          const minutes = partial[2]
            ? /mezz/i.test(partial[2])
              ? 30
              : Math.max(5, Number(partial[2].match(/\d+/)?.[0] ?? 30))
            : 30;
          const target = partial[1]
            ? [...allTests].reverse().find((t) => t.unit.code === partial[1]) ?? lastTest
            : lastTest;
          if (target && !target.draft.correctionLessonAfter) {
            target.draft.correctionMinutes = minutes;
            target.corrLesson = l;
          }
          const rest = partial[3].trim();
          teaching.push({ ...l, text: rest.charAt(0).toUpperCase() + rest.slice(1) });
          continue;
        }
        if (isTestText(text) && isGroupActivity(text)) {
          // Lezione di attività di gruppo: niente verifica in calendario
          const clean = text.replace(/^verifica\s*[:–—-]\s*/i, '').trim();
          teaching.push({ ...l, text: clean.charAt(0).toUpperCase() + clean.slice(1) });
          continue;
        }
        if (isTestText(text)) {
          const ref: TestRef = {
            unit: u,
            lesson: l,
            draft: {
              title: /^verifica\.?$/i.test(text)
                ? `Verifica ${u.uncoded ? u.title : `${u.code} — ${u.title}`}`
                : `${text.replace(/\.$/, '')}${u.uncoded ? '' : ` (${u.code})`}`,
              correctionLessonAfter: false,
              kind: testKindOf(text),
            },
          };
          const list = testsByUnit.get(u) ?? [];
          list.push(ref);
          testsByUnit.set(u, list);
          allTests.push(ref);
          lastTest = ref;
          continue;
        }
        teaching.push(l);
      }
      teachingByUnit.set(u, teaching);
    }
    // Posizione di ogni verifica tra le lezioni del filone nella sua settimana
    const weekCounter = new Map<number, number>();
    for (const u of seq) {
      for (const l of u.lessons) {
        if (l.week === undefined) continue;
        const idx = weekCounter.get(l.week) ?? 0;
        weekCounter.set(l.week, idx + l.count);
        const ref = (testsByUnit.get(u) ?? []).find((t) => t.lesson === l);
        if (ref) ref.draft.weekLessonIndex = idx;
        for (const t of allTests) {
          if (t.corrLesson === l) t.draft.correctionWeekLessonIndex = idx;
        }
      }
    }
  }

  // 3. Costruisce le unità
  const result: ExtractedUnitDraft[] = [];
  const termOf = (date?: string): 'trimestre' | 'pentamestre' => {
    const m = date ? Number(date.slice(5, 7)) : null;
    return m !== null && m >= 1 && m <= 8 ? 'pentamestre' : 'trimestre';
  };

  for (const u of detailUnits) {
    if (staleDetail.has(u)) continue;
    const o = matchFor.get(u);
    const firstDated = u.lessons.find((l) => lessonDate(l));
    const ownStart = firstDated ? lessonDate(firstDated) : undefined;
    const shift =
      o?.startDate && ownStart && !detailDatesReliable
        ? Math.round((new Date(o.startDate).getTime() - new Date(ownStart).getTime()) / 86_400_000 / 7) * 7
        : 0;
    const startDate = shift ? o!.startDate : (ownStart ?? o?.startDate);
    // Settimane senza corrispondenza con le date: si contano dall'inizio dell'unità nel quadro
    const firstWeek = u.lessons.find((l) => l.week !== undefined)?.week;
    const dateOf = (l: PlanLesson): string | undefined =>
      lessonDate(l) ??
      (l.week !== undefined && firstWeek !== undefined && o?.startDate
        ? addDaysIso(o.startDate, (l.week - firstWeek) * 7)
        : undefined);

    const refs = testsByUnit.get(u) ?? [];
    const tests = refs.map((r, i) => {
      const d = dateOf(r.lesson);
      const exact = r.lesson.date && !shift ? r.lesson.date : undefined;
      const cl = r.corrLesson;
      const cd = cl ? dateOf(cl) : undefined;
      return {
        ...r.draft,
        correctionDate: cl?.date && !shift ? cl.date : undefined,
        correctionWeekStartDate: cd && !(cl?.date && !shift) ? addDaysIso(cl?.week !== undefined ? (weekDates.get(cl.week) ?? cd) : cd, shift) : undefined,
        date: exact,
        weekStartDate: d ? addDaysIso(d, shift) : undefined,
        scope: (i === refs.length - 1 ? 'conclusiva' : 'intermedia') as 'conclusiva' | 'intermedia',
      };
    });

    const teaching = teachingByUnit.get(u) ?? [];
    const subtopics = teaching.map((l) => {
      const practice = isPracticeText(l.text);
      return {
        title: l.text.length > 90 ? `${l.text.slice(0, 87)}…` : l.text,
        explanation: practice ? '' : l.text,
        exercises: practice
          ? l.text
          : `Esercizi guidati: ${l.text.charAt(0).toLowerCase()}${l.text.slice(1)}`,
        estimatedHours: l.count,
      };
    });
    if (subtopics.length === 0 && tests.length === 0) continue;
    result.push({
      code: u.uncoded ? undefined : u.code,
      ...trackFields(u.trackIndex),
      startDate,
      tests,
      title: u.uncoded ? u.title : `${u.code} — ${u.title}`,
      term: termOf(startDate),
      plannedHours: Math.max(1, subtopics.reduce((s, x) => s + x.estimatedHours, 0)),
      priority: 'standard',
      prerequisites: [],
      explanationSummary: teaching
        .filter((l) => !isPracticeText(l.text))
        .map((l) => l.text)
        .join('; '),
      exercisesSummary: 'Esercizi guidati in classe dopo ogni spiegazione.',
      subtopics,
    });
  }

  // 4. Unità del quadro senza dettaglio (o con dettaglio non allineato)
  const trackByPrefix = new Map<string, number>();
  for (const d of detailUnits) {
    const prefix = d.code.replace(/[\d-].*$/, '');
    if (!trackByPrefix.has(prefix)) trackByPrefix.set(prefix, d.trackIndex);
  }
  for (const o of overview) {
    if (usedOverview.has(o)) continue;
    const prefix = o.code.replace(/[\d-].*$/, '');
    result.push({
      code: o.code,
      ...trackFields(trackByPrefix.get(prefix)),
      startDate: o.startDate,
      tests: [],
      title: `${o.code} — ${o.title}`,
      term: termOf(o.startDate),
      plannedHours: Math.max(1, o.lessons),
      priority: 'standard',
      prerequisites: [],
      explanationSummary: o.title,
      exercisesSummary: 'Esercizi guidati in classe dopo ogni spiegazione.',
      subtopics: [],
    });
  }

  // Ordine cronologico (a parità di data, prima il filone principale)
  result.sort(
    (a, b) =>
      (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999') ||
      (a.track === 'secondary' ? 1 : 0) - (b.track === 'secondary' ? 1 : 0),
  );

  // Stessa unità divisa in più sezioni (es. "G2" a novembre e "G2 … verifiche" a gennaio):
  // nello stesso periodo si uniscono; a cavallo dei periodi la seconda parte prosegue la prima.
  const firstByCode = new Map<string, ExtractedUnitDraft>();
  const merged: ExtractedUnitDraft[] = [];
  for (const u of result) {
    const first = u.code ? firstByCode.get(u.code) : undefined;
    if (!first) {
      if (u.code) firstByCode.set(u.code, u);
      merged.push(u);
      continue;
    }
    const prev = [...merged].reverse().find((m) => m.code === u.code)!;
    if (prev.term === u.term) {
      prev.subtopics.push(...u.subtopics);
      prev.tests = [...(prev.tests ?? []), ...(u.tests ?? [])];
      prev.plannedHours += u.plannedHours;
      prev.explanationSummary = [prev.explanationSummary, u.explanationSummary].filter(Boolean).join('; ');
      continue;
    }
    const tests = (u.tests ?? []).map((t) => ({ ...t, title: t.title.split(u.title).join(first.title) }));
    merged.push({ ...u, title: first.title, tests, continuesPrevious: true });
  }
  return merged.length >= 2 ? merged : null;
}

/**
 * Lettura senza AI: prima prova il formato "lezione per lezione",
 * poi il metodo generico.
 */
export function parseSyllabusText(
  rawText: string,
  subject: string,
  weeklyHours: number,
  options: { schoolYearStart?: string } = {},
): ExtractedUnitDraft[] {
  return (
    parseLessonPlanText(rawText, options) ??
    parsePdfTextDeterministically(rawText, subject, weeklyHours)
  );
}
