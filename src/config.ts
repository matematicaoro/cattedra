/**
 * Versione di prova "solo browser" (build con VITE_STANDALONE=true):
 * niente server, niente sincronizzazione, dati salvati solo in questo browser.
 */
export const STANDALONE = import.meta.env.VITE_STANDALONE === 'true';

export const STANDALONE_SERVER_MESSAGE =
  'Funzione non disponibile nella versione di prova online: serve la versione installata con il server (e la chiave Gemini per l’AI).';

/** Etichetta della build di prova (impostata con VITE_BUILD_LABEL). */
export const BUILD_LABEL: string = import.meta.env.VITE_BUILD_LABEL ?? '';

/** Sito pubblicato (es. GitHub Pages, build con VITE_SITE=pages): solo browser, senza server. */
export const WEB_SITE = import.meta.env.VITE_SITE === 'pages';

/**
 * Il download diretto dei file è bloccato solo quando l'app gira dentro un riquadro protetto
 * (la versione di prova dentro Claude). Su un sito normale, come GitHub Pages, funziona.
 */
export const CAN_DOWNLOAD =
  !STANDALONE || (typeof window !== 'undefined' && window.self === window.top);
