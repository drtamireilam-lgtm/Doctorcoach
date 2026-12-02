import {TrainingError} from './training.ts';
import {israelDay} from './workout-context.ts';
export type CalendarEntry={id:string;day:string;kind:'workout'|'rest';dayId:string|null;planMode:'self'|'coached';programId:string|null;reminder:boolean;version:number};
export type CalendarActual={id:string;day:string;dayId:string|null;planMode:string;programId:string|null};
export type CalendarAppointment={id:string;day:string;at:string};
export type CalendarPhase={title:string;block:string;start:string;end:string;programId:string};
export type CalendarData={ownerId:string;today:string;entries:CalendarEntry[];actual:CalendarActual[];appointments:CalendarAppointment[];days:{id:string;label:string}[];canSchedule:boolean;mode:string;programId:string|null;phases:CalendarPhase[]};
export function calendarDate(value:unknown):string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value||value<'1900-01-01'||value>'2200-01-01')throw new TrainingError('תאריך לא תקין.');
 return value;
}
export function shiftCalendarDay(day:string,offset:number){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}
export function calendarRange(from:unknown,to:unknown){const start=calendarDate(from),end=calendarDate(to);if(end<start||end>shiftCalendarDay(start,41))throw new TrainingError('טווח היומן מוגבל ל־42 ימים.');return {start,end};}
export function calendarViewRange(day:string,view:'day'|'week'|'month'){
 if(view==='day')return {start:day,end:day};
 if(view==='week'){const start=shiftCalendarDay(day,-new Date(day+'T12:00:00Z').getUTCDay());return {start,end:shiftCalendarDay(start,6)};}
 const first=day.slice(0,7)+'-01',start=shiftCalendarDay(first,-new Date(first+'T12:00:00Z').getUTCDay());return {start,end:shiftCalendarDay(start,41)};
}
export function matchesCalendar(entry:CalendarEntry,actual:CalendarActual){return entry.kind==='workout'&&actual.day===entry.day&&actual.dayId===entry.dayId&&actual.planMode===entry.planMode&&actual.programId===entry.programId;}
export function calendarStatus(entry:CalendarEntry,actual:CalendarActual[],today:string){return entry.kind==='rest'?'rest':actual.some(a=>matchesCalendar(entry,a))?'completed':entry.day<today?'unrecorded':'planned';}
export const calendarToday=()=>israelDay(new Date().toISOString());
