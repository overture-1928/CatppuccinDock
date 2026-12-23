export function passages(text){
 const rows=[]
 for(const [index,p] of text.split(/\n/).entries()){
 for(const s of p.match(/[^.!?。！？]+[.!?。！？]*|[.!?。！？]+/gu)||[]){
 for(let i=0;i<s.length;i+=180){const body=s.slice(i,i+180).trim();if(body)rows.push({body,index})}
 }
 }
 return rows
}
export function bounds(text,row){
 if(!row.quote)return null
 const points=[],len=row.quote.length
 let pos=-1
 while((pos=text.indexOf(row.quote,pos+1))!==-1){
 const score=Number(!!row.before&&text.slice(Math.max(0,pos-row.before.length),pos)===row.before)+Number(!!row.after&&text.slice(pos+len,pos+len+row.after.length)===row.after)
 points.push({start:pos,end:pos+len,score})
 if(points.length>500)break
 }
 return points.sort((a,b)=>b.score-a.score||Math.abs(a.start-row.start)-Math.abs(b.start-row.start))[0]||null
}
export function locateWords(data,term){
 const query=term.trim().toLowerCase()
 if(!query||!data?.words)return []
 const text=data.text.toLowerCase()
 const spans=[]
 for(let pos=0;pos<text.length;){
 const next=text.indexOf(query,pos)
 if(next===-1||spans.length>=100)break
 spans.push([next,next+query.length]);pos=next+query.length
 }
 return data.words.filter(([a,b])=>spans.some(([x,y])=>a<y&&b>x))
}
export function segments(chapters){
 const list=[]
 for(const [i,text] of chapters.entries()){
 const label=text.trim().slice(0,160).match(/계약서|영수증|설명서|invoice|receipt|contract|manual|청구서|납품서/i)?.[0]
 if(i===0||label||(!chapters[i-1]?.trim()&&text.trim()))list.push({index:i+1,name:(label||"문서")+" "+(i+1)})
 }
 return list.slice(0,30)
}
export const wordsOf=doc=>[doc.title,doc.note,doc.quote].join(" ").toLocaleLowerCase()


const reference = /\[\[([^\]\n]+)\]\]/g;
export function mentionsWiki(body, titles) {
  if (!body.includes("[[")) return false;
  for (const [, name] of body.matchAll(reference)) {
    if (titles.includes(name.trim())) return true;
  }
  return false;
}

export function renameWiki(rows,old,record,keep){
 const aliases=(old.aliases||[]).filter(v=>v!==record.title)
 if(keep)aliases.push(old.title)
 const next="[["+record.title+"]]"
 return rows.map(r=>{
 const original=r.id===old.id?{...record,aliases}:r
 if(keep||!mentionsWiki(original.body,[old.title]))return original
 return {...original,body:original.body.replace(reference,(match,name)=>name.trim()===old.title?next:match),versions:[r.body,...r.versions||[]].slice(0,5)}
 })
}
export function numbers(text){
 const found=[]
 const pattern=/(\d{4}[-./]\d{1,2}[-./]\d{1,2})|([\d,]+(?:\.\d+)?)\s*(만원|원|USD|달러|KRW|TB|GB|MB|GiB|MiB|TiB|%)/giu
 for(const match of text.matchAll(pattern)){
 const [v,date,n,u]=match
 const units={tb:["GB",1000],gb:["GB",1],mb:["GB",.001],gib:["GiB",1],mib:["GiB",1/1024],tib:["GiB",1024],만원:["원",10000],krw:["원",1],달러:["USD",1]}
 const [unit,factor]=date?["날짜",1]:units[u.toLowerCase()]||[u.toUpperCase(),1]
 const value=date?date.split(/[-./]/).map(n=>n.padStart(2,"0")).join("-"):Number(n.replaceAll(",",""))*factor
 if(!date&&!Number.isFinite(value))continue
 const line=text.slice(0,match.index).split("\n").length
 found.push({v,value,unit,line,index:match.index})
 if(found.length>=300)break
 }
 return found
}

