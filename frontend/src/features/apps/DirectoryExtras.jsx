import { ArrowUpRight, Box, FolderOpen, LayoutDashboard } from "lucide-react";
import { useCenter } from "../dock/center/useHub";
import { tr } from "../../shared/lib/locale.js";

// Match labels, never the contents of a custom app or its external URL.
export function useDirectoryExtras(matches) {
  const h=useCenter();
  if(!h.ready)return [];
  const actions=[
    {name:tr("내 앱"),icon:Box,run:()=>h.forge.launch("")},
    {name:tr("대시보드"),icon:LayoutDashboard,run:()=>h.forge.openBoard("")},
    {name:tr("내 자료"),icon:FolderOpen,run:()=>h.setPanel("자료")},
  ];
  if(!h.shield && !h.forge.masked){
    for(const app of h.forge.desk?.apps??[])actions.push({
      id:app.id,name:app.name,run:()=>h.forge.launch(app.id),count:app.rows.length,
    });
    for(const app of h.settings.plugins.filter(x=>x.type==="app"))
      actions.push({name:app.name,url:app.url});
  }
  return actions.filter(a=>matches(a.name));
}

export function DirectoryExtras({actions}) {
  if(!actions.length)return null;
  return <div className="hub-apps fg-launch tool-shortcuts">
    {actions.map((action,i)=>action.url?
      <a data-app-open key={i} title={action.name} href={action.url} target="_blank" rel="noopener noreferrer">
        <span>{action.name}</span><ArrowUpRight size={14}/>
      </a>:
      <button data-app-open key={action.id??i} title={action.name} onClick={action.run}>
        {action.icon && <action.icon size={14}/>}<span>{action.name}</span>
        {action.count!=null && <small>{action.count}</small>}
      </button>)}
  </div>;
}
