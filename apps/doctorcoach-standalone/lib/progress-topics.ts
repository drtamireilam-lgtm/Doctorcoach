import type {ProgressCard} from './progress-layout.ts';
export const progressTopics=['overview','strength','body','activity'] as const;
export type ProgressTopic=typeof progressTopics[number];
export const progressTopicForCard:Record<ProgressCard,ProgressTopic>={consistency:'overview',performance:'strength',recovery:'activity',body:'body',timeline:'overview'};
export const progressTopicEvent='doctorcoach-progress-topic';
export function isProgressTopic(value:unknown):value is ProgressTopic{return typeof value==='string'&&(progressTopics as readonly string[]).includes(value);}
export function progressTopicOrder(order:readonly ProgressCard[]):ProgressTopic[]{
 const defaultOrder=['consistency','performance','recovery','body','timeline'];
 if(order.every((id,i)=>id===defaultOrder[i]))return [...progressTopics];
 return [...new Set([...order.map(id=>progressTopicForCard[id]),...progressTopics])];
}
export function requestProgressTopic(topic:ProgressTopic){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(progressTopicEvent,{detail:{topic}}));}
