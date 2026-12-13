// "+ Add" mid-session: one more exercise, or a whole missed day done back to back.
// Each day is logged as its own session, so both are ticked off the week.
import { addExercise, mergeDay, addableExercises, entryForExercise, customAsExercise, attributeAdded } from "../src/engine/combine.js";
import { buildWorkout, replaceExercise, alternativesFor } from "../src/engine/generator.js";
import { planWeek, weekProgress } from "../src/engine/week.js";
import { upsertEntry, planLog, weeklyVolume } from "../src/engine/history.js";
import { diffLog } from "../src/data/mapping.js";
import { MUSCLES, EXERCISES } from "../src/engine/data.js";

let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("  ❌ " + m); } else console.log("  ✓ " + m); };
const IL = { timeZone: "Asia/Jerusalem", weekStartsOn: 0 };
const customs = [{ id: "custom:tridents", name: "Tridents", primary: "core", secondary: ["frontDelts"], timed: false }];
const me = { age: 28, height: 175, weight: 57, level: "intermediate", goal: "muscle", equipment: "bw", inventory: ["wall", "chair", "towel", "kettlebell", "pullupbar"], customGear: [], excluded: [], sessionMinutes: 20, daysPerWeek: 5, skill: "lsit", weights: { kettlebell: [6, 14] }, warmup: true, customExercises: customs };
const plan = planWeek(me, new Set(Object.keys(MUSCLES)));
const idx = (label) => plan.days.findIndex((d) => d.label === label);
const quadsA = plan.days[idx("Quads & Calves + Core")], hams = plan.days[idx("Hamstrings & Glutes + Core")];
const now = Date.parse("2026-12-02T16:00:00Z");

// today's Quads & Calves A, as the Workout tab builds it
const today = { ...buildWorkout(me, new Set(quadsA.muscles), []), sessionId: "today", label: quadsA.label, dayKey: quadsA.key };

// 1 · a whole missed day
const merged = mergeDay(today, hams, me, [], { sessionId: "made-up" });
{
  const extra = merged.exercises.slice(today.exercises.length);
  ok(extra.length > 0 && extra.every((e) => e.part?.dayKey === hams.key && e.part.sessionId === "made-up"), `yesterday's Hamstrings & Glutes joins today's session (${extra.map((e) => e.name).join(", ")})`);
  ok(merged.exercises.slice(0, today.exercises.length).every((e, i) => e.id === today.exercises[i].id && !e.part), "today's moves stay first and untouched");
  ok(new Set(merged.exercises.map((e) => e.id)).size === merged.exercises.length, "a move in both days isn't doubled");
  ok(merged.displayLabel === "Quads & Calves + Core + Hamstrings & Glutes + Core" && merged.label === quadsA.label, `the session reads “${merged.displayLabel}”`);
  ok(merged.estMinutes > today.estMinutes && merged.totalSets > today.totalSets, `the time estimate grows with it (~${today.estMinutes} → ~${merged.estMinutes} min)`);
  ok(merged.stretches.length >= today.stretches.length && merged.trained.includes("hamstrings"), "cool-down stretches cover the added muscles");
  ok(mergeDay(merged, hams, me, [], { sessionId: "x" }) === merged && mergeDay(today, quadsA, me, [], { sessionId: "x" }) === today, "adding a day that's already in the session does nothing");
  ok(!merged.exercises.some((e) => String(e.id).startsWith("skill:")) && merged.skill === today.skill, "your L-sit practice isn't duplicated");
}

