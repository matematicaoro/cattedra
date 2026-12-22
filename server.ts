import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { extractText, getDocumentProxy } from 'unpdf';
import { parseSyllabusText } from './src/engine/pdfParser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, '.data');
const SYNC_STORE_FILE = path.join(DATA_DIR, 'sync-workspaces.json');

type CollectionName =
  | 'classes'
  | 'units'
  | 'lessons'
  | 'assessments'
  | 'holidays'
  | 'commitments';
const COLLECTIONS: CollectionName[] = [
  'classes',
  'units',
  'lessons',
  'assessments',
  'holidays',
  'commitments',
];

interface SyncRecord {
  id: string;
  updatedAt: number;
  version: number;
  deleted?: boolean;
  [key: string]: unknown;
}

type WorkspaceBucket = Record<CollectionName, Record<string, SyncRecord>>;
type WorkspaceStore = Record<string, WorkspaceBucket>;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadStoreFromDisk(): WorkspaceStore {
  ensureDataDir();
  if (!fs.existsSync(SYNC_STORE_FILE)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(SYNC_STORE_FILE, 'utf-8');
    return JSON.parse(raw) as WorkspaceStore;
  } catch {
    return {};
  }
}

function persistStoreToDisk(store: WorkspaceStore) {
  ensureDataDir();
  fs.writeFileSync(SYNC_STORE_FILE, JSON.stringify(store), 'utf-8');
}

const syncStore: WorkspaceStore = loadStoreFromDisk();

function getBucket(syncCode: string): WorkspaceBucket {
  if (!syncStore[syncCode]) {
    syncStore[syncCode] = {
      classes: {},
      units: {},
      lessons: {},
      assessments: {},
      holidays: {},
      commitments: {},
    };
  }
  // Spazi creati con versioni precedenti: aggiunge le collezioni mancanti
  for (const col of COLLECTIONS) {
    if (!syncStore[syncCode][col]) syncStore[syncCode][col] = {};
  }
  return syncStore[syncCode];
}

// Connected SSE clients per syncCode
interface SseClient {
  deviceId: string;
  res: express.Response;
}
const sseClients = new Map<string, Set<SseClient>>();

function broadcastSyncUpdate(syncCode: string, sourceDeviceId: string) {
  const clients = sseClients.get(syncCode);
  if (!clients) return;
  const data = JSON.stringify({ sourceDeviceId, timestamp: Date.now() });
  for (const client of clients) {
    try {
      client.res.write(`event: sync_update\ndata: ${data}\n\n`);
    } catch {
      // ignore broken pipe
    }
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

function formatFriendlyAiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return {
      status: 503,
      message:
        'Il modello AI è momentaneamente sovraccarico per traffico elevato (503). Riprova tra qualche secondo.',
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Limite temporaneo di richieste AI raggiunto (429). Attendi qualche secondo prima di riprovare.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message:
        'Chiave API Gemini non valida o non autorizzata. Verifica GEMINI_API_KEY nel pannello Settings > Secrets.',
    };
  }
  return {
    status: 500,
    message: raw.startsWith('{')
      ? 'Errore temporaneo durante la comunicazione con il servizio AI. Riprova.'
      : raw,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('503 UNAVAILABLE: Timeout attesa risposta AI'));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function generateWithRetryAndFallback(
  ai: GoogleGenAI,
  requestFactory: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0],
) {
  const sequence: Array<{ model: string; backoffMs: number }> = [
    { model: 'gemini-4-hydrogen', backoffMs: 1200 },
    { model: 'gemini-3.1-flash-lite', backoffMs: 2500 },
    { model: 'gemini-4-hydrogen', backoffMs: 4000 },
    { model: 'gemini-3.1-flash-lite', backoffMs: 0 },
  ];
  let lastError: unknown;

  for (let i = 0; i < sequence.length; i++) {
    const step = sequence[i];
    try {
      return await withTimeout(
        ai.models.generateContent(requestFactory(step.model)),
        30000,
      );
    } catch (err) {
      lastError = err;
      if (!isTransientAiError(err)) {
        throw err;
      }
      if (step.backoffMs > 0 && i < sequence.length - 1) {
        await sleep(step.backoffMs);
      }
    }
  }

  throw lastError;
}


