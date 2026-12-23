import type { ParallelTrackDayMode, TrackPeriodOverride } from '../types/domain';

type TrackDayConfig = {
  dayAssignments: Partial<Record<1 | 2 | 3 | 4 | 5 | 6, ParallelTrackDayMode>>;
  periodOverrides?: TrackPeriodOverride[];
};

/** Periodo con tutte le ore a un filone che contiene la data, se c'è. */
export function periodOverrideOn(
  cfg: Pick<TrackDayConfig, 'periodOverrides'> | null | undefined,
  date: string,
): TrackPeriodOverride | undefined {
  return cfg?.periodOverrides?.find((p) => p.from && p.to && date >= p.from && date <= p.to);
}

/**
 * Filone di un giorno: prima i periodi con tutte le ore a un filone,
 * poi l'assegnazione del giorno della settimana.
 */
export function trackModeOn(cfg: TrackDayConfig, date: string): ParallelTrackDayMode {
  const o = periodOverrideOn(cfg, date);
  if (o) return o.track;
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay() as 1 | 2 | 3 | 4 | 5 | 6;
  return cfg.dayAssignments[wd] ?? 'alternato';
}

/** Tiene solo i periodi validi (date presenti e in ordine), ordinati per data. */
export function cleanPeriodOverrides(list: TrackPeriodOverride[] | undefined): TrackPeriodOverride[] {
  return (list ?? [])
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.from) && /^\d{4}-\d{2}-\d{2}$/.test(p.to) && p.from <= p.to)
    .map((p): TrackPeriodOverride => ({ from: p.from, to: p.to, track: p.track === 'secondary' ? 'secondary' : 'primary' }))
    .sort((a, b) => a.from.localeCompare(b.from));
}
