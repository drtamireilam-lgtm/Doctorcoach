import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { platform, client, coach } from "./platform-db.mjs";
import { defaultPrescription } from "../lib/training.ts";
import { prepareRetrospectiveDraft } from "../lib/retrospective-editor.ts";
import { parseRetrospectiveWorkout } from "../lib/retrospective-workout.ts";
import { retrospectiveWorkoutStore } from "../lib/retrospective-workout-store.ts";
import { performancePoints } from "../lib/performance.ts";
import { weeklyProgress } from "../lib/weekly-progress.ts";
const input = () => ({
  requestId: randomUUID(),
  version: 0,
  source: "free",
  date: "2026-10-20",
  durationMinutes: null,
  before: null,
  after: null,
  note: "",
  exercises: [
    {
      id: randomUUID(),
      exerciseId: "goblet",
      name: "",
      sets: [{ done: true, amount: 8, weight: 33.125, actualRpe: 7 }],
    },
  ],
});
const now = new Date("2026-11-13T10:00:00Z");
test("past workout editor normalizes decimal keys without mutating the retry draft", () => {
  const draft = input();
  const sets = draft.exercises[0].sets;
  sets.push(
    { done: true, amount: 5, weight: "82,5", actualRpe: "8,5" },
    { done: true, amount: 4, weight: "0", actualRpe: "" },
    { done: false, amount: null, weight: "", actualRpe: null },
  );
  const { payload } = prepareRetrospectiveDraft(draft);
  assert.deepEqual(payload.exercises[0].sets, [
    sets[0],
    { ...sets[1], weight: 82.5, actualRpe: 8.5 },
    { ...sets[2], weight: 0, actualRpe: null },
    { ...sets[3], weight: null, actualRpe: null },
  ]);
  assert.equal(sets[1].weight, "82,5");
  assert.equal(sets[1].actualRpe, "8,5");
  Object.assign(sets[1], { weight: "82.5", actualRpe: "8.5" });
  assert.deepEqual(prepareRetrospectiveDraft(draft).payload, payload);
});

test("past workout editor blocks the whole write at the first invalid set", () => {
  const draft = input();
  const second = input().exercises[0];
  draft.exercises.push(second);
  const original = second.sets[0];
  for (const [field, values] of [
    ["amount", ["8,5", "8.0", "1e1", "-1", "0", "101", 1.5]],
    ["weight", ["82,", "82,,5", "-1", "1000.1", "1e2"]],
    ["actualRpe", ["8.", "8,25", "0", "10.5", "8,5.5"]],
  ]) {
    for (const value of values) {
      second.sets[1] = { ...original, [field]: value };
      assert.deepEqual(prepareRetrospectiveDraft(draft), { field, row: 1, index: 1 });
    }
  }
});

test("past workout counts follow the recorded exercise and occurrence unit", () => {
  for (const [exerciseId, max] of [[null, 100], ["walk", 180], ["balance", 3600], ["cardio:walking", 86400]]) {
    const draft = input();
    const row = draft.exercises[0];
    row.exerciseId = exerciseId;
    const set = row.sets[0];
    for (const [raw, expected] of [["", null], ["  ", null], ["01", 1], [String(max), max]]) {
      set.amount = raw;
      assert.equal(prepareRetrospectiveDraft(draft).payload.exercises[0].sets[0].amount, expected);
      assert.equal(set.amount, raw);
    }
    set.amount = String(max + 1);
    assert.equal(prepareRetrospectiveDraft(draft).field, "amount");
  }
  const draft = input();
  draft.source = "program";
  draft.exercises[0].sourceOccurrenceId = "second";
  draft.exercises[0].sets[0].amount = "120";
  const plan = [
    { ...defaultPrescription("goblet"), occurrenceId: "first" },
    { ...defaultPrescription("goblet"), occurrenceId: "second", unit: "seconds" },
  ];
  assert.equal(prepareRetrospectiveDraft(draft, plan).payload.exercises[0].sets[0].amount, 120);
  draft.exercises[0].exerciseId = "assisted-pull-up";
  assert.equal(prepareRetrospectiveDraft(draft, plan).field, "amount");
});

