import {useEffect,useMemo,useRef,useState} from "react"
import {tr,region} from "../../../shared/lib/locale"
import {passages} from "./reading"
import {stored} from "../../../shared/core/storage"

export function useSpeech(owner){
 const key="dock:listen:"+owner
 const [state,save]=useState(()=>{
 try{return JSON.parse(stored(key))||{list:[],index:0,speed:1}}catch{return {list:[],index:0,speed:1}}
 })
 const {list,index,speed}=state
 const latest=useRef(state);latest.current=state
 const [playing,play]=useState(false),[error,fail]=useState("")
 const item=list[0],utterance=useRef(null)
 const parts=useMemo(()=>passages(item?.text||""),[item?.text])
 const voice=globalThis.speechSynthesis
 function update(patch){
 const next={...latest.current,...patch}
 try{localStorage.setItem(key,JSON.stringify(next));latest.current=next;save(next);fail("");return true}
 catch{play(false);fail("기기 저장 공간이 부족합니다. 대기열을 정리하세요.")}
 }
 function add(title,text){
 if(!text?.trim())return
 if(list.length>=15||list.reduce((n,v)=>n+v.text.length,0)+text.length>500000){
 fail("최대 15편, 본문 합계 50만 자까지 보관합니다.");return
 }
 return update({list:[...list,{title,text}]})
 }
 function move(step){
 let i=index
 while(parts[i]?.index===parts[index]?.index&&parts[i])i+=step
 if(step<0)while(i>0&&parts[i-1]?.index===parts[i]?.index)i--
 if(i>=parts.length){play(false);return}
 update({index:Math.max(0,i)})
 }
 function remove(n){
 if(n===0)play(false)
 update({list:list.filter((_,i)=>n!==i),index:n===0?0:index})
 }
 useEffect(()=>{
 if(!playing||!voice||!parts[index])return
 const message=new SpeechSynthesisUtterance(parts[index].body)
 message.lang=/[가-힣]/.test(parts[index].body)?"ko-KR":region();message.rate=speed;utterance.current=message
 message.onend=()=>{
 if(message!==utterance.current)return
 utterance.current=null
 if(index+1<parts.length)update({index:index+1})
 else{if(latest.current.list.length<=1)play(false);update({list:latest.current.list.slice(1),index:0})}
 }
 message.onerror=()=>{if(message===utterance.current){fail(tr("기기 음성을 확인하세요."));play(false)}}
 voice.speak(message)
 return ()=>{if(utterance.current===message){utterance.current=null;voice.cancel()}}
 },[playing,parts,index,speed,item])
 return {list,index,speed,update,play,move,add,playing,remove,error,parts,available:!!voice}
}