async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  // 1. Parse annual syllabus PDF via Gemini with retry + fallback
  app.post('/api/syllabus/parse-pdf', async (req, res) => {
    try {
      const {
        pdfBase64,
        fileName,
        subject,
        className,
        weeklyHours,
      } = req.body as {
        pdfBase64?: string;
        fileName?: string;
        subject?: string;
        className?: string;
        weeklyHours?: number;
      };

      if (!pdfBase64) {
        res.status(400).json({ error: 'File PDF mancante nella richiesta.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Chiave API Gemini non configurata nel server. Configura GEMINI_API_KEY nelle impostazioni Secrets.',
        });
        return;
      }

      const cleanBase64 = pdfBase64.includes(',')
        ? pdfBase64.split(',')[1]
        : pdfBase64;

      const prompt = [
        `Analizza il PDF della programmazione annuale allegato (${fileName || 'programmazione.pdf'}) per la classe "${className || 'Classe'}" nella materia "${subject || 'Disciplina'}" (${weeklyHours || 3} ore settimanali).`,
        `Suddividi il programma in Unità Didattiche ordinate cronologicamente lungo l'anno scolastico (distribuite tra "trimestre" da settembre a dicembre e "pentamestre" da gennaio a giugno).`,
        `Per ogni Unità Didattica indica:`,
        `- title: titolo chiaro dell'unità`,
        `- term: "trimestre" oppure "pentamestre"`,
        `- plannedHours: numero intero realistico di ore totali (coerente con ${weeklyHours || 3}h/settimana)`,
        `- priority: "essenziale" (argomento fondante/prerequisito), "standard", oppure "approfondimento" (sacrificabile o condensabile in caso di ritardo)`,
        `- prerequisites: lista di titoli di unità propedeutiche precedenti`,
        `- explanationSummary: sintesi della parte di spiegazione teorica`,
        `- exercisesSummary: sintesi delle esercitazioni previste`,
        `- subtopics: suddivisione lezione per lezione (sotto-argomenti da 1 a 4 ore ciascuno) con "title", "explanation" (spiegazione operativa per il docente), "exercises" (esercizi pratici da svolgere in classe o assegnare), "estimatedHours".`,
        `Rispondi esclusivamente in italiano aderendo allo schema JSON.`,
      ].join('\n');

      const response = await generateWithRetryAndFallback(ai, (model) => ({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: cleanBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          ...(model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          systemInstruction:
            'Sei un coordinatore didattico esperto della scuola italiana. Estrai con precisione unità didattiche, ore, prerequisiti, spiegazioni ed esercizi lezione per lezione da programmazioni annuali PDF.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['units'],
            properties: {
              units: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: [
                    'title',
                    'term',
                    'plannedHours',
                    'priority',
                    'explanationSummary',
                    'exercisesSummary',
                    'subtopics',
                  ],
                  properties: {
                    title: { type: Type.STRING },
                    term: { type: Type.STRING },
                    plannedHours: { type: Type.NUMBER },
                    priority: { type: Type.STRING },
                    prerequisites: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    explanationSummary: { type: Type.STRING },
                    exercisesSummary: { type: Type.STRING },
                    subtopics: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        required: ['title', 'explanation', 'exercises', 'estimatedHours'],
                        properties: {
                          title: { type: Type.STRING },
                          explanation: { type: Type.STRING },
                          exercises: { type: Type.STRING },
                          estimatedHours: { type: Type.NUMBER },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }));

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as { units?: unknown[] };
      res.json({ units: parsed.units ?? [] });
    } catch (err) {
      console.error('PDF parse error:', err);
      const formatted = formatFriendlyAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 1b. Deterministic local PDF text extraction fallback (no AI call, explicit user choice)
  app.post('/api/syllabus/parse-pdf-local', async (req, res) => {
    try {
      const { pdfBase64, subject, weeklyHours } = req.body as {
        pdfBase64?: string;
        subject?: string;
        weeklyHours?: number;
      };
      if (!pdfBase64) {
        res.status(400).json({ error: 'File PDF mancante nella richiesta.' });
        return;
      }

      const cleanBase64 = pdfBase64.includes(',')
        ? pdfBase64.split(',')[1]
        : pdfBase64;
      const bytes = new Uint8Array(Buffer.from(cleanBase64, 'base64'));
      const doc = await getDocumentProxy(bytes);
      const { text } = await extractText(doc, { mergePages: true });
      const extractedText = String(text || '').trim();

      if (extractedText.length < 25) {
        res.status(422).json({
          error:
            'Il PDF non contiene testo selezionabile (probabilmente è una scansione immagine). Riprova con il modello AI tra qualche istante oppure aggiungi le unità manualmente.',
        });
        return;
      }

      const units = parseSyllabusText(
        extractedText,
        subject || 'Disciplina',
        Number(weeklyHours) || 3,
      );

      res.json({
        units,
        extractedCharCount: extractedText.length,
        source: 'local_pdf_text',
      });
    } catch (err) {
      console.error('Local PDF parse error:', err);
      res.status(500).json({
        error:
          'Impossibile leggere il testo interno del PDF. Verifica che il file non sia protetto da password.',
      });
    }
  });

  // 2. Pedagogical recovery priority suggestions when schedule falls behind
  app.post('/api/syllabus/recovery-advice', async (req, res) => {
    try {
      const { className, subject, hoursDeficit, priorityQueue, upcomingTests } =
        req.body as {
          className: string;
          subject: string;
          hoursDeficit: number;
          priorityQueue: unknown[];
          upcomingTests: unknown[];
        };

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Chiave API Gemini non configurata nel server. Configura GEMINI_API_KEY nelle impostazioni Secrets.',
        });
        return;
      }

      const response = await generateWithRetryAndFallback(ai, (model) => ({
        model,
        contents: JSON.stringify({
          classe: className,
          materia: subject,
          oreDiRitardo: hoursDeficit,
          codaPriorita: priorityQueue,
          verificheImminenti: upcomingTests,
        }),
        config: {
          systemInstruction:
            'Sei un tutor metodologico per docenti. Analizza il ritardo didattico e restituisci un piano pratico in JSON con 3 consigli operativi sintetici su quali concetti essenziali spiegare subito nelle sessioni di recupero e quali esercizi selezionare per arrivare pronti alle verifiche.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              strategySteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              condensedSuggestion: { type: Type.STRING },
            },
          },
        },
      }));

      const rawText = (response.text ?? '{}').trim();
      res.json(JSON.parse(rawText));
    } catch (err) {
      console.error('Recovery advice error:', err);
      const formatted = formatFriendlyAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Multi-device sync: PULL delta
  app.get('/api/sync/pull', (req, res) => {
    const syncCode = String(req.query.syncCode || 'docente-demo-2026');
    const since = Number(req.query.since || 0);
    const bucket = getBucket(syncCode);
    const serverTimestamp = Date.now();

    const collections: Partial<Record<CollectionName, SyncRecord[]>> = {};
    for (const col of COLLECTIONS) {
      const items = Object.values(bucket[col]).filter(
        (rec) => rec.updatedAt > since,
      );
      if (items.length > 0) {
        collections[col] = items;
      }
    }

    res.json({ serverTimestamp, collections });
  });

  // 4. Multi-device sync: PUSH mutations with LWW conflict resolution
  app.post('/api/sync/push', (req, res) => {
    const { syncCode, deviceId, mutations } = req.body as {
      syncCode?: string;
      deviceId?: string;
      mutations?: Array<{
        entityType: CollectionName;
        entityId: string;
        operation: 'upsert' | 'delete';
        payload: SyncRecord;
      }>;
    };

    if (!syncCode || !Array.isArray(mutations)) {
      res.status(400).json({ error: 'Payload sync non valido.' });
      return;
    }

    const bucket = getBucket(syncCode);
    let applied = 0;

    for (const m of mutations) {
      if (!COLLECTIONS.includes(m.entityType) || !m.payload?.id) continue;
      const colStore = bucket[m.entityType];
      const existing = colStore[m.payload.id];
      const incoming = m.payload;

      const shouldApply =
        !existing ||
        incoming.version > existing.version ||
        (incoming.version === existing.version &&
          incoming.updatedAt >= existing.updatedAt);

      if (shouldApply) {
        colStore[incoming.id] = {
          ...incoming,
          deleted: m.operation === 'delete' ? true : Boolean(incoming.deleted),
        };
        applied++;
      }
    }

    if (applied > 0) {
      persistStoreToDisk(syncStore);
      broadcastSyncUpdate(syncCode, deviceId || 'unknown');
    }

    res.json({ ok: true, applied, serverTimestamp: Date.now() });
  });

  // 5. Multi-device sync: Real-time SSE stream
  app.get('/api/sync/stream', (req, res) => {
    const syncCode = String(req.query.syncCode || 'docente-demo-2026');
    const deviceId = String(req.query.deviceId || 'unknown');

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: connected\ndata: ${JSON.stringify({ syncCode })}\n\n`);

    let clients = sseClients.get(syncCode);
    if (!clients) {
      clients = new Set();
      sseClients.set(syncCode, clients);
    }
    const client: SseClient = { deviceId, res };
    clients.add(client);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: keepalive\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      clients?.delete(client);
    });
  });

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cattedra server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