// 2 · logging it: two sessions, two plan days ticked
{
  let log = [];
  merged.exercises.forEach((_, i) => { log = upsertEntry(log, { ...entryForExercise("plan", merged, i, merged.exercises[i].sets, "right"), at: now - 600000 + i * 1000 }); });
  const sessions = [...new Set(log.map((e) => e.sessionId))];
  ok(sessions.length === 2 && sessions.includes("today") && sessions.includes("made-up"), "logged as two sessions, done back to back");
  ok(log.filter((e) => e.sessionId === "made-up").every((e) => e.dayKey === hams.key && e.label === "Hamstrings & Glutes + Core" && e.source === "plan"), "the made-up day's sets are stored under Hamstrings & Glutes + Core");
  const wp = weekProgress(plan, log, now, IL);
  ok(wp.done[idx("Quads & Calves + Core")] && wp.done[idx("Hamstrings & Glutes + Core")] && wp.doneCount === 2, "both days are ticked off the week");
  const d = diffLog(new Map(), log);
  ok(d.sessions.length === 2 && d.sessions.some((s) => s.id === "made-up" && s.day_key === hams.key && s.source === "plan"), "the database gets both session rows, each with its own plan day");
  // inside a single session, an added plan day still counts as that plan day
  const single = { ...buildWorkout(me, new Set(["abs", "core"]), [], { variant: 2, fresh: true }), sessionId: "single", label: "Core & Abs", mode: "quick" };
  const sm = mergeDay(single, hams, me, [], { sessionId: "made-up-2" });
  const k = sm.exercises.findIndex((e) => e.part);
  const e = entryForExercise("quick", sm, k, 3, "right");
  ok(e.source === "plan" && e.dayKey === hams.key && entryForExercise("quick", sm, 0, 3, "right").source === "quick", "added to a single session, the missed day still counts as that plan day");
}

// 3 · one more exercise
{
  const log = [{ exerciseId: "kbswing", sets: 3, reps: [10, 10], load: 14, feel: "right", muscles: ["glutes"], source: "plan", sessionId: "old", slot: "0", at: now - 3 * 864e5 }];
  const options = addableExercises(me, today, customs);
  ok(options.every((o) => !today.exercises.some((e) => e.id === o.id)), "the list leaves out what's already in the session");
  ok(options.some((o) => o.id === "kbswing" && o.name === "Kettlebell Swing") && !options.some((o) => o.id === "benchpress"), "…and only offers what your kit can do");
  ok(options.some((o) => o.id === "custom:tridents" && o.custom), "your own moves are offered too");
  ok(addableExercises({ ...me, excluded: ["kbswing"] }, today, customs).every((o) => o.id !== "kbswing"), "moves you've hidden stay hidden");
  const swing = options.find((o) => o.id === "kbswing");
  const w2 = addExercise(today, swing, me, log);
  const added = w2.exercises[w2.exercises.length - 1];
  ok(added.id === "kbswing" && added.role === "added" && added.sets === 3 && added.setsArr.length === 3, "it goes on the end: 3 sets");
  ok(added.load === 14 && added.reps[1] === 11 && /14kg/.test(added.coachNote), `with today's target from your history (${added.reps.join("–")} @ ${added.load} kg)`);
  ok(addExercise(w2, swing, me, log) === w2, "adding the same move twice does nothing");
  const w3 = addExercise(w2, customAsExercise(customs[0]), me, log);
  ok(w3.exercises[w3.exercises.length - 1].primary === "core" && w3.exercises.length === today.exercises.length + 2, "your own move (Tridents) can be added");
  const e = entryForExercise("plan", w3, w3.exercises.length - 1, 3, "right");
  ok(e.sessionId === "today" && e.dayKey === quadsA.key, "an added exercise belongs to today's session");
  ok(weeklyVolume(7, [{ ...e, at: Date.now() }]).core === 3, "its sets count toward weekly volume");
  // circuits
  const circ = { ...buildWorkout(me, new Set(["abs", "core"]), [], { format: "circuit", variant: 1, fresh: true }), sessionId: "c" };
  const c2 = addExercise(circ, swing, me, log);
  ok(c2.exercises[c2.exercises.length - 1].sets === circ.rounds && c2.exercises[c2.exercises.length - 1].rest === circ.circuitRest, "in a circuit, an added move joins every round");
  // swapping a move that came from another day keeps it under that day
  const j = merged.exercises.findIndex((x) => x.part);
  const alt = alternativesFor(merged.exercises[j], me, [], merged.exercises.map((x) => x.id))[0];
  if (alt) ok(replaceExercise(merged, j, alt, me, []).exercises[j].part?.dayKey === hams.key, "swapping a made-up day's move keeps it logged under that day");
  ok(merged.finished === false && addExercise({ ...today, finished: true }, swing, me, log).finished === false, "adding after “Finish & log” reopens the session for the new moves");
}


