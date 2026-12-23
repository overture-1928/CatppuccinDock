import { useEffect, useRef, type KeyboardEvent } from "react";

type Position = { key:string; top:number; outer:number };

export function useCatalogNavigation(open:boolean, filter:string, query:string, category:string, scope:string, page:number) {
  const search=useRef<HTMLInputElement>(null);
  const results=useRef<HTMLDivElement>(null);
  const positions=useRef(new Map<string, Position>());
  const choices=()=>Array.from(results.current?.querySelectorAll<HTMLButtonElement>("button[data-choice]")??[]);

  useEffect(()=>{
    results.current?.scrollTo(0,0);
  },[query,category,scope,page]);

  useEffect(()=>{
    if(!open || !results.current)return;
    const grid=results.current;
    const dialog=grid.closest("dialog");
    const previous=positions.current.get(filter);
    positions.current.delete(filter);
    const cards=choices();
    const found=cards.find(el=>el.dataset.choice===previous?.key);
    if(dialog)dialog.scrollTop=previous?.outer??0;
    grid.scrollTop=previous?.top??0;
    // Avoid opening the soft keyboard on touch devices.
    const input=matchMedia("(pointer:fine)").matches ? search.current : null;
    const next=found ?? input ?? cards.find(el=>el.dataset.match==="true") ?? cards[0];
    next?.focus({preventScroll:true});
    if(found)found.scrollIntoView({block:"nearest"});
  },[open,filter]);

  function remember(key:string) {
    const grid=results.current;
    if(grid)positions.current.set(filter,{key,top:grid.scrollTop,outer:grid.closest("dialog")?.scrollTop??0});
  }

  function navigate(event:KeyboardEvent<HTMLElement>, clear:()=>void, back:()=>void) {
    if(event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode===229 ||
       event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)return;
    const target=event.target as HTMLElement;
    const typing=target===search.current;
    const key=event.key;
    if(key==="Escape" && (typing||results.current?.contains(target))){
      if(typing && query){event.preventDefault();clear();}
      else if(filter){event.preventDefault();back();}
      return;
    }
    if(typing && !["Enter","ArrowUp","ArrowDown"].includes(key))return;
    if(!typing && (!target.matches("button[data-choice]") || !results.current?.contains(target)))return;
    const cards=choices();
    if(!cards.length){
      if(typing)results.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
      return;
    }
    const index=cards.indexOf(target as HTMLButtonElement);
    if(typing){
      event.preventDefault();
      if(key==="Enter" && cards.length===1 && query.trim())cards[0].click();
      else cards[key==="ArrowUp"?cards.length-1:0].focus();
      return;
    }
    if(index<0 || !["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End"].includes(key))return;
    // Measure the actual first row so arrows follow wrapping at any width.
    const columns=cards.findIndex(card=>card.offsetTop!==cards[0].offsetTop);
    const stride=columns<0 ? cards.length : columns;
    const move:Record<string,number>={Home:0,End:cards.length-1,ArrowLeft:index-1,ArrowRight:index+1,
      ArrowUp:index-stride,ArrowDown:index+stride};
    event.preventDefault();
    if(move[key]<0 && key==="ArrowUp" && search.current)search.current.focus();
    else cards[Math.max(0,Math.min(cards.length-1,move[key]))].focus();
  }
  return {search,results,remember,navigate};
}
