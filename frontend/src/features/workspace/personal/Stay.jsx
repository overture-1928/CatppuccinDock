import { House } from "lucide-react";
import { FailureScreen, Loading } from "../../../app/Status";
import {DateField} from "../../../shared/ui/DateField";
import {language,tr} from "../../../shared/lib/locale.js";
import { useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { useCenter, write } from "../../dock/center/useHub";
import { Multi } from "../../dock/appearance/Customize";
import { Pick } from "../../dock/panels/Shared";
import { stamp, localStamp } from "../../dock/panels/logic";
import { useHabitat, unix } from "../../operations/inventory/Habitat";
export function Stays() {
  const h = useCenter(),
    { home, loading } = useHabitat(),
    [id, set] = useState(""),
    [sensors, choose] = useState([]),
    [end, until] = useState(localStamp(Date.now() + 86400000)),
    [link, url] = useState(null);
  const q = useQuery({ queryKey: ["stays", h.owner], queryFn: () => api("hub/stay"), gcTime: 0 });
  if (!home || !q.data) return q.error?.message || loading;
  const room = home.rooms.find((r) => r.id === id) || home.rooms[0];
  const options = Object.entries(q.data.options)
    .filter(([, v]) => v.zone === room?.id)
    .map(([id, v]) => ({ id, name: v.name + " · " + v.entity }));
  return (
    <div className="fg">
      <small>
        링크를 가진 사람에게 선택한 방의 이름과 현재 안내문을 공개합니다. 링크는 발급 직후에만 복사할 수
        있습니다. 조작을 허용하면 실제 기기에 명령이 전달됩니다.
      </small>
      <Pick
        label="안내할 방"
        items={home.rooms}
        value={room?.id || ""}
        set={(v) => {
          set(v);
          choose([]);
        }}
      />
      <p style={{ whiteSpace: "pre-wrap" }}>{room?.guide || "집 평면도에서 방과 사용 설명을 등록하세요."}</p>
      <small>
        조명 켜기·끄기, 음악 재생·일시정지 허용 · 처음에는 모두 꺼져 있습니다. 해당 방에서 Home Assistant의
        개별 light 또는 media_player 엔티티를 연결한 센서만 선택할 수 있습니다.
      </small>
      <Multi items={options} value={sensors} set={choose} limit={12} />
      <label>
        퇴실 시각 · 최대 31일
        <DateField type="datetime-local" value={end} onChange={(e) => until(e.target.value)} />
      </label>
      <button
        disabled={!room || !end || unix(end) <= Date.now() / 1000}
        onClick={() =>
          h.perform(async () => {
            const result = await write("stay", {
              revision: home.revision,
              room: room.id,
              sensors,
              expires: unix(end),
            });
            url({ id: result.id, value: appUrl() + "#guest=" + result.token });
            await q.refetch();
          })
        }
      >
        손님용 안내 링크 발급
      </button>
      {link && (
        <label>
          손님용 주소
          <input readOnly value={link.value} onFocus={(e) => e.target.select()} />
          <button
            onClick={() => h.perform(() => navigator.clipboard.writeText(link.value), "주소를 복사했습니다.")}
          >
            주소 복사
          </button>
        </label>
      )}
      {q.data.active.map((v) => (
        <div className="hz-line" key={v.id}>
          <span>
            {v.room} · 기기 {v.count}{tr("개 ·")} {stamp(v.expires)}
          </span>
          <button
            onClick={() =>
              h.perform(async () => {
                await write("stay/" + v.id, undefined, "DELETE");
                if (link?.id === v.id) url(null);
                await q.refetch();
              })
            }
          >
            지금 만료
          </button>
        </div>
      ))}
    </div>
  );
}
const labels = {
  turn_on: "조명 켜기",
  turn_off: "조명 끄기",
  media_play: "음악 재생",
  media_pause: "음악 일시정지",
};
export function Guest({ token }) {
  const headers = { "X-Dock-Guest": token },
    path = "hub/stay/guest";
  const q = useQuery({
    queryKey: ["stay-view", token],
    queryFn: () => api(path, { headers }),
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
  });
  const [at, tick] = useState(Date.now()),
    [busy, lock] = useState(false),
    [info, say] = useState("");
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const expired=q.data && at>=q.data.expires*1000;
  if(q.isError || expired || (!q.data && q.isPaused))return <FailureScreen title="공간 안내를 불러오지 못했습니다."
    expired="종료된 안내입니다." error={expired ? {status:410} : q.error} paused={q.isPaused} retry={q.refetch}/>;
  if(!q.data)return <Loading/>;
  async function act(id, command) {
    lock(true);
    try {
      await api(path, { headers, method: "POST", body: JSON.stringify({ id, command }) });
      say(labels[command] + " 요청을 보냈습니다.");
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <main className="public-page">
      <div className="public-panel">
      <div className="public-heading">
        <span className="public-symbol"><House size={22}/></span><h1>{q.data.room}</h1>
      </div>
      <small>{tr("공간 안내 ·")} {stamp(q.data.expires)}{language()==="ko"?"까지":""}</small>
      <p className="public-guide">{q.data.guide}</p>
      {q.data.devices.map((d) => (
        <section key={d.id}>
          <h3>{d.name}</h3>
          {d.actions.filter(k=>Object.hasOwn(labels,k)).map((k) => (
            <button
              disabled={busy}
              className="guest-action"
              key={k}
              onClick={() => act(d.id, k)}
            >
              {tr(labels[k])}
            </button>
          ))}
        </section>
      ))}
      <small role="status">{info}</small>
      </div>
    </main>
  );
}
