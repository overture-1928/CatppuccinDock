import { textMatcher } from "../../shared/lib/textMatcher.js";

// The settings directory and the widget picker share provider IDs and search terms.
export const serviceGroups = [
  ["서버 · 가상화", "blue", "proxmox pdm vcenter xcp lxd incus harvester cockpit webmin casaos cosmos guacamole nut"],
  ["모니터링 · 로그", "green", "prometheus kuma grafana healthchecks librenms observium checkmk zabbix glances netdata gatus beszel opencost alertmanager loki victoria victorialogs tempo alloy otelcollector signoz jaeger openobserve changedetection"],
  ["컨테이너 · 배포", "sapphire", "docker portainer kubernetes argocd rollouts argoworkflows flux coolify dokploy komodo harbor"],
  ["네트워크 · DNS", "teal", "adguard adguarddns tailscale headscale wireguard cloudflare cloudtunnel nginxpm caddy haproxy traefik pihole technitium unifi phpipam netbox netbird zerotier speedtest omada openwrt mikrotik opnsense pfsense fortigate"],
  ["보안 · 인증", "red", "certificate openbao keycloak authentik vaultwarden wazuh crowdsec dependencytrack"],
  ["저장소 · 백업", "peach", "truenas omv unraid synology qnap minio webdav seafile syncthing nextcloud scrutiny longhorn ceph seaweed garage gluster velero pbs restic kopia borg backrest duplicati"],
  ["개발 · 자동화", "mauve", "github gitlab gitea jenkins ghactions teamcity buildkite woodpecker drone runners sonar sentry forgeactions renovate nexus n8n airflow wakapi"],
  ["데이터 · API", "blue", "jsonapi mapped redis postgresql cnpg rabbitmq kafka clickhouse meilisearch nocodb opensearch influxdb"],
  ["AI · 검색", "pink", "openai gemini claude ollama openwebui mcp searxng"],
  ["미디어 · 다운로드", "flamingo", "jellyfin plex navidrome musicassistant koel tubearchivist bazarr overseerr tunarr tautulli ersatztv lidarr readarr immichkiosk photoprism jdownloader transmission prowlarr jellyseerr radarr sonarr immich qbittorrent audiobookshelf"],
  ["스마트 홈 · 기기", "green", "homeassistant octoprint homey domoticz scrypted protect homebridge openhab shelly tuya smartthings iobroker deconz esphome nodered mosquitto zigbee frigate station"],
  ["문서 · 독서", "yellow", "kiwix joplin booklore hedgedoc grist documenso readeck zotero miniflux stirlingpdf paperless freshrss linkwarden kavita komga calibre karakeep bookstack outline"],
  ["생활 · 일정", "peach", "lubelogger wger tandoor transit homebox grocy mealie caldav vikunja actual firefly kanboard plane"],
  ["메일 · 알림", "lavender", "imap matrix talk ntfy gotify apprise"],
  ["링크 가져오기", "mauve", "sync import"],
].map(([name, tone, keys])=>({name, tone, keys:keys.split(" ")}));

const category = new Map(serviceGroups.flatMap(group=>group.keys.map(key=>[key,group])));
const other = {name:"기타", tone:"lavender"};
export const serviceGroup = id => category.get(id) || other;
const aliases = {
  proxmox:"pve 프록스목스 프록스막스 가상 머신 vm lxc", prometheus:"프로메테우스 promql 시계열",
  grafana:"그라파나", docker:"도커", jellyfin:"젤리핀", kuma:"업타임 쿠마", kubernetes:"쿠버네티스 k8s",
  adguard:"애드가드", homeassistant:"홈어시스턴트", github:"깃허브", cloudflare:"클라우드플레어",
  synology:"시놀로지 nas", truenas:"트루나스 nas", qnap:"nas", openai:"chatgpt 챗지피티",
  immich:"이미치 사진", gitlab:"깃랩", pbs:"프록스목스 백업", pdm:"프록스목스 데이터센터",
};
export function serviceKeywords(id) {
  return [id,serviceGroup(id).name,aliases[id]].join(" ");
}
export const featured = ["proxmox","prometheus","grafana","docker","kuma","kubernetes","jellyfin","adguard","homeassistant","truenas","github","cloudflare"];
export const serviceRank = id => featured.includes(id) ? featured.indexOf(id) : featured.length;
export function directoryRows(sections, servers, pins) {
  const byProvider = new Map();
  for (const row of servers) {
    if (!byProvider.has(row.provider)) byProvider.set(row.provider,[]);
    byProvider.get(row.provider).push(row);
  }
  return sections.map(section=>{
    const rows=byProvider.get(section.id)||[];
    const issues=rows.filter(row=>row.state==="error").length;
    return {section, rows, issues, pinned:pins.includes(section.id), group:serviceGroup(section.id)};
  }).sort((a,b)=> Number(!!b.issues)-Number(!!a.issues) || Number(!!b.rows.length)-Number(!!a.rows.length)
    || Number(b.pinned)-Number(a.pinned) || serviceRank(a.section.id)-serviceRank(b.section.id)
    || a.section.name.localeCompare(b.section.name,"ko"));
}

const priority={error:0,pending:1,ok:2,disabled:3};
export function findServices(groups, query, scope, group, state="") {
  const match=textMatcher(query);
  const byServer=scope==="saved" || scope==="issues";
  const required=scope==="issues" ? "error" : scope==="saved" ? state : "";
  return groups.flatMap(item=>{
    const {section,pinned}=item;
    if (group && serviceGroup(section.id).name!==group || scope==="pins" && !pinned) return [];
    const terms=section.name+" "+serviceKeywords(section.id);
    // All query words must match the same server, including a mixed provider + name query.
    const rows=item.rows.filter(row=>(!required||row.state===required) && match(terms+" "+row.name))
      .sort((a,b)=>priority[a.state]-priority[b.state] || a.name.localeCompare(b.name,"ko"));
    if (!rows.length && (byServer||!match(terms))) return [];
    return [{...item,rows}];
  });
}
