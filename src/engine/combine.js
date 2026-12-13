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
import { inventoryOf, available, resolveExercise, progressionFor, restFor, deriveLimits } from "./generator.js";
import { buildDay } from "./week.js";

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
export function mergeDay(workout, day, profile, log, { sessionId: newSession }) {
  let sessionId = newSession;
  if (!workout || !day) return workout;
  const existing = (workout.parts || []).find((p) => p.dayKey === day.key);
  if ((existing && !existing.auto) || workout.dayKey === day.key) return workout;
  // added moves that already made up this day → the whole day joins that same session
  if (existing) sessionId = existing.sessionId;
  const other = buildDay({ ...profile, skill: null }, day, log);
  if (!other) return workout;
  const circuit = workout.format === "circuit";
  const taken = new Set(workout.exercises.map((e) => e.id));
  const part = { sessionId, dayKey: day.key, label: day.label };
  const incoming = other.exercises.filter((e) => !taken.has(e.id)).map((e, k) => ({
    ...e, slot: workout.exercises.length + k, part,
    ...(circuit ? { sets: workout.rounds || e.sets, setsArr: Array(workout.rounds || e.sets).fill(0), rest: workout.circuitRest } : {}),
  }));
  if (!incoming.length) return workout;
  const parts = [...(workout.parts || []).filter((p) => p.dayKey !== day.key), { ...part, moves: incoming.length }];
  const label = [workout.label || "Session", ...parts.map((p) => p.label)].filter((x, i, a) => a.indexOf(x) === i).join(" + ");
  // moves already made up into this day become part of the whole day
  const before = workout.exercises.map((e) => (e.part?.auto && e.part.dayKey === day.key ? { ...e, part } : e));
  return retotal({ ...workout, finished: false, exercises: [...before, ...incoming], parts, displayLabel: label }, profile);
}

/**
 * Exercises added one by one that clearly belong to ANOTHER day of the week
 * are counted as that day. "Clearly": their main muscle isn't trained by
 * today's day at all, it is one of that day's muscles, and together they hit
 * every major muscle of that day (an archer push-up covers chest and front
 * delts → that's your Push day). Then they're logged as that day's own
 * session, so it's ticked off — the same as adding the whole day.
 * Days already done this week aren't claimed (that's extra work for today),
 * and a move you've already rated stays where it was logged.
 *
 * @param days    the week's plan days
 * @param done    which of them are done this week
 * @param order   preferred order (the week's rotation) when two days qualify
 * @param rated   indexes of moves already rated (already in the log)
 */
export function attributeAdded(workout, days, { done = [], order = [], rated = new Set(), newId }) {
  if (!workout) return workout;
  const today = days.find((d) => d.key === workout.dayKey);
  const own = new Set(today ? today.muscles : workout.dayKey ? [] : workout.muscles || []);
  const merged = (workout.parts || []).filter((p) => !p.auto);
  const loose = workout.exercises.map((e, i) => ({ e, i })).filter(({ e, i }) =>
    e.role === "added" && (!e.part || e.part.auto || e.part.joined) && !rated.has(i) && !own.has(e.primary));

  const claim = new Map(); // exercise index → { day, joined }
  // 1 · a day you've already brought in whole takes its own muscles' extra moves
  for (const p of merged) {
    const d = days.find((x) => x.key === p.dayKey);
    if (!d) continue;
    for (const { e, i } of loose) if (!claim.has(i) && d.muscles.includes(e.primary)) claim.set(i, { day: d, joined: p });
  }
  // 2 · otherwise: an undone day whose major muscles these moves cover between them
  const rank = (i) => { const k = order.indexOf(i); return k < 0 ? 99 : k; };
  const candidates = days.map((d, i) => ({ d, i }))
    .filter(({ d, i }) => !done[i] && d.key !== workout.dayKey && !merged.some((p) => p.dayKey === d.key))
    .sort((a, b) => rank(a.i) - rank(b.i));
  for (const { d } of candidates) {
    const mine = loose.filter(({ e, i }) => !claim.has(i) && d.muscles.includes(e.primary));
    if (!mine.length) continue;
    // its major muscles — minus any today's day trains anyway (both get done in this session)
    const majors = d.muscles.filter((m) => MUSCLES[m]?.tier === "major");
    const need = (majors.length ? majors : d.muscles).filter((m) => !own.has(m));
    const hit = new Set(mine.flatMap(({ e }) => [e.primary, ...(e.secondary || [])]));
    if (need.every((m) => hit.has(m))) for (const { i } of mine) claim.set(i, { day: d });
  }

  const ids = new Map((workout.parts || []).map((p) => [p.dayKey, p.sessionId]));
  let changed = false;
  const exercises = workout.exercises.map((e, k) => {
    if (rated.has(k) || e.role !== "added" || (e.part && !e.part.auto && !e.part.joined)) return e;
    const c = claim.get(k);
    const before = e.part ? e.part.dayKey : null;
    if ((c?.day.key || null) === before) return e;
    changed = true;
    if (!c) return { ...e, part: null };
    if (c.joined) return { ...e, part: { ...c.joined, joined: true, moves: undefined } };
    if (!ids.has(c.day.key)) ids.set(c.day.key, newId());
    return { ...e, part: { sessionId: ids.get(c.day.key), dayKey: c.day.key, label: c.day.label, auto: true } };
  });
  if (!changed) return workout;
  const autoParts = [...new Map(exercises.filter((e) => e.part?.auto).map((e) => [e.part.dayKey, e.part])).values()];
  const parts = [...merged, ...autoParts];
  const displayLabel = [workout.label || "Session", ...parts.map((p) => p.label)].filter((x, i, a) => a.indexOf(x) === i).join(" + ");
  return { ...workout, exercises, parts, displayLabel: parts.length ? displayLabel : undefined };
}
