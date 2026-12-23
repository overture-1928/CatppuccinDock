import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { remember, stored } from "../../shared/core/storage";
import { tr } from "../../shared/lib/locale";
import "./music-volume.css";

// A track preference may override the level, never the user's mute switch.
export function usePlayerLevel(owner, preference) {
  const key="dock:volume:"+owner;
  const mutedKey="dock:muted:"+owner;
  const [normal,setNormal]=useState(()=>{
    const v=Number(stored(key));
    return v>0 && v<=100 ? Math.round(v) : 80;
  });
  const [muted,setMuted]=useState(()=>stored(mutedKey)==="1");
  const [override,setOverride]=useState(null);
  const selected=preference==null ? normal : override??preference;
  const volume=muted ? 0 : selected;
  const last=useRef(normal);
  function level(value) {
    if(!Number.isFinite(value))return;
    const next=Math.min(100,Math.max(0,Math.round(value)));
    setMuted(next===0);
    if(!next)return;
    last.current=next;
    if(preference==null)setNormal(next);
    else setOverride(next);
  }
  function mute(){
    if(volume)setMuted(true);
    else if(selected)setMuted(false);
    else level(last.current);
  }
  useEffect(()=>{remember(key,String(normal));},[key,normal]);
  useEffect(()=>{remember(mutedKey,muted?"1":"0");},[mutedKey,muted]);
  return {volume,level,mute,resetLevel:()=>setOverride(null)};
}

export function MusicVolume({volume,level,mute,host}) {
  const Speaker=volume===0 ? VolumeX : volume<=45 ? Volume1 : Volume2;
  const action=tr(volume ? "음소거" : "음소거 해제");
  const label=tr("음량")+" "+volume+"%";
  const control=<div className="music-level" data-silent={!volume}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
      if(e.code==="KeyM"){
        e.preventDefault();
        if(!e.repeat)mute();
      }
    }}>
    <button type="button" aria-label={action} aria-keyshortcuts="M" title={action+" · M"} onClick={mute}><Speaker size={16}/></button>
    <input type="range" className="nx-volume" min="0" max="100" step="1"
      aria-label={tr("음량")} title={label} aria-valuetext={volume+"%"}
      style={{"--level":volume+"%"}} value={volume}
      onChange={e=>level(e.currentTarget.valueAsNumber)}/>
    <span aria-hidden="true">{volume}%</span>
  </div>;
  return host ? createPortal(control,host) : control;
}
