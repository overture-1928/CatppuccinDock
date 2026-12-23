import { useState, type CSSProperties } from "react";
import { Globe2 } from "lucide-react";
import { icons } from "../lib/icons.js";
import { appUrl } from "../lib/navigation.js";

export default function BookmarkIcon({ name = "world", className = "", style }: { name?: string; className?: string; style?: CSSProperties }) {
  const [failed, setFailed] = useState("");
  const remote = /^[a-z0-9-]+:[a-z0-9-]+$/.test(name);
  const url = 'url("' + appUrl("api/icons/" + encodeURIComponent(name) + ".svg") + '")';
  return <span className={"dock-bookmark-icon " + className} style={style} aria-hidden>
    {/^upload:[0-9a-f-]{36}$/.test(name) && failed !== name
      ? <img src={appUrl("api/uploaded-icons/" + encodeURIComponent(name.slice(7)) + "/content")} alt="" loading="lazy" decoding="async" onError={() => setFailed(name)}/>
      : remote ? <span className="dock-icon-mask" style={{ maskImage: url, WebkitMaskImage: url }}/>
      : Object.hasOwn(icons, name) ? <span dangerouslySetInnerHTML={{ __html: icons[name as keyof typeof icons] }}/>
      : <Globe2 size={20}/>}
  </span>;
}
