import {stored} from "../../../shared/core/storage";
import {shapeChanges,metricShape} from "../../dock/companion/planning";
export const shapeKey=(owner,id)=>"dock:shape:"+owner+":"+id;
export function baseline(owner,id){
  try{return JSON.parse(stored(shapeKey(owner,id)))}catch{return null}
}
export function drift(owner,server){
  return shapeChanges(baseline(owner,server.id)?.fields,metricShape(server));
}

