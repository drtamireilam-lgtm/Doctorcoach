import type {
  RetrospectiveDraft,
  RetrospectiveExercise,
  RetrospectiveSet,
} from "./retrospective-workout.ts";
import { defaultPrescription, unitMax, type PlanItem } from "./training.ts";
import { workoutDayId } from "./workout-days.ts";
import { hasAmbiguousLoadComma } from "./load-units.ts";
import { normalizeSetDecimal, parseSetAmount } from "./set-decimal.ts";

// Only the editor can contain unfinished numeric strings. The store and API
// continue to distinguish an unreported value (null) from a reported zero.
type NumericInput = number | string | null;
export type EditableSet = Omit<RetrospectiveSet, "amount" | "weight" | "actualRpe"> & {
  amount: NumericInput;
  weight: NumericInput;
  actualRpe: NumericInput;
};
export type EditableExercise = Omit<RetrospectiveExercise, "sets"> & {
  sets: EditableSet[];
};
export type EditableDraft = Omit<RetrospectiveDraft, "exercises" | "durationMinutes" | "before" | "after"> & {
  durationMinutes: NumericInput;
  before: NumericInput;
  after: NumericInput;
  exercises: EditableExercise[];
};

function decimal(input: NumericInput) {
  if (typeof input !== "string") return input;
  const normalized = normalizeSetDecimal(input);
  return normalized === "" ? null : normalized === null ? NaN : Number(normalized);
}

// The same exercise can occur twice with different prescribed units.
export function retrospectiveFields(row: EditableExercise, plan: PlanItem[]) {
  const original = plan.find(
    (item) => (item.occurrenceId ?? `${workoutDayId(item)}:${item.exerciseId}`) === row.sourceOccurrenceId,
  );
  const unit = original?.exerciseId === row.exerciseId
    ? original.unit
    : row.exerciseId ? defaultPrescription(row.exerciseId).unit : "reps";
  const max = row.exerciseId?.startsWith("cardio:") ? 86400 : unitMax[unit];
  return { original, unit, max };
}

export function prepareRetrospectiveDraft(draft: EditableDraft, plan: PlanItem[] = []) {
  const durationMinutes = decimal(draft.durationMinutes);
  const before = decimal(draft.before);
  const after = decimal(draft.after);
  if (durationMinutes !== null && !(durationMinutes >= 1 && durationMinutes <= 1440))
    return { field: "durationMinutes" } as const;
  if (before !== null && !(before >= 0 && before <= 10))
    return { field: "before" } as const;
  if (after !== null && !(after >= 0 && after <= 10))
    return { field: "after" } as const;

  const exercises: RetrospectiveExercise[] = [];
  for (const [row, exercise] of draft.exercises.entries()) {
    const { max } = retrospectiveFields(exercise, plan);
    const sets: RetrospectiveSet[] = [];
    for (const [index, set] of exercise.sets.entries()) {
      const raw = String(set.amount ?? "").trim();
      const amount = parseSetAmount(raw, max);
      if (raw && amount === null)
        return { field: "amount", row, index } as const;
      // This editor always displays kg, even for a plan prescribed in pounds.
      if (typeof set.weight === "string" && hasAmbiguousLoadComma(set.weight, "kg"))
        return { field: "weight", row, index, ambiguousComma: true } as const;
      const weight = decimal(set.weight);
      const actualRpe = decimal(set.actualRpe);
      if (weight !== null && !(weight >= 0 && weight <= 1000))
        return { field: "weight", row, index } as const;
      if (actualRpe !== null && !(actualRpe >= 1 && actualRpe <= 10 && Number.isInteger(actualRpe * 2)))
        return { field: "actualRpe", row, index } as const;
      sets.push({ ...set, amount, weight, actualRpe });
    }
    exercises.push({ ...exercise, sets });
  }
  return { payload: { ...draft, durationMinutes, before, after, exercises } satisfies RetrospectiveDraft };
}
