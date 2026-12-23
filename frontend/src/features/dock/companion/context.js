import { createContext, useContext } from "react";
export const Companion = createContext({ tile: () => ({}), data:null });
/** @returns {{show:(v:object)=>void,data: null | {tiles: {id:string,library?:boolean}[]}, tile: (id:string)=>{library?:boolean,adaptive_refresh?:boolean,refresh?:number,group?:string}}} */
export const useCompanion = () => useContext(Companion);
export const hidden = (rule, field) => !!rule.hide?.includes(field);
export const visuals = rule => ({
  "--cp-duration": (rule.duration ?? 180) + "ms",
  "--cp-motion": "cp-" + (rule.motion || "fade"),
});
