import React from 'react';
import {
  ACTIVITY_META,
  resolveTeachingProfile,
  TEACHING_PROFILE_PRESETS,
} from '../engine/activities';
import type { PeriodScheme, TeachingProfile } from '../types/domain';

export interface ClassPlanningDraft {
  periodScheme: PeriodScheme;
  profile: TeachingProfile;
  reserveEveryNWeeks: number;
  correctionDeadlineDays: number;
}

function sameProfile(a: TeachingProfile, b: TeachingProfile): boolean {
  return (
    a.introExplanationPct === b.introExplanationPct &&
    a.practiceExplanationPct === b.practiceExplanationPct &&
    a.practiceKind === b.practiceKind &&
    a.reviewBeforeTest === b.reviewBeforeTest &&
    a.reviewPct === b.reviewPct
  );
}

/** Mini anteprima di una lezione da 60' con la divisione indicata. */
const SplitPreview: React.FC<{ label: string; firstKind: keyof typeof ACTIVITY_META; firstPct: number; secondKind: keyof typeof ACTIVITY_META }> = ({
  label,
  firstKind,
  firstPct,
  secondKind,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px] text-slate-600">
      <span>{label}</span>
      <span className="font-mono-tabular">
        {Math.round((60 * firstPct) / 100)}&apos; + {60 - Math.round((60 * firstPct) / 100)}&apos;
      </span>
    </div>
    <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
      <div className={ACTIVITY_META[firstKind].bar} style={{ width: `${firstPct}%` }} />
      <div className={ACTIVITY_META[secondKind].bar} style={{ width: `${100 - firstPct}%` }} />
    </div>
  </div>
);

export const ClassPlanningSettings: React.FC<{
  value: ClassPlanningDraft;
  onChange: (next: ClassPlanningDraft) => void;
}> = ({ value, onChange }) => {
  const profile = resolveTeachingProfile(value.profile);
  const activePreset = TEACHING_PROFILE_PRESETS.find((p) => sameProfile(p.profile, profile));
  const setProfile = (patch: Partial<TeachingProfile>) =>
    onChange({ ...value, profile: { ...profile, ...patch } });
  const practice = profile.practiceKind;

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div>
        <div className="text-xs font-semibold text-slate-900">Come dividere le lezioni</div>
        <p className="text-[11px] text-slate-600">
          Il piano automatico usa questa sequenza tipo. Le lezioni che modifichi a mano
          restano come le hai lasciate.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TEACHING_PROFILE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.description}
            onClick={() => onChange({ ...value, profile: { ...p.profile } })}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              activePreset?.id === p.id
                ? 'border-blue-600 bg-blue-50 text-blue-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {p.label}
          </button>
        ))}
        {!activePreset && (
          <span className="rounded-lg border border-blue-600 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800">
            Personalizzato
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-3 text-xs">
          <label className="block">
            <span className="mb-1 flex justify-between font-medium text-slate-700">
              Spiegazione nella prima lezione di un argomento
              <span className="font-mono-tabular">{profile.introExplanationPct}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={profile.introExplanationPct}
              onChange={(e) => setProfile({ introExplanationPct: Number(e.target.value) })}
              className="w-full accent-blue-700"
            />
          </label>
          <label className="block">
            <span className="mb-1 flex justify-between font-medium text-slate-700">
              Spiegazione nelle lezioni successive
              <span className="font-mono-tabular">{profile.practiceExplanationPct}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={profile.practiceExplanationPct}
              onChange={(e) => setProfile({ practiceExplanationPct: Number(e.target.value) })}
              className="w-full accent-blue-700"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">Parte pratica</span>
              <select
                value={profile.practiceKind}
                onChange={(e) =>
                  setProfile({ practiceKind: e.target.value as TeachingProfile['practiceKind'] })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="esercitazione">Esercitazione</option>
                <option value="laboratorio">Laboratorio</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">
                Ripasso prima della verifica
              </span>
              <select
                value={profile.reviewBeforeTest ? String(profile.reviewPct) : 'no'}
                onChange={(e) =>
                  e.target.value === 'no'
                    ? setProfile({ reviewBeforeTest: false })
                    : setProfile({ reviewBeforeTest: true, reviewPct: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="no">No</option>
                <option value="30">30% della lezione</option>
                <option value="40">40% della lezione</option>
                <option value="50">50% della lezione</option>
                <option value="100">Intera lezione</option>
              </select>
            </label>
          </div>
        </div>

        <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-semibold text-slate-700">Anteprima su un&apos;ora</div>
          <SplitPreview
            label="Prima lezione dell'argomento"
            firstKind="spiegazione"
            firstPct={profile.introExplanationPct}
            secondKind={practice}
          />
          <SplitPreview
            label="Lezioni successive"
            firstKind="spiegazione"
            firstPct={profile.practiceExplanationPct}
            secondKind={practice}
          />
          {profile.reviewBeforeTest && (
            <SplitPreview
              label="Lezione prima della verifica"
              firstKind="ripasso"
              firstPct={profile.reviewPct}
              secondKind={practice}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block font-medium text-slate-700">Ora di riserva</span>
          <select
            value={value.reserveEveryNWeeks}
            onChange={(e) => onChange({ ...value, reserveEveryNWeeks: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value={0}>Mai</option>
            <option value={2}>Ogni 2 settimane</option>
            <option value={3}>Ogni 3 settimane</option>
            <option value={4}>Ogni 4 settimane</option>
            <option value={6}>Ogni 6 settimane</option>
          </select>
          <span className="mt-0.5 block text-[11px] text-slate-500">
            Lezione lasciata libera per imprevisti e recuperi.
          </span>
        </label>
        <label className="block">
          <span className="mb-1 block font-medium text-slate-700">
            Consegna verifiche corrette entro
          </span>
          <span className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={60}
              value={value.correctionDeadlineDays}
              onChange={(e) =>
                onChange({
                  ...value,
                  correctionDeadlineDays: Math.max(1, Math.min(60, Number(e.target.value) || 15)),
                })
              }
              className="w-16 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-tabular"
            />
            <span className="text-slate-600">giorni</span>
          </span>
          <span className="mt-0.5 block text-[11px] text-slate-500">
            Promemoria quando si avvicina la scadenza.
          </span>
        </label>
        <label className="block">
          <span className="mb-1 block font-medium text-slate-700">Suddivisione dell&apos;anno</span>
          <select
            value={value.periodScheme}
            onChange={(e) =>
              onChange({ ...value, periodScheme: e.target.value as PeriodScheme })
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="trimestre_pentamestre">Trimestre + pentamestre</option>
            <option value="quadrimestri">Due quadrimestri</option>
          </select>
          <span className="mt-0.5 block text-[11px] text-slate-500">
            Cambia solo i nomi: le date si impostano qui sopra.
          </span>
        </label>
      </div>
    </div>
  );
};
