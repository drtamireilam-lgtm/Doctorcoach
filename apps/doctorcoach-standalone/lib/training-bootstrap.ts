import {programSplitStore} from './program-split-store.ts';
import {workoutPreferencesStore} from './workout-preferences.ts';
import {trainingAccess,type TrainingAccess} from './training-access.ts';
import {trainingStore} from './training-store.ts';
import {legacyLogsStore} from './legacy-logs-store.ts';
import {favoritesStore} from './favorites-store.ts';
import type {ProgramAuthorConfig} from './program-author.ts';
import type {ProgramSplit} from './program-split.ts';
import type {WorkoutPreference} from './workout-choice.ts';
import type {PlanItem,TrainingFeed,LegacyLog} from './training.ts';
export type TrainingProgramRead={split:ProgramSplit|null;workoutPreference:WorkoutPreference;items:PlanItem[];access:TrainingAccess};
export type TrainingBootstrap={program:TrainingProgramRead;feed:TrainingFeed;logs:LegacyLog[];favorites:string[]};
/** The same reads as the existing program endpoint, without changing the
 * plan guard, the owner binding, or the subsequent independent access check. */
export async function readTrainingProgram(db:D1Database,owner:string,config:ProgramAuthorConfig={}):Promise<TrainingProgramRead>{
 const store=trainingStore(db,config);
 const [split,workoutPreference,authorized]=await Promise.all([
  programSplitStore(db,config).get(owner),
  workoutPreferencesStore(db).get(owner),
  (async()=>{const items=await store.getPlan(owner);const access=await trainingAccess(db,owner,config);return {items,access};})()
 ]);
 return {split,workoutPreference,...authorized};
}
/** This is request-scoped fan-out, NOT a cache. The route supplies the
 * authenticated user's canonical owner ID; every original store is retained. */
export async function readTrainingBootstrap(db:D1Database,owner:string,config:ProgramAuthorConfig={}):Promise<TrainingBootstrap>{
 const [program,feed,logs,favorites]=await Promise.all([
  readTrainingProgram(db,owner,config),
  trainingStore(db,config).feed(owner),
  legacyLogsStore(db,config).list(owner),
  favoritesStore(db).list(owner)
 ]);
 return {program,feed,logs,favorites};
}
