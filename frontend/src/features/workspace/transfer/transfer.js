import {accountFetch} from "../../../shared/lib/accountRequests.js";
import {api} from "../../../shared/lib/api"
import {appUrl} from "../../../shared/lib/navigation"
export async function digest(blob){
 if(!crypto.subtle)throw Error("파일 비교와 이어 보내기는 HTTPS 또는 로컬 접속에서 지원합니다.")
 return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))].map(v=>v.toString(16).padStart(2,"0")).join("")
}
export async function fetchFile(id){
 const res=await accountFetch(appUrl("api/hub/forge/files/"+encodeURIComponent(id)),{cache:"no-store"})
 if(!res.ok)throw Error("계정 파일을 읽지 못했습니다.")
 return res.blob()
}
export async function upload(row,patch){
 const {file,name,album}=row
 if(!crypto.subtle&&file.size<=8*1024**2)return api("hub/forge/files?"+new URLSearchParams({name,album}),{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:file})
 const hash=await digest(file)
 if(row.expected&&row.expected!==hash)throw Error("처음 파일과 내용이 다릅니다.")
 const path="hub/transfers"
 const session=await api(path,{method:"POST",body:JSON.stringify({name,album,size:file.size,digest:hash})})
 const count=Math.ceil(file.size/session.chunk)
 let received=session.parts.length
 const status=()=>patch({detail:received+" / "+count+" 조각"})
 status()
 for(let n=0;n<count;n++){
 if(session.parts.includes(n))continue
 await api(path+"/"+session.id+"/"+n,{method:"PUT",headers:{"Content-Type":"application/octet-stream"},body:file.slice(n*session.chunk,(n+1)*session.chunk)})
 received++;status()
 }
 const result=await api(path+"/"+session.id+"/finish",{method:"POST"})
 if(result.digest!==hash)throw Error("파일의 검증값이 달라요.")
 patch({detail:"전체 파일 일치 · SHA-256 "+hash.slice(0,12)})
 return result
}
export async function compareFolder(local,remote){
 const result=[]
 const remaining=new Map(remote.map(f=>[f.id,f]))
 for(const file of local){
 const matches=remote.filter(r=>r.name===file.name&&remaining.has(r.id))
 const server=matches.find(v=>v.album===file.webkitRelativePath?.split("/").at(-2))||matches[0]
 let state="기기에만 있음"
 if(server){
 remaining.delete(server.id)
 if(server.size!==file.size)state="내용 다름"
 else{
 const sha=server.digest||await digest(await fetchFile(server.id))
 state=sha===await digest(file)?"일치":"내용 다름"
 }
 }
 result.push({name:file.webkitRelativePath||file.name,file,server,state})
 }
 return [...result,...[...remaining.values()].map(server=>({name:server.name,server,state:"서버에만 있음"}))]
}

