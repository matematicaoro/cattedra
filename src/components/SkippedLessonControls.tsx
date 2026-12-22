import React, { useState } from 'react';
import { RotateCcw, Trash2, Undo2 } from 'lucide-react';
import type { LessonSlot } from '../types/domain';

/**
 * Lezione saltata: l'argomento passa da solo alla lezione successiva.
 * Il docente può invece eliminarlo (e ripristinarlo se cambia idea).
 */
export const SkippedLessonControls: React.FC<{
  lesson: LessonSlot;
  onSetTopicDropped?: (lessonId: string, dropped: boolean) => Promise<unknown>;
}> = ({ lesson, onSetTopicDropped }) => {
  const [busy, setBusy] = useState(false);
  const run = async (dropped: boolean) => {
    if (!onSetTopicDropped) return;
    setBusy(true);
    try {
      await onSetTopicDropped(lesson.id, dropped);
    } finally {
      setBusy(false);
    }
  };
  const canDrop = Boolean(lesson.unitId) && Boolean(onSetTopicDropped);

  if (lesson.topicsDropped) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 font-medium text-slate-600">
          <Trash2 className="w-3.5 h-3.5" />
          Saltata · argomento eliminato
        </span>
        {canDrop && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(false)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Ripristina
          </button>
        )}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <span className="inline-flex items-center gap-1 font-medium text-red-700">
        <RotateCcw className="w-3.5 h-3.5" />
        Saltata · passa alla lezione successiva
      </span>
      {canDrop && (
        <button
          type="button"
          disabled={busy}
          onClick={() => run(true)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-red-50 hover:border-red-300 hover:text-red-800 disabled:opacity-60"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Elimina argomento
        </button>
      )}
    </span>
  );
};
