import { LayoutGrid } from "lucide-react";
import { appUrl } from "../../shared/lib/navigation.js";
import { tr } from "../../shared/lib/locale.js";

export function WidgetLink({provider, id, name}: {provider:string; id:string; name?:string}) {
  const title=name ? name+" "+tr("위젯 추가") : tr("홈에 위젯 추가");
  return <a className={name?"directory-add-widget":"secondary-button"} title={title} aria-label={title}
    href={appUrl("?"+new URLSearchParams({widgets:provider,connection:id}))}>
    <LayoutGrid size={15} aria-hidden/>
    <span>{tr(name?"위젯 추가":"홈에 위젯 추가")}</span>
  </a>;
}
