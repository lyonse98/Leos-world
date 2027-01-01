// Sit-down podcast mode (Erik, Dec 31 2026): composed library episode
// by thread / neighborhood / city, no travel, no GPS relevance.
import type { LibraryIndexEntry } from './backend';
import { ROUTE_TAGS } from '../data/routeTags';
export type SitDownKind='thread'|'neighborhood'|'city';
export interface SitDownChoice{kind:SitDownKind;label:string;value:string}
export const SIT_DOWN_CHOICES:SitDownChoice[]=[
 {kind:'city',label:'San Diego — city episode',value:'san diego'},
 {kind:'neighborhood',label:'La Jolla',value:'la jolla'},
 {kind:'neighborhood',label:'Balboa Park',value:'balboa park'},
 {kind:'neighborhood',label:'Downtown',value:'downtown'},
 {kind:'neighborhood',label:'Ocean Beach',value:'ocean beach'},
 {kind:'neighborhood',label:'North Park',value:'north park'},
 {kind:'thread',label:'Navy & the sea',value:'Navy'},
 {kind:'thread',label:'Food & drink',value:'Food & Drink'},
 {kind:'thread',label:'Music',value:'Music'},
 {kind:'thread',label:'Sport',value:'Sport'},
];
const angleScore=(a:string)=>a.includes('archival')?9:a.includes('origin')?8:a.includes('people')?7:a.includes('event')?7:a.includes('cultural')?6:a.startsWith('landmark')?5:2;
export function composeSitDownEpisode(index:LibraryIndexEntry[],choice:SitDownChoice,cap=8):LibraryIndexEntry[]{
 const eligible=index.filter(e=>!e.angle.startsWith('filler')&&!e.angle.includes('kids')&&!e.angle.includes('corridor')&&!e.angle.includes('greet'));
 let pool=eligible;
 if(choice.kind==='neighborhood')pool=eligible.filter(e=>e.place_key.includes(choice.value));
 if(choice.kind==='thread')pool=eligible.filter(e=>(ROUTE_TAGS[`${e.place_key}|${e.angle}`]?.topics??[]).some(t=>t.toLowerCase().includes(choice.value.toLowerCase())));
 const intro=pool.find(e=>e.angle==='neighborhood_intro');
 const ranked=[...pool].filter(e=>e!==intro&&e.angle!=='neighborhood_intro').sort((a,b)=>angleScore(b.angle)-angleScore(a.angle));
 const seen=new Set<string>();const picked:LibraryIndexEntry[]=[];
 for(const e of ranked){if(seen.has(e.place_key))continue;seen.add(e.place_key);picked.push(e);if(picked.length>=cap-(intro?1:0))break;}
 // Arc: premise (strongest) -> middle -> payoff (second strongest last)
 if(picked.length>2){const payoff=picked.splice(1,1)[0];picked.push(payoff);}
 return intro?[intro,...picked]:picked;
}
