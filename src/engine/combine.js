// ─── Adding to a session that's already started ───────────────────────────────
// Two ways to make a session bigger mid-workout:
//   addExercise — one more movement, prescribed like any other (progression,
//                 your bells, rest), logged as part of this session.
//   mergeDay    — another day of the week brought in whole (e.g. yesterday's
//                 missed Hamstrings & Glutes on top of today's Quads). Its moves
//                 are tagged with their own session id and plan day, so logging
//                 them ticks THAT day off the week as well — two sessions in the
//                 database, done back to back, exactly as it happened.
import { EXERCISES, MUSCLES, STRETCHES } from "./data.js";
import { inventoryOf, available, resolveExercise, progressionFor, restFor, deriveLimits, buildWorkout } from "./generator.js";

const TRANSITION = 12;
const work = (x) => x.holdSecs || ((x.reps ? (x.reps[0] + x.reps[1]) / 2 : 10) * 3.5);

/**
 * The log entry for exercise i of a running session. A move brought in from
 * another plan day is logged as THAT day's session (its own id, its plan day),
 * so doing it ticks that day off the week — even inside a single session.
 */
export function entryForExercise(kind, w, i, sets, feel) {
  const ex = w.exercises[i];
  const part = ex.part;
  return {
    exerciseId: ex.id, ladder: ex.ladder || null, rank: ex.rank || null, sets, reps: ex.reps, holdSecs: ex.holdSecs,
    load: ex.load, feel, muscles: [ex.primary, ...(ex.secondary || [])], source: part ? "plan" : kind, format: w.format,
    sessionId: part ? part.sessionId : w.sessionId, slot: i, label: part ? part.label : w.label,
    dayKey: part ? part.dayKey : kind === "plan" ? w.dayKey : null,
  };
}

/** A custom move from the profile as an exercise the session runner understands. */
export function customAsExercise(c) {
  return {
    id: c.id, name: c.name, primary: MUSCLES[c.primary] ? c.primary : "core",
    secondary: (c.secondary || []).filter((m) => MUSCLES[m] && m !== c.primary),
    compound: false, loadable: true, skill: 1, pattern: "iso", timed: !!c.timed, needs: [], custom: true,
    tip: "Your own move.", needsLabel: "Your kit",
  };
}

/** Everything that could be added: library moves your kit allows, then your own moves. Not already in the session. */
export function addableExercises(profile, workout, customs = []) {
  const inv = inventoryOf(profile);
  const taken = new Set((workout?.exercises || []).map((e) => e.id));
  const hidden = new Set(profile.excluded || []);
  const lib = EXERCISES.filter((e) => available(e, inv) && !taken.has(e.id) && !hidden.has(e.id)).map((e) => resolveExercise(e, inv));
  const mine = customs.filter((c) => !taken.has(c.id)).map(customAsExercise);
  return [...lib, ...mine];
}

/** Recompute the bits of a workout that depend on its exercise list. */
function retotal(w, profile) {
  const circuit = w.format === "circuit";
  const trained = [...new Set([...(w.trained || []), ...w.exercises.map((x) => x.primary)])].filter((m) => MUSCLES[m]);
  const haveStretch = new Set((w.stretches || []).map((s) => s.muscle));
  const stretches = [...(w.stretches || []), ...trained.filter((m) => !haveStretch.has(m)).map((m) => ({ muscle: m, ...STRETCHES[m] })).filter((s) => s.name)];
  const workSecs = circuit
    ? (w.rounds || 1) * w.exercises.reduce((t, x) => t + work(x) + (w.circuitRest || 0), 0) + Math.max(0, (w.rounds || 1) - 1) * (w.roundRest || 0)
    : w.exercises.reduce((t, x) => t + x.sets * (work(x) + (x.rest || 0) + TRANSITION), 0);
  const warm = (w.warmup || []).reduce((t, x) => t + x.secs, 0);
  const estMinutes = Math.max(1, Math.round((warm + workSecs + (w.skill ? w.skill.cost || 0 : 0) + stretches.length * 35) / 60));
  return { ...w, trained, stretches, estMinutes, totalSets: w.exercises.reduce((t, x) => t + x.sets, 0) };
}

/** One more movement on the end of the session. `sets` defaults to 3 (a circuit: its round count). */
export function addExercise(workout, exercise, profile, log, { sets } = {}) {
  if (!workout || workout.exercises.some((e) => e.id === exercise.id)) return workout;
  const inv = inventoryOf(profile);
  const limits = deriveLimits(profile);
  const circuit = workout.format === "circuit";
  const lib = EXERCISES.find((e) => e.id === exercise.id);
  const ex = lib ? resolveExercise(lib, inv) : exercise;
  const p = progressionFor(ex, profile, log, inv);
  const n = circuit ? workout.rounds || 3 : Math.max(1, Math.min(6, sets || 3));
  const added = {
    ...ex, slot: workout.exercises.length, role: "added", sets: n, setsArr: Array(n).fill(0),
    reps: ex.timed ? null : p.reps, holdSecs: ex.timed ? p.holdSecs : null,
    load: p.load ?? null, loadable: !!ex.loadable && p.load != null, loadUnit: ex.loadUnit || "total",
    rest: circuit ? workout.circuitRest : restFor(ex, profile, limits.restMult),
    coachNote: p.note, isFirst: !!p.isFirst, deload: !!p.deload, prev: p.prev || null, weights: p.weights || null, atMax: !!p.atMax,
    part: null,
  };
  return retotal({ ...workout, finished: false, exercises: [...workout.exercises, added], added: [...(workout.added || []), ex.id] }, profile);
}

/**
 * Bring another plan day into this session. Its moves keep their own plan
 * day and session id (`part`), so logging them ticks that day off too.
 * Moves already in the session aren't doubled.
 */
export function mergeDay(workout, day, profile, log, { sessionId }) {
  if (!workout || !day) return workout;
  if ((workout.parts || []).some((p) => p.dayKey === day.key) || workout.dayKey === day.key) return workout;
  const other = buildWorkout({ ...profile, skill: null }, new Set(day.muscles), log);
  if (!other) return workout;
  const circuit = workout.format === "circuit";
  const taken = new Set(workout.exercises.map((e) => e.id));
  const part = { sessionId, dayKey: day.key, label: day.label };
  const incoming = other.exercises.filter((e) => !taken.has(e.id)).map((e, k) => ({
    ...e, slot: workout.exercises.length + k, part,
    ...(circuit ? { sets: workout.rounds || e.sets, setsArr: Array(workout.rounds || e.sets).fill(0), rest: workout.circuitRest } : {}),
  }));
  if (!incoming.length) return workout;
  const parts = [...(workout.parts || []), { ...part, moves: incoming.length }];
  const label = [workout.label || "Session", ...parts.map((p) => p.label)].filter((x, i, a) => a.indexOf(x) === i).join(" + ");
  return retotal({ ...workout, finished: false, exercises: [...workout.exercises, ...incoming], parts, displayLabel: label }, profile);
}