test("past session duration and pain retain fractions, zero and missing reports", () => {
  const draft = { ...input(), durationMinutes: "4,5", before: "0,5", after: "0" };
  assert.deepEqual(prepareRetrospectiveDraft(draft).payload, { ...draft, durationMinutes: 4.5, before: 0.5, after: 0 });
  for (const [field, invalid] of [["durationMinutes", [0, "1440.1"]], ["before", [-1, "10.1"]], ["after", ["-1", 11]]]) {
    for (const value of [...invalid, "4,", "0,,5", "1e1"]) {
      assert.equal(prepareRetrospectiveDraft({ ...draft, [field]: value }).field, field);
    }
    assert.equal(prepareRetrospectiveDraft({ ...draft, [field]: "" }).payload[field], null);
  }
});

test("parser preserves unknown values and validates real Israel dates, not UTC today", () => {
  const p = input();
  p.exercises[0].sets[0] = {
    done: true,
    amount: null,
    weight: null,
    actualRpe: null,
  };
  const r = parseRetrospectiveWorkout(p, [], now);
  assert.equal(r.items[0].results[0].amount, null);
  assert.equal(r.items[0].results[0].weight, null);
  assert.equal(r.before, null);
  for (const date of ["2026-02-30", "2026-11-14", "bad"])
    assert.throws(() => parseRetrospectiveWorkout({ ...p, date }, [], now));
  assert.doesNotThrow(() =>
    parseRetrospectiveWorkout(
      { ...p, date: "2026-11-14" },
      [],
      new Date("2026-11-13T23:00:00Z"),
    ),
  );
  for (const weight of [-1, 1001, Infinity, "12"])
    assert.throws(() =>
      parseRetrospectiveWorkout(
        {
          ...p,
          exercises: [
            { ...p.exercises[0], sets: [{ done: true, amount: 8, weight }] },
          ],
        },
        [],
        now,
      ),
    );
});
test("plan occurrences preserve original prescriptions and allow performed replacement, addition and omission", () => {
  const plan = [
    { ...defaultPrescription("goblet"), occurrenceId: "a", targetRpe: 8 },
    { ...defaultPrescription("goblet"), occurrenceId: "b", targetRpe: 9 },
  ];
  const p = {
    ...input(),
    source: "program",
    dayId: "1",
    exercises: [
      {
        ...input().exercises[0],
        sourceOccurrenceId: "b",
        exerciseId: "wall-slide",
      },
      {
        id: randomUUID(),
        name: "תרגיל אישי",
        exerciseId: null,
        sets: [{ done: true, amount: null, weight: null }],
      },
    ],
  };
  const r = parseRetrospectiveWorkout(p, plan, now);
  assert.equal(r.items[0].exerciseId, "wall-slide");
  assert.equal(r.prescription[0].targetRpe, 8);
  assert.equal(r.prescription[1].targetRpe, 9);
  assert.equal(r.items[0].targetRpe, null);
  assert.equal(plan[1].exerciseId, "goblet");
  assert.throws(() =>
    parseRetrospectiveWorkout(
      {
        ...p,
        exercises: [{ ...p.exercises[0], sourceOccurrenceId: "unknown" }],
      },
      plan,
      now,
    ),
  );
});
test("completed logs sort by performed date; unknown values do not produce estimates or pain reports", async (t) => {
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const s = retrospectiveWorkoutStore(f.db);
  const p = input();
  p.exercises[0].sets.push({
    done: true,
    amount: null,
    weight: null,
    actualRpe: null,
  });
  const saved = await s.submit(client.userId, p);
  assert.equal(saved.retrospective.recordedAt, now.toISOString());
  assert.equal(saved.retrospective.durationMinutes, null);
  assert.equal(saved.before, null);
  assert.equal(saved.status, "completed");
  assert.equal(saved.items[0].results[0].weight, 33.125);
  const feed = await f.training.feed(client.userId);
  assert.equal(feed.history[0].id, saved.id);
  assert.equal(feed.stats.week, 0);
  assert.equal(feed.stats.sets, 2);
  const points = performancePoints(feed.history, "goblet");
  assert.equal(points[0].weight, 33.125);
  const summary = weeklyProgress(feed.history, [], "2026-10-18").current;
  assert.equal(summary.workoutPain.before.reported, 0);
  assert.equal(summary.volume, 265);
  assert.equal((await f.training.feed("stranger")).history.length, 0);
  assert.equal((await s.submit(client.userId, p)).id, saved.id);
  await assert.rejects(
    () => s.submit(client.userId, { ...p, note: "changed" }),
    (e) => e.status === 409,
  );
});
test("same-day warning requires explicit acknowledgement and drafts are owner scoped with optimistic concurrency", async (t) => {
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const s = retrospectiveWorkoutStore(f.db),
    p = input();
  const draft = await s.saveDraft(client.userId, p);
  assert.equal(draft.version, 1);
  assert.equal((await s.load("stranger")).draft, null);
  await assert.rejects(
    () => s.saveDraft(client.userId, p),
    (e) => e.status === 409,
  );
  const saved = await s.submit(client.userId, { ...p, version: 1 });
  assert.equal((await s.load(client.userId)).draft, null);
  const duplicate = input();
  await assert.rejects(
    () => s.submit(client.userId, duplicate),
    (e) => e.status === 409,
  );
  assert.notEqual(
    (
      await s.submit(client.userId, {
        ...duplicate,
        acknowledgeDuplicate: true,
      })
    ).id,
    saved.id,
  );
});
test("stale program drafts and revoked consent cannot publish; free logs do not change coach plans or active workout", async (t) => {
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const plan = {
    id: randomUUID(),
    title: "תוכנית אימון",
    items: [{ ...defaultPrescription("goblet"), targetRpe: 8 }],
  };
  await f.care.assign(coach, client.userId, plan);
  const s = retrospectiveWorkoutStore(f.db),
    ctx = await s.load(client.userId),
    p = {
      ...input(),
      source: "program",
      programToken: ctx.programToken,
      programId: ctx.programId,
      dayId: "1",
    };
  p.exercises[0].sourceOccurrenceId = ctx.plan[0].occurrenceId;
  const active = await f.training.start(client.userId, {
    requestId: randomUUID(),
    before: 0,
  });
  const saved = await s.submit(client.userId, p);
  assert.equal(saved.retrospective.prescription[0].targetRpe, 8);
  assert.equal((await f.training.feed(client.userId)).active.id, active.id);
  assert.equal((await f.training.getPlan(client.userId))[0].targetRpe, 8);
  f.sql
    .prepare(
      "UPDATE user_consents SET accepted=0 WHERE user_id='client' AND consent_id='health'",
    )
    .run();
  await assert.rejects(
    () => s.submit(client.userId, { ...input(), acknowledgeDuplicate: true }),
    (e) => e.status === 403,
  );
});
test("all-unknown performed sets stay gaps in estimates, CSV and summaries", async (t) => {
  const { workoutFinishSummary } = await import("../lib/workout-finish.ts");
  const { workoutExportCsv } = await import("../lib/workout-export.ts");
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const p = input();
  p.exercises[0].sets = [
    { done: true, amount: null, weight: null, actualRpe: null },
  ];
  const saved = await retrospectiveWorkoutStore(f.db).submit(client.userId, p);
  assert.equal(workoutFinishSummary(saved, []).volumeKg, null);
  assert.deepEqual(workoutFinishSummary(saved, []).comparisons[0].current, {
    weight: null,
    reps: null,
    estimate: null,
  });
  assert.equal(performancePoints([saved], "goblet")[0].e1rm, null);
  assert.equal(performancePoints([saved], "goblet")[0].weight, null);
  const line = workoutExportCsv([saved]).split("\n")[1];
  assert.ok(!line.includes("null"));
  assert.ok(!line.includes("undefined"));
});
test("weekly report store preserves unknown pain; date display and export use the performed calendar date", async (t) => {
  const { weeklyProgressStore } =
    await import("../lib/weekly-progress-store.ts");
  const { formatDate } = await import("../lib/training.ts");
  const { workoutExportRows } = await import("../lib/workout-export.ts");
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const p = input();
  const s = await retrospectiveWorkoutStore(f.db).submit(client.userId, p);
  assert.equal(
    (
      await weeklyProgressStore(f.db).report(
        client,
        client.userId,
        "2026-10-18",
      )
    ).current.workoutPain.before.reported,
    0,
  );
  assert.equal(workoutExportRows([s])[1][0], "2026-10-20");
  assert.equal(
    formatDate(s.startedAt),
    new Intl.DateTimeFormat("he-IL", {
      timeZone: "Asia/Jerusalem",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(s.startedAt)),
  );
});
test("stale tab cannot overwrite a new draft after the previous draft is submitted", async (t) => {
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const s = retrospectiveWorkoutStore(f.db),
    a = input(),
    b = input();
  await s.saveDraft(client.userId, a);
  await s.submit(client.userId, { ...a, version: 1 });
  await s.saveDraft(client.userId, b);
  await assert.rejects(
    () => s.saveDraft(client.userId, { ...a, version: 1, note: "stale tab" }),
    (e) => e.status === 409,
  );
  assert.equal((await s.load(client.userId)).draft.requestId, b.requestId);
  await assert.rejects(
    () => s.saveDraft(client.userId, a),
    (e) => e.status === 409,
  );
});
test("cardio-only program logging retains unknown duration and repeated legacy occurrences stay separate", () => {
  const plan = [
    defaultPrescription("cardio:walking"),
    defaultPrescription("goblet"),
    defaultPrescription("goblet"),
  ];
  const p = {
    ...input(),
    source: "program",
    dayId: "1",
    exercises: [
      {
        ...input().exercises[0],
        exerciseId: "cardio:walking",
        sourceOccurrenceId: "1:cardio:walking",
        sets: [{ done: true, amount: null, weight: null, actualRpe: null }],
      },
      { ...input().exercises[0], sourceOccurrenceId: "1:goblet:2" },
    ],
  };
  const r = parseRetrospectiveWorkout(p, plan, now);
  assert.equal(r.items[0].cardioResult.status, "completed");
  assert.equal(r.items[0].cardioResult.metrics.durationSeconds, undefined);
  assert.equal(r.items[1].occurrenceId, "1:goblet:2");
});
test("explicit null set targets and missing cardio duration are never filled from defaults", async (t) => {
  const { performedCardioSeconds } = await import("../lib/cardio.ts");
  const { cardioProgress } = await import("../lib/cardio-progress.ts");
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const p = {
    ...input(),
    exercises: [
      {
        ...input().exercises[0],
        exerciseId: "cardio:walking",
        sets: [{ done: true, amount: null, weight: null, actualRpe: null }],
      },
    ],
  };
  const saved = await retrospectiveWorkoutStore(f.db).submit(client.userId, p);
  assert.equal(performedCardioSeconds(saved.items[0].cardioResult), null);
  assert.equal(
    weeklyProgress([saved], [], "2026-10-18").current.cardio.minutes,
    null,
  );
  const plan = [
    {
      ...defaultPrescription("goblet"),
      occurrenceId: "a",
      targetRpe: 8,
      targetRpes: [null, 9],
    },
  ];
  const r = parseRetrospectiveWorkout(
    {
      ...input(),
      source: "program",
      exercises: [
        {
          ...input().exercises[0],
          sourceOccurrenceId: "a",
          sets: [
            { done: true, amount: 8, weight: 20, actualRpe: 7 },
            { done: false, amount: null, weight: null },
          ],
        },
      ],
    },
    plan,
    now,
  );
  assert.equal(r.items[0].targetRpes[0], null);
  assert.equal(r.items[0].targetRpes[1], 9);
});
test("overnight live workout completed on the performed date triggers the duplicate warning", async (t) => {
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  await f.training.savePlan(client.userId, defaultPrescription("goblet"));
  const s = await f.training.start(client.userId, {
    requestId: randomUUID(),
    before: 0,
  });
  f.sql
    .prepare(
      "UPDATE training_sessions SET status='completed',started_at='2026-10-19T20:30:00.000Z',finished_at='2026-10-19T22:30:00.000Z' WHERE id=?",
    )
    .run(s.id);
  await assert.rejects(
    () => retrospectiveWorkoutStore(f.db).submit(client.userId, input()),
    (e) => e.status === 409 && e.code === "duplicate_workout",
  );
});
test("program changes after draft creation and revocation during commit cannot save a historical record", async (t) => {
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  await f.training.savePlan(client.userId, defaultPrescription("goblet"));
  const store = retrospectiveWorkoutStore(f.db),
    ctx = await store.load(client.userId);
  const p = {
    ...input(),
    source: "program",
    dayId: "1",
    programId: ctx.programId,
    programToken: ctx.programToken,
    exercises: [
      { ...input().exercises[0], sourceOccurrenceId: ctx.plan[0].occurrenceId },
    ],
  };
  await store.saveDraft(client.userId, p);
  await f.training.savePlan(client.userId, {
    ...defaultPrescription("goblet"),
    sets: 5,
  });
  await assert.rejects(
    () => store.submit(client.userId, { ...p, version: 1 }),
    (e) => e.status === 409,
  );
  assert.equal((await store.load(client.userId)).draft.requestId, p.requestId);
  const batch = f.db.batch.bind(f.db);
  f.db.batch = async (statements) => {
    f.sql
      .prepare(
        "UPDATE user_consents SET accepted=0 WHERE user_id='client' AND consent_id='health'",
      )
      .run();
    return batch(statements);
  };
  await assert.rejects(
    () => store.submit(client.userId, { ...input(), version: 1 }),
    (e) => e.status === 409,
  );
  assert.equal((await f.training.feed(client.userId)).history.length, 0);
});

test("actual workout time is retained separately from creation and duplicate checks still cover the whole date", async (t) => {
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const store = retrospectiveWorkoutStore(f.db);
  const p = { ...input(), time: "19:45" };
  const saved = await store.submit(client.userId, p);
  assert.equal(saved.startedAt, "2026-10-20T16:45:00.000Z");
  assert.equal(saved.retrospective.performedAt, saved.startedAt);
  assert.equal(saved.retrospective.recordedAt, now.toISOString());
  assert.equal(saved.retrospective.timeZone, "Asia/Jerusalem");
  assert.equal(saved.retrospective.time, "19:45");
  await assert.rejects(() => store.submit(client.userId, {...input(), time: "08:00"}), e => e.code === "duplicate_workout");
  const next = await store.submit(client.userId, {...input(), time: "08:00", acknowledgeDuplicate: true});
  assert.notEqual(next.id, saved.id);
  assert.equal((await store.submit(client.userId, p)).id, saved.id);
  await assert.rejects(() => store.submit(client.userId, {...p, time: "19:46"}), e => e.status === 409);
});

test("a date-only workout alongside a timed workout cannot establish a new PR after reload", async t => {
  const { performanceSummary } = await import('../lib/performance.ts');
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const store = retrospectiveWorkoutStore(f.db);
  const timed = { ...input(), time: "19:45" };
  timed.exercises[0].sets[0].weight = 50;
  await store.submit(client.userId, timed);
  await store.submit(client.userId, { ...input(), acknowledgeDuplicate: true });
  const feed = await f.training.feed(client.userId);
  const points = performancePoints(feed.history, 'goblet');
  assert.equal(points.length, 2);
  assert.deepEqual(performanceSummary(points), { best: 68.3, last: null, isPr: false });
});

test("same-day assigned history cannot create record alerts from a midnight placeholder", async t => {
  const { workoutFinishSummary } = await import('../lib/workout-finish.ts');
  const { workoutRecordNotifications } = await import('../lib/workout-record-notifications.ts');
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  await f.care.assign(coach, client.userId, {
    id: randomUUID(), title: "Test", items: [{ ...defaultPrescription("goblet"), targetRpe: 8 }],
  });
  const store = retrospectiveWorkoutStore(f.db);
  const ctx = await store.load(client.userId);
  for (const time of [null, "19:45"]) {
    const p = { ...input(), source: "program", programId: ctx.programId, programToken: ctx.programToken,
      dayId: "1", ...(time ? { time } : {}), acknowledgeDuplicate: !!time };
    p.exercises[0].sourceOccurrenceId = ctx.plan[0].occurrenceId;
    if (time) p.exercises[0].sets[0].weight = 50;
    await store.submit(client.userId, p);
  }
  const { history } = await f.training.feed(client.userId);
  assert.equal(history.length, 2);
  const { smartNotifications } = await import('../lib/smart-notifications.ts');
  const nextDay = new Date("2026-10-21T12:00Z");
  assert.deepEqual(workoutRecordNotifications(history, nextDay), []);
  const alerts = await smartNotifications(f.db, client.userId, nextDay);
  assert.equal(alerts.some(i => i.id.startsWith("record:")), false);
  assert.ok(alerts.some(i => i.id.startsWith("followup:")));
  for (const s of history) {
    const summary = workoutFinishSummary(s, history);
    assert.equal(summary.recordCount, 0);
    assert.equal(summary.comparisons[0].orderUnknown, true);
    assert.equal(summary.sets, 1);
  }
});

test("two assigned days logged on one date without a known order require a one-time workout choice", async t => {
  const { homeWorkoutPreview, todayWorkoutItems } = await import('../lib/home-workout.ts');
  const { startWorkoutChoice } = await import('../lib/workout-choice.ts');
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const days = ["1", "2", "3"];
  await f.care.assign(coach, client.userId, {
    id: randomUUID(), title: "Test", items: days.map(dayId => ({ ...defaultPrescription("goblet"), dayId, targetRpe: 8 })),
  });
  const store = retrospectiveWorkoutStore(f.db);
  const ctx = await store.load(client.userId);
  for (const dayId of ["1", "2"]) {
    const p = { ...input(), source: "program", programId: ctx.programId, programToken: ctx.programToken,
      dayId, ...(dayId === "1" ? { time: "19:45" } : { acknowledgeDuplicate: true }) };
    p.exercises[0].sourceOccurrenceId = ctx.plan.find(item => item.dayId === dayId).occurrenceId;
    await store.submit(client.userId, p);
  }
  const { history } = await f.training.feed(client.userId);
  assert.equal(history.length, 2);
  const preview = homeWorkoutPreview(ctx.plan, history, "coached", "fixed", ctx.programId);
  assert.equal(preview.day, undefined);
  assert.equal(todayWorkoutItems(ctx.plan, history, "coached", "fixed", ctx.programId, null).kind, "choose");
  const dayId = startWorkoutChoice("fixed", days, preview.day, "3");
  const active = await f.training.start(client.userId, { requestId: randomUUID(), before: 0, dayId });
  assert.deepEqual(active.items.map(i => i.dayId), ["3"]);
  const logged = await f.training.patch(client.userId, {
    id: active.id, version: active.version, action: "set", exerciseId: "goblet",
    setIndex: 0, amount: 8, weight: 35, done: true, actualRpe: 8,
  });
  await f.training.patch(client.userId, { id: active.id, version: logged.version, action: "finish", after: 0 });
  const updated = await f.training.feed(client.userId);
  assert.equal(homeWorkoutPreview(ctx.plan, updated.history, "coached", "fixed", ctx.programId).day, "1");
});

test("past workout grouping blocks the entire draft without changing its other sets", () => {
  const draft = input();
  const sets = draft.exercises[0].sets;
  sets.push({ ...sets[0], weight: "1,000" });
  const original = structuredClone(draft);
  const blocked = prepareRetrospectiveDraft(draft);
  assert.equal(blocked.payload, undefined);
  assert.deepEqual([blocked.field, blocked.row, blocked.index], ["weight", 0, 1]);
  assert.deepEqual(draft, original);
  for (const [text, expected] of [["1000", 1000], ["1.000", 1], ["96,375", 96.375], ["", null]]) {
    sets[1].weight = text;
    const saved = prepareRetrospectiveDraft(draft).payload.exercises[0].sets;
    assert.deepEqual(saved, [original.exercises[0].sets[0], { ...sets[1], weight: expected }]);
  }
});

test("correcting a late entry into and out of a live workout updates record alerts after reload", async t => {
  const { workoutRecordNotifications } = await import('../lib/workout-record-notifications.ts');
  const f = platform(t, { now: now.toISOString() });
  await f.connect();
  const owner = client.userId;
  await f.care.assign(coach, owner, {
    id: randomUUID(), title: "Synthetic", items: [{ ...defaultPrescription("goblet"), sets: 1, reps: 8, targetRpe: 8 }],
  });
  const active = await f.training.start(owner, { requestId: randomUUID(), before: 0 });
  const logged = await f.training.patch(owner, {
    action: "set", id: active.id, version: active.version, exerciseId: "goblet",
    setIndex: 0, amount: 8, weight: 100, done: true, actualRpe: 7,
  });
  await f.training.patch(owner, { action: "finish", id: active.id, version: logged.version, after: 0 });
  f.sql.prepare("UPDATE training_sessions SET started_at=?,finished_at=? WHERE id=?")
    .run("2026-10-20T08:00:00Z", "2026-10-20T09:00:00Z", active.id);
  const store = retrospectiveWorkoutStore(f.db);
  const ctx = await store.load(owner);
  const add = (date, weight) => {
    const p = { ...input(), source: "program", programId: ctx.programId, programToken: ctx.programToken,
      dayId: "1", date, time: "10:30", acknowledgeDuplicate: true, before: 0, after: 0 };
    p.exercises[0].sourceOccurrenceId = ctx.plan[0].occurrenceId;
    p.exercises[0].sets[0].weight = weight;
    return store.submit(owner, p);
  };
  await add("2026-10-19", 80);
  const entry = await add("2026-10-20", 90);
  for (const [time, expected] of [["10:30", 2], ["11:30", 0], ["10:59", 2]]) {
    const { draft } = await store.loadEntry(owner, entry.id);
    if (draft.time !== time) await store.correct(owner, { ...draft, time, acknowledgeDuplicate: true });
    const { history } = await f.training.feed(owner);
    assert.equal(history.length, 3);
    assert.equal(history.find(s => s.id === entry.id).items[0].results[0].weight, 90);
    const alerts = workoutRecordNotifications(history, new Date("2026-10-21T12:00Z"));
    assert.equal(alerts.length, expected, time);
    assert.equal(new Set(alerts.map(a => a.id)).size, expected);
  }
});
