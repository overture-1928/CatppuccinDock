export function locationFlags(t,slot,item){
  return {home:!!slot&&t.home!==false,library:t.library??!!item,top:!!t.top,footer:t.footer??!!slot?.footer,
    rail:(t.rail??slot?.side??!!slot)&&!t.hide?.includes("rail")};
}
export function slide(rows,id,patch){
  return rows.map(t=>{
    if(t.i!==id||t.locked)return t;
    const value=(k,min,max)=>Math.max(min,Math.min(max,Number.isFinite(patch[k])?Math.round(patch[k]):t[k]));
    const w=value("w",3,12);
    return {...t,w,h:value("h",3,16),x:value("x",0,12-w),y:value("y",0,120000)};
  });
}
export function overlaps(rows){
  return rows.some((t,i)=>rows.slice(i+1).some(s=>!(t.layer||s.layer)&&t.x<s.x+s.w&&s.x<t.x+t.w&&t.y<s.y+s.h&&s.y<t.y+t.h));
}
export function localList(key,read){
  try{const list=JSON.parse(read(key));return Array.isArray(list)?list:[];}catch{return []}
}
