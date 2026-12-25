import {workoutTimestamp} from './workout-context.ts';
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

export function workoutPainChartData(history: readonly TrainingSession[], language: 'he' | 'en') {
  const calendar = new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'he-IL', {
    timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric',
  });
  return history.slice(0, 8).reverse().map(session => ({
    date: calendar.format(new Date(workoutTimestamp(session.finishedAt ?? session.startedAt))),
    before: session.before,
    after: session.after,
  }));
}
