import type { ClassRoom, PeriodScheme, TermType } from '../types/domain';

type ClassLike = Pick<ClassRoom, 'calendar'> | null | undefined;

export function getPeriodScheme(cls: ClassLike): PeriodScheme {
  return cls?.calendar?.periodScheme ?? 'trimestre_pentamestre';
}

/** Nome del periodo: "Trimestre" / "Pentamestre" oppure "1° quadrimestre" / "2° quadrimestre". */
export function periodLabel(cls: ClassLike, term: TermType): string {
  if (getPeriodScheme(cls) === 'quadrimestri') {
    return term === 'trimestre' ? '1° quadrimestre' : '2° quadrimestre';
  }
  return term === 'trimestre' ? 'Trimestre' : 'Pentamestre';
}

/** Forma breve per spazi ridotti. */
export function periodShortLabel(cls: ClassLike, term: TermType): string {
  if (getPeriodScheme(cls) === 'quadrimestri') {
    return term === 'trimestre' ? '1° Q' : '2° Q';
  }
  return term === 'trimestre' ? 'Trim' : 'Pent';
}

/** Nome dei due periodi insieme, per descrizioni. */
export function periodPairLabel(cls: ClassLike): [string, string] {
  return [periodLabel(cls, 'trimestre'), periodLabel(cls, 'pentamestre')];
}
