import type {
  RetrospectiveDraft,
  RetrospectiveExercise,
  RetrospectiveSet,
} from "./retrospective-workout.ts";
import { normalizeSetDecimal } from "./set-decimal.ts";

// Only the editor can contain unfinished decimal strings. The store and API
// continue to distinguish an unreported value (null) from a reported zero.
type DecimalInput = number | string | null;
export type EditableSet = Omit<RetrospectiveSet, "weight" | "actualRpe"> & {
  weight: DecimalInput;
  actualRpe: DecimalInput;
};
export type EditableExercise = Omit<RetrospectiveExercise, "sets"> & {
  sets: EditableSet[];
};
export type EditableDraft = Omit<RetrospectiveDraft, "exercises"> & {
  exercises: EditableExercise[];
};

function decimal(input: DecimalInput) {
  if (typeof input !== "string") return input;
  const normalized = normalizeSetDecimal(input);
  return normalized === "" ? null : normalized === null ? NaN : Number(normalized);
}

export function prepareRetrospectiveDraft(draft: EditableDraft) {
  const exercises: RetrospectiveExercise[] = [];
  for (const [row, exercise] of draft.exercises.entries()) {
    const sets: RetrospectiveSet[] = [];
    for (const [index, set] of exercise.sets.entries()) {
      const weight = decimal(set.weight);
      const actualRpe = decimal(set.actualRpe);
      if (weight !== null && !(weight >= 0 && weight <= 1000))
        return { field: "weight", row, index } as const;
      if (actualRpe !== null && !(actualRpe >= 1 && actualRpe <= 10 && Number.isInteger(actualRpe * 2)))
        return { field: "actualRpe", row, index } as const;
      sets.push({ ...set, weight, actualRpe });
    }
    exercises.push({ ...exercise, sets });
  }
  return { payload: { ...draft, exercises } satisfies RetrospectiveDraft };
}
