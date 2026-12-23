import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, GripVertical, Plus, Search, X } from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { widgetGroups } from "../../widgets/Editor";
import { resolve, widgetIcon } from "../../widgets/registry";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { groups } from "../../apps/catalog";

export function serviceChoices(catalog) {
  return widgetGroups(catalog || {})
    .filter(([[, spec]]) => spec.module !== "personal")
    .map((group) => {
      const [key, spec] = group[0];
      const designer = resolve(key, spec)?.designer;
      if (designer)
        return {
          id: "design-" + key,
          picker: { type: key },
          create: true,
          name: spec.name,
        };
      const count = Object.keys(spec.connections || spec.sources || {}).length;
      const description = group.length > 1 ? "위젯 " + group.length + "개" : spec.name;
      return {
        id: "service-" + key,
        provider: spec.module,
        picker: group.length > 1 ? { module: spec.module } : { type: key },
        name: spec.connections ? spec.module_name : spec.name,
        description:
          (spec.connections ? (count ? "서버 " + count + "개" : "연결 추가") : spec.module_name) +
          (spec.connections ? " · " + description : " · 위젯 설정"),
        summary: [
          spec.module_name,
          ...group.flatMap(([type, def]) => [def.name, resolve(type, def)?.description]),
          spec.module === "proxmox"
            ? "프록스목스"
            : spec.module === "prometheus"
              ? "프로메테우스 PromQL"
              : "",
        ].join(" "),
        icon: widgetIcon(key, spec, group.length > 1),
        color: "var(--mauve)",
      };
    });
}

const serviceSections = {
  "서버와 가상화": ["proxmox", "pbs", "truenas", "docker", "portainer","lxd","pdm","garage","gluster","seaweed","scrutiny","omv","synology","qnap","ceph","incus","unraid","vcenter","xcp","longhorn","minio","restic","kopia","borg"],
  모니터링: ["prometheus", "kuma", "monitoring", "proxy","glances","netdata","loki","grafana","openobserve","tempo","gatus","zabbix","alertmanager","victoria","jaeger","ntfy","gotify","apprise","sentry","checkmk","beszel","signoz"],
  "네트워크와 보안": ["adguard", "cloudflare", "vaultwarden","nginxpm","caddy","haproxy","librenms","observium","fortigate","protect","adguarddns","zerotier","mikrotik","unifi","traefik","opnsense","pihole","openwrt","wireguard","tailscale","headscale","technitium","pfsense","certificate"],
  "개발과 배포": ["kubernetes", "argocd", "github", "gitlab", "jsonapi","ghactions","teamcity","buildkite","nexus","mapped","dependencytrack","jenkins","gitea","forgeactions","harbor","renovate","woodpecker","drone","runners","sonar","redis","postgresql"],
  "미디어와 생활": ["jellyfin", "immich", "qbittorrent", "weather", "homeassistant","bazarr","overseerr","tunarr","homey","domoticz","scrypted","musicassistant","lidarr","readarr","karakeep","immichkiosk","plex","navidrome","radarr","sonarr","deconz","smartthings","iobroker","tuya","frigate"],
};
function category(t) {
  return t.item ? "내 위젯" : t.picker ? "서비스 연동" : "앱 위젯";
}
function section(t) {
  if (t.item) {
    if (resolve(t.item.widget_type, t.spec)?.designer) return "내 커스텀 위젯";
    if (t.spec.module === "personal") return "저장한 앱과 메모";
    return "저장한 서비스";
  }
  if (!t.picker) return groups[t.group];
  return (
    Object.keys(serviceSections).find((name) => serviceSections[name].includes(t.provider)) ?? "기타 서비스"
  );
}

