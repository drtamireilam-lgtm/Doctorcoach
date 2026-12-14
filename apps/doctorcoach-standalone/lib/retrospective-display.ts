import { durationLabel, workoutMinutesLabel, type TrainingSession } from "./training.ts";

export function recordedWorkoutDuration(session: TrainingSession, language: 'he' | 'en' = 'he') {
  if (session.retrospective) {
    const minutes = session.retrospective.durationMinutes;
    if (minutes == null) return language === 'en' ? 'Duration not reported' : 'משך לא דווח';
    return workoutMinutesLabel(minutes, language);
  }
  return durationLabel(
    session.startedAt,
    session.finishedAt ?? session.startedAt,
    language,
  );
}