// 4 · Ofek's 2 Dec: Quads & Calves A, then Push moves added one by one → Push is ticked too
{
  const push = plan.days[idx("Push")];
  const days = plan.days;
  const notDone = days.map(() => false);
  const order = days.map((_, i) => i);
  let sid = 0; const newId = () => `auto-${++sid}`;
  const opts = (w) => addableExercises(me, w, customs);
  const add = (w, id, rated = new Set(), done = notDone) => attributeAdded(addExercise(w, opts(w).find((o) => o.id === id), me, []), days, { done, order, rated, newId });
  let w = add(today, "archerpushup");
  const archer = w.exercises[w.exercises.length - 1];
  ok(archer.part?.dayKey === push.key && archer.part.label === "Push", "adding an archer push-up to Quads day: it covers chest + front delts, so it's your Push day");
  w = add(w, "ohext");
  const ext = w.exercises[w.exercises.length - 1];
  ok(ext.part?.sessionId === archer.part.sessionId, "the overhead extension joins the same Push session");
  ok(w.displayLabel === "Quads & Calves + Core + Push", `the session now reads “${w.displayLabel}”`);
  let log = [];
  w.exercises.forEach((x, i) => { log = upsertEntry(log, { ...entryForExercise("plan", w, i, x.sets, "right"), at: now - 600000 + i * 1000 }); });
  const wp = weekProgress(plan, log, now, IL);
  ok(wp.done[idx("Quads & Calves + Core")] && wp.done[idx("Push")], "both Quads & Calves A and Push are ticked — Push isn't “next” any more");
  ok(new Set(log.map((e) => e.sessionId)).size === 2 && log.filter((e) => e.label === "Push").length === 2, "two sessions saved: Quads & Calves A, and Push with its two moves");

  // what should NOT be claimed
  const calf = add(today, "wcalfraise");
  ok(!calf.exercises[calf.exercises.length - 1].part, "a calf raise added to Quads & Calves day stays in that day");
  const curl = add(today, "dbcurl");
  ok(!curl.exercises[curl.exercises.length - 1].part, "one curl doesn't make a Pull day (lats untouched) — it stays in today's session");
  const doneArr = days.map((_, i) => i === idx("Push"));
  const extra = add(today, "archerpushup", new Set(), doneArr);
  ok(!extra.exercises[extra.exercises.length - 1].part, "Push already done this week → extra push-ups are today's extra work, not a second Push");
  const r = add(add(today, "dbcurl"), "kbrenegade", new Set([today.exercises.length]));
  ok(!r.exercises[today.exercises.length].part, "a move you've already rated stays where it was logged");

  // bringing in the whole Push day after a couple of Push moves: one Push session, no doubles
  const whole = mergeDay(w, push, me, [], { sessionId: "unused" });
  const pushMoves = whole.exercises.filter((x) => x.part?.dayKey === push.key);
  ok(pushMoves.every((x) => x.part.sessionId === archer.part.sessionId) && new Set(whole.exercises.map((x) => x.id)).size === whole.exercises.length, "adding the whole Push day afterwards fills it in under the same Push session, without doubles");
  // a merged day takes later moves for its own muscles
  const m = mergeDay(today, push, me, [], { sessionId: "m1" });
  const m2 = add(m, "kbbottomsup");
  ok(m2.exercises[m2.exercises.length - 1].part?.sessionId === "m1", "after adding the whole Push day, an extra shoulder move joins Push too");
}

void planLog; void EXERCISES;
console.log(failures ? `\n❌ ${failures} FAILURES` : "\n✅ sessions can grow mid-workout, and every day still counts");
process.exitCode = failures ? 1 : 0;
