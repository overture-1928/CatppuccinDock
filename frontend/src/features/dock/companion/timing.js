const samples = new Map();
export function measure(owner,key,start){
  const table=samples.get(owner)||new Map();
  const count=(table.get(key)?.count||0)+1;
  table.delete(key);
  table.set(key,{count,ms:Math.round((performance.now()-start)*10)/10});
  if(table.size>150)table.delete(table.keys().next().value);
  samples.set(owner,table);
  if(samples.size>3)samples.delete(samples.keys().next().value);
}
export const timings=owner=>Object.fromEntries(samples.get(owner)||[]);

