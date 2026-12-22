import type { DidacticUnit } from '../types/domain';

/**
 * Un'unità a cavallo dei periodi è salvata in due parti (una per periodo) perché il motore
 * pianifica ogni periodo separatamente; per l'insegnante resta una sola unità.
 */
export const isContinuation = (u: DidacticUnit) => Boolean(u.continuationOf);

/** Le unità da mostrare negli elenchi: senza le parti di proseguimento. */
export const visibleUnits = (units: DidacticUnit[]) => units.filter((u) => !u.continuationOf);

/** Id dell'unità e delle sue parti di proseguimento. */
export const familyIds = (unitId: string, units: DidacticUnit[]): string[] => [
  unitId,
  ...units.filter((u) => u.continuationOf === unitId && !u.deleted).map((u) => u.id),
];

/** Parti di proseguimento dell'unità. */
export const continuationsOf = (unitId: string, units: DidacticUnit[]) =>
  units.filter((u) => u.continuationOf === unitId && !u.deleted);

/** Numero da mostrare: le parti di proseguimento hanno il numero della prima parte. */
export const unitNumber = (u: DidacticUnit, units: DidacticUnit[]): number => {
  if (!u.continuationOf) return u.order;
  return units.find((p) => p.id === u.continuationOf)?.order ?? Math.floor(u.order);
};

/** Aggiunge o toglie l'unità (con le sue parti) da una selezione. */
export const toggleUnitFamily = (selected: string[], unitId: string, units: DidacticUnit[]): string[] => {
  const ids = familyIds(unitId, units);
  return selected.some((id) => ids.includes(id))
    ? selected.filter((id) => !ids.includes(id))
    : [...selected, ...ids.filter((id) => !selected.includes(id))];
};

/** Vero se l'unità (o una sua parte) è nella selezione. */
export const familySelected = (selected: string[], unitId: string, units: DidacticUnit[]) =>
  familyIds(unitId, units).some((id) => selected.includes(id));
