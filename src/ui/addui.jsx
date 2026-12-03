// ─── "+ Add" on a running session: another day, or single exercises ───────────
import React, { useMemo, useState } from "react";
import { X, Plus, Check, Search, CalendarDays, Dumbbell } from "lucide-react";
import { MUSCLES } from "../engine/data.js";
import { cx } from "./ui.jsx";

export function AddSheet({ onClose, days = [], onMergeDay, exercises = [], onAdd, circuit }) {
  const [tab, setTab] = useState(days.some((d) => d.available) ? "day" : "exercise");
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState(null);
  const [justAdded, setJustAdded] = useState([]);

  const muscles = useMemo(() => Object.keys(MUSCLES).filter((m) => exercises.some((e) => e.primary === m)), [exercises]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return exercises
      .filter((e) => !muscle || e.primary === muscle)
      .filter((e) => words.every((w) => `${e.name} ${MUSCLES[e.primary]?.label || ""}`.toLowerCase().includes(w)))
      .slice(0, 60);
  }, [exercises, q, muscle]);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Add to this session" data-testid="add-sheet">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-8 md:w-[520px] max-h-[85dvh] flex flex-col rounded-t-2xl md:rounded-2xl bg-ink border border-line">
        <div className="flex items-center gap-2 px-4 pt-4">
          <h2 className="flex-1 font-display text-xl font-bold uppercase text-text">Add to this session</h2>
          <button onClick={onClose} aria-label="Close" className="grid place-items-center w-9 h-9 rounded-xl bg-surface border border-line text-mute hover:text-text"><X size={17} /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 px-4 mt-3">
          {[["day", "A whole day", CalendarDays], ["exercise", "Exercises", Dumbbell]].map(([id, label, Icon]) => (
            <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id}
              className={cx("inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 text-[13px] font-semibold",
                tab === id ? "border-ember/60 bg-ember/10 text-emberSoft" : "border-line bg-surface text-mute hover:text-text")}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto px-4 pt-3 pb-[calc(1rem+var(--sab))]">
          {tab === "day" && (
            <>
              <p className="text-[12px] text-mute mb-2">Missed a day? Add it here and do both now. Each day is logged as its own session, so both get ticked off your week.</p>
              <ol className="grid gap-2">
                {days.map((d) => (
                  <li key={d.index}>
                    <button onClick={() => d.available && onMergeDay(d.index)} disabled={!d.available} data-testid="add-day"
                      className={cx("w-full text-left flex items-center gap-3 rounded-xl border px-4 py-3",
                        d.available ? "border-line bg-surface hover:border-ember/50" : "border-line bg-well opacity-60 cursor-not-allowed")}>
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-base font-semibold text-text leading-tight">{d.label}</span>
                        <span className="block text-xs text-mute mt-0.5 truncate">{d.muscles.map((m) => MUSCLES[m].label).join(" · ")}</span>
                        <span className="block text-[11px] text-faint mt-0.5">{d.note}</span>
                      </span>
                      {d.available && <Plus size={18} className="text-emberSoft shrink-0" />}
                    </button>
                  </li>
                ))}
              </ol>
              {!days.length && <p className="text-[13px] text-mute">No other days in your week.</p>}
            </>
          )}

          {tab === "exercise" && (
            <>
              <label className="flex items-center gap-2 rounded-xl bg-surface border border-line px-3 py-2">
                <Search size={15} className="text-faint shrink-0" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: swing, curl, plank…" aria-label="Search exercises" data-testid="add-search"
                  className="min-w-0 flex-1 bg-transparent text-base text-text placeholder:text-faint focus:outline-none" />
              </label>
              <div className="flex gap-1.5 overflow-x-auto mt-2 pb-1 -mx-1 px-1">
                <button onClick={() => setMuscle(null)} aria-pressed={!muscle}
                  className={cx("shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-medium", !muscle ? "border-ember bg-ember/15 text-emberSoft" : "border-line text-mute")}>All</button>
                {muscles.map((m) => (
                  <button key={m} onClick={() => setMuscle(muscle === m ? null : m)} aria-pressed={muscle === m}
                    className={cx("shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-medium", muscle === m ? "border-ember bg-ember/15 text-emberSoft" : "border-line text-mute")}>
                    {MUSCLES[m].label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-faint mt-2">Moves that make up a day you haven't done this week (say, push-ups on leg day) are logged as that day, so it gets ticked off too.</p>
              {circuit && <p className="text-[11px] text-faint mt-2">This is a circuit: an added move joins every round.</p>}
              <ul className="grid gap-1.5 mt-2">
                {shown.map((e) => {
                  const added = justAdded.includes(e.id);
                  return (
                    <li key={e.id} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5" data-testid="add-exercise">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-text leading-tight">{e.name}</span>
                        <span className="block text-[11px] text-mute mt-0.5 truncate">
                          {[e.primary, ...e.secondary].filter((m) => MUSCLES[m]).map((m) => MUSCLES[m].label).join(" · ")}{e.custom ? " · your move" : ""}
                        </span>
                      </span>
                      <button onClick={() => { if (!added) { onAdd(e); setJustAdded((a) => [...a, e.id]); } }} disabled={added}
                        aria-label={added ? `${e.name} added` : `Add ${e.name}`}
                        className={cx("shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-bold",
                          added ? "bg-mint/15 text-mint" : "bg-ember text-ink hover:bg-emberSoft")}>
                        {added ? <><Check size={13} /> Added</> : <><Plus size={13} /> Add</>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!shown.length && <p className="text-[13px] text-mute mt-3">Nothing matches — try another word, or log your own move from Progress → Log a workout.</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