export function PlacementPicker({ options, layout, add, close, panel, initial }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const [preview, show] = useState(null);
  const [search, filter] = useState(initial.search ?? "");
  const [source, select] = useState(initial.source ?? "전체");
  const [sub, setSub] = useState(initial.sub ?? "");
  const [footer, setFooter] = useState(initial.footer ?? false);
  const designers = options.filter((t) => t.create);
  const catalog = options.filter((t) => !t.create);
  const filters = ["전체", "내 위젯", "앱 위젯", "서비스 연동"].filter(
    (label) => label === "전체" || catalog.some((t) => category(t) === label),
  );
  const choose = (t, point) => add(t, point, { source, sub, search, footer });
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  const match = textMatcher(search);
  const sections = new Map();
  for (const t of catalog) {
    if (source !== "전체" && category(t) !== source) continue;
    const name = section(t);
    if (!match([name, category(t), t.name, t.description, t.summary, t.id].join(" "))) continue;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name).push(t);
  }
  const names = [
    "내 커스텀 위젯",
    "저장한 앱과 메모",
    "저장한 서비스",
    ...groups,
    ...Object.keys(serviceSections),
    "기타 서비스",
  ].filter((key) => sections.has(key));
  const active = sections.has(sub) ? sub : "";
  const visible = active ? [active] : names;
  const total = names.reduce((n, k) => n + sections.get(k).length, 0);
  function move(e) {
    if (drag.current !== e.pointerId) return;
    const r = panel.current.getBoundingClientRect();
    const parent = panel.current.closest(".startpage-main").getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const inside =
      e.clientX >= parent.left &&
      e.clientX <= parent.right &&
      e.clientY >= parent.top &&
      e.clientY <= parent.bottom;
    const w = r.width < 560 ? 12 : 6;
    const left = w === 12 || x < r.width / 2 ? 0 : 6;
    const top = layout.length ? Math.max(0, Math.min(Math.ceil(r.height / 48), Math.floor(y / 144) * 3)) : 0;
    show({
      inside,
      left,
      top,
      style: {
        left: r.x + (left ? r.width / 2 + 4 : 0),
        top: r.y + top * 48,
        width: w === 12 ? r.width : r.width / 2 - 4,
        height: 136,
      },
    });
  }
  function handle(t, placed = false) {
    return (
      <span
        className={t.create ? "design-handle" : "place-handle"}
        onPointerDown={(e) => {
          if (placed || e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = e.pointerId;
        }}
        onPointerMove={move}
        onPointerCancel={() => {
          drag.current = null;
          show(null);
        }}
        onPointerUp={(e) => {
          if (drag.current !== e.pointerId) return;
          drag.current = null;
          if (preview?.inside) choose(t, preview);
          show(null);
        }}
        onClick={(e) => e.stopPropagation()}
        title="독으로 끌어 배치"
      >
        <GripVertical size={16} />
      </span>
    );
  }
  return (
    <Dialog
      blocked={false}
      ref={ref}
      className="editor-dialog widget-editor catalog-dialog app-picker"
      aria-label={tr("북마크에 배치")}
      data-placing={!!preview}
      onCancel={close}
    >
      <div className="card-heading">
        <div>
          <h2>{tr("북마크에 배치")}</h2>
          <small>항목을 누르거나 손잡이를 독 오른쪽으로 끌어 놓으세요.</small>
        </div>
        <button className="icon-button" aria-label={tr("닫기")} onClick={close}>
          <X size={17} />
        </button>
      </div>
      <div className="placement-search">
        <label className="catalog-search">
          <Search size={16} />
          <input
            autoFocus
            type="search"
            aria-label="배치할 앱과 위젯 찾기"
            placeholder="앱, 서비스 또는 위젯 검색"
            value={search}
            onChange={(e) => {
              filter(e.target.value);
              setSub("");
            }}
          />
        </label>
        {designers.map(designer => (
          <button key={designer.id} className="create-widget" onClick={() => choose(designer)}>
            {handle(designer)}
            {designer.name}
          </button>
        ))}
      </div>
      <div className="picker-options">
        <div role="group" aria-label="위젯 종류">
          {filters.map((label) => (
            <button
              key={label}
              aria-pressed={source === label}
              onClick={() => {
                select(label);
                setSub("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="pin-option">
          <input type="checkbox" checked={footer} onChange={(e) => setFooter(e.target.checked)} />
          {tr("하단바에도 표시")}
        </label>
      </div>
      <div className="placement-browser">
        <nav aria-label="세부 분류">
          {["", ...names].map((name) => (
            <button key={name} aria-pressed={active === name} onClick={() => setSub(name)}>
              {name || "모든 분류"}
              <span aria-hidden="true">{name ? sections.get(name).length : total}</span>
            </button>
          ))}
        </nav>
        <select aria-label="세부 분류" value={active} onChange={(e) => setSub(e.target.value)}>
          <option value="">모든 분류 ({total})</option>
          {names.map((name) => (
            <option key={name} value={name}>
              {name} ({sections.get(name).length})
            </option>
          ))}
        </select>
        <div className="placement-sections" key={JSON.stringify([source, active, search])}>
          {!total && <p role="status">일치하는 항목이 없어요.</p>}
          {visible.map((name) => {
            const items = sections.get(name);
            return (
              <section key={name}>
                <h3>
                  {name}
                  <small>
                    {category(items[0])} · {items.length}{tr("개")}
                  </small>
                </h3>
                <div className="widget-catalog">
                  {items.map((t) => {
                    const placed = layout.some((tile) => tile.i === t.id);
                    return (
                      <button
                        key={t.id}
                        data-source={t.picker ? "service" : t.item ? "widget" : "app"}
                        disabled={placed}
                        aria-label={t.name + (placed ? " 배치됨" : " 배치")}
                        onClick={() => choose(t)}
                      >
                        {handle(t, placed)}
                        <t.icon size={18} style={{ color: t.color }} />
                        <span>
                          {t.name}
                          <small>{t.description}</small>
                        </span>
                        {placed ? (
                          <Check size={15} />
                        ) : t.picker ? (
                          <ChevronRight size={15} />
                        ) : (
                          <Plus size={15} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      {preview?.inside &&
        createPortal(<div className="placement-preview" style={preview.style} />, document.body)}
    </Dialog>
  );
}
