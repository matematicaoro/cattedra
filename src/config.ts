/**
 * Versione di prova "solo browser" (build con VITE_STANDALONE=true):
 * niente server, niente sincronizzazione, dati salvati solo in questo browser.
 */
export const STANDALONE = import.meta.env.VITE_STANDALONE === 'true';

export const STANDALONE_SERVER_MESSAGE =
  'Funzione non disponibile nella versione di prova online: serve la versione installata con il server (e la chiave Gemini per l’AI).';

/** Etichetta della build di prova (impostata con VITE_BUILD_LABEL). */
export const BUILD_LABEL: string = import.meta.env.VITE_BUILD_LABEL ?? '';
