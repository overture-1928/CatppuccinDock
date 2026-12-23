import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pick } from "../../dock/panels/Shared";
import { QR } from "../../dock/tools/Life";
import { useApp, uid } from "../../apps/kit";
import { appUrl } from "../../../shared/lib/navigation";
import { api } from "../../../shared/lib/api";
import { fetchFile } from "../../workspace/transfer/transfer";
import { useHouse } from "../../workspace/usePlan";
import { replacement } from "./house";
import { useDocument } from "../../dock/insights/Personal";
async function scan(file) {
  if (!file || file.size > 10e6) throw Error("10MB 이하의 QR 이미지를 선택하세요.");
  const [{ default: read }, bitmap] = await Promise.all([import("jsqr"), createImageBitmap(file)]);
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const result = read(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  if (!result) throw Error("코드 전체가 보이는 사진을 선택하세요.");
  const location = new URL(result.data),
    self = new URL(appUrl(""));
  if (
    location.origin !== self.origin ||
    location.pathname !== self.pathname ||
    location.searchParams.get("app") !== "assets"
  )
    throw Error("현재 독에서 만든 물품 코드인지 확인하세요.");
  return location.searchParams.get("record");
}
function Picture({ id }) {
  const [src, set] = useState(""),
    [bad, warn] = useState(false);
  useEffect(() => {
    let live = true,
      url;
    fetchFile(id)
      .then((blob) => {
        if (live) {
          url = URL.createObjectURL(blob);
          set(url);
        }
      })
      .catch(() => warn(true));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return bad ? (
    <small>반납 사진을 불러올 수 없습니다.</small>
  ) : (
    src && <img alt={tr("반납 상태")} src={src} style={{ maxWidth: "100%", maxHeight: 220 }} />
  );
}
function Loans({ house, asset }) {
  const { owner, today } = useApp(),
    contacts = useDocument("contacts"),
    cache = useQueryClient();
  const [name, type] = useState(""),
    [contact, select] = useState(""),
    [out, start] = useState(today),
    [due, end] = useState(today),
    [note, explain] = useState(""),
    [photo, attach] = useState(null),
    [busy, lock] = useState(false),
    [issue, say] = useState("");
  const loans = house.data.loans,
    rows = loans.filter((v) => v.asset === asset.id),
    active = rows.filter((v) => !v.returned);
  async function lend() {
    const next = { id: uid(), contact: contact || null, person: name, out, due, asset: asset.id };
    if (await house.save({ loans: [next, ...loans] })) {
      type("");
      select("");
    }
  }
  async function finish(row) {
    if (busy) return;
    lock(true);
    say("");
    let image = null;
    try {
      if (photo) {
        if (!["image/jpeg", "image/webp", "image/png"].includes(photo.type) || photo.size > 8 * 1024 ** 2)
          throw Error("8MB 이하 JPEG, WebP, PNG를 선택하세요.");
        const url =
          "hub/forge/files?" + new URLSearchParams({ name: photo.name.slice(0, 80), album: "반납 사진" });
        image = await api(url, {
          method: "POST",
          body: photo,
          headers: { "Content-Type": "application/octet-stream" },
        });
        cache.invalidateQueries({ queryKey: ["account-files", owner] });
      }
      const ok = await house.save({
        loans: loans.map((v) => (v !== row ? v : { ...v, returned: today, photo: image?.id || null, note })),
      });
      if (ok) {
        attach(null);
        explain("");
      } else if (image) say("사진은 반납 사진 앨범에 저장되었으나 상태를 저장하지 못했습니다.");
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="hz-box">
      <b>
        보유 {asset.quantity} · 대여 중 {active.length}
      </b>
      <Pick
        label="기존 연락처"
        value={contact}
        set={(id) => {
          select(id);
          type(contacts.rows.find((v) => v.id === id)?.title.slice(0, 80) || "");
        }}
        items={contacts.rows}
        empty="직접 입력"
      />
      <input
        placeholder="빌린 사람"
        maxLength={80}
        value={name}
        onChange={(e) => {
          select("");
          type(e.target.value);
        }}
      />
      <div className="hz-line">
        <label>
          대여일
          <DateField type="date" value={out} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          반납 예정일
          <DateField type="date" min={out} value={due} onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      <button
        disabled={
          house.saving || !name.trim() || !out || !due || due < out || active.length >= asset.quantity
        }
        onClick={lend}
      >
        한 개 대여 기록
      </button>
      {!!active.length && (
        <>
          <label>
            {tr("반납 상태")}
            <input maxLength={300} value={note} onChange={(e) => explain(e.target.value)} />
          </label>
          <label>
            반납 사진(선택)
            <input
              key={active.length}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => attach(e.target.files[0])}
            />
          </label>
          <small>반납할 때 선택한 사진은 계정 파일에 보관합니다.</small>
        </>
      )}
      {rows.map((v) => (
        <div className="hz-box" key={v.id}>
          <strong>
            {v.person} · {v.out} → {v.due}
          </strong>
          {v.returned ? (
            <>
              <small>
                {v.returned} 반납 · {v.note}
              </small>
              {v.photo && <Picture id={v.photo} />}
            </>
          ) : (
            <>
              {v.due < today && <small className="warn">반납 기한 지남</small>}
              <button disabled={busy || house.saving || v.out > today} onClick={() => finish(v)}>
                {v.person} 반납 처리
              </button>
            </>
          )}
          <button
            onClick={async () => {
              if (await askUser("이 대여 기록을 삭제할까요? 계정의 사진 파일은 유지됩니다."))
                house.save({ loans: loans.filter((x) => x !== v) });
            }}
          >
            대여 기록 삭제
          </button>
        </div>
      ))}
      <small>{issue}</small>
    </div>
  );
}
function Supplies({ asset, house }) {
  const { today } = useApp(),
    supplies = house.data.supplies,
    ledger = useDocument("ledger");
  const [v, set] = useState(
    supplies[asset.id] || { start: today, days: 90, initial: 0, current: 0, limit: 0, daily: 0, history: [] },
  );
  const patch = (p) => set({ ...v, ...p });
  const save = async (next) => {
    if (await house.save({ supplies: { ...supplies, [asset.id]: next } })) set(next);
  };
  const result = v.start && replacement(v, today);
  const invalid = !v.start || v.current < v.initial || (!v.limit && !v.days);
  return (
    <div className="hz-box">
      <small>날짜와 사용량 중 먼저 도달하는 기준으로 계산합니다. 0인 기준은 제외합니다.</small>
      <label>
        사용 시작일
        <DateField type="date" value={v.start} onChange={(e) => patch({ start: e.target.value })} />
      </label>
      {Object.entries({
        days: "교체 주기(일)",
        initial: "시작 계기값",
        current: "현재 계기값",
        limit: "교체 사용량",
        daily: "하루 평균 사용량",
      }).map(([k, label]) => (
        <label key={k}>
          {label}
          <input
            type="number"
            min={0}
            value={v[k]}
            onChange={(e) =>
              patch({ [k]: Math.max(0, Math.min(k === "days" ? 36500 : 1e9, +e.target.value)) })
            }
          />
        </label>
      ))}
      {!invalid && (
        <>
          <b>
            {result.ready
              ? "교체 시점 도달"
              : result.due
                ? "먼저 도달 · " + result.due
                : "사용량을 기록하세요"}
          </b>
          <small>
            {tr("날짜")} {result.calendar || "—"} · 사용량 도달 {result.estimated || "—"} {tr("· 재고")} {asset.quantity}{tr("개")}
          </small>
        </>
      )}
      <div className="hz-line">
        <button disabled={invalid || house.saving} onClick={() => save(v)}>
          교체 기준 저장
        </button>
        <button
          disabled={invalid || house.saving}
          onClick={() =>
            save({
              ...v,
              start: today,
              initial: v.current,
              history: [today + " 교체 · 누적 " + v.current, ...v.history].slice(0, 100),
            })
          }
        >
          교체 기록
        </button>
      </div>
      <small>물품 카드의 입고·출고로 재고를 갱신하세요.</small>
      {ledger.rows
        .filter((r) => r.kind === "지출" && r.title.includes(asset.title))
        .slice(0, 10)
        .map((r) => (
          <small key={r.id}>
            같은 이름의 구매 후보 · {r.day} {r.title} {r.amount.toLocaleString()}{tr("원")}
          </small>
        ))}
      {[...asset.history, ...v.history]
        .sort()
        .reverse()
        .slice(0, 30)
        .map((v, i) => (
          <small key={i}>{v}</small>
        ))}
    </div>
  );
}
function Tools({ house }) {
  const { rows, today } = useApp();
  const [id, pick] = useState(() => new URLSearchParams(location.search).get("record") || ""),
    [mode, choose] = useState("loan"),
    [error, warn] = useState("");
  const asset = rows.find((v) => v.id === id) || rows[0];
  const notes = rows.map((r) => {
    const due = house.data.loans.filter((v) => v.asset === r.id && !v.returned && v.due < today).length;
    const unit = house.data.supplies[r.id];
    return {
      id: r.id,
      name:
        r.title +
        (due ? " · 연체 " + due + "건" : "") +
        (unit && replacement(unit, today).ready ? " · 교체 필요" : ""),
    };
  });
  if (!asset) return <small>물품을 먼저 등록하세요.</small>;
  return (
    <div className="hz-box">
      <Pick label="관리할 물품" items={notes} value={asset.id} set={pick} />
      <div className="hz-line">
        <button aria-pressed={mode === "loan"} onClick={() => choose("loan")}>
          대여·반납
        </button>
        <button aria-pressed={mode === "supply"} onClick={() => choose("supply")}>
          교체 주기
        </button>
      </div>
      <details>
        <summary>물품 QR 발급·읽기</summary>
        <QR url={appUrl("?app=assets&record=" + encodeURIComponent(asset.id))} />
        <label>
          QR 사진 읽기
          <input
            type="file"
            accept="image/*"
            onChange={async (e) => {
              try {
                const key = await scan(e.target.files[0]);
                if (!rows.some((r) => r.id === key)) throw Error("이 계정에 해당 물품이 없습니다.");
                pick(key);
                warn("");
                choose("loan");
              } catch (e) {
                warn(e.message);
              }
            }}
          />
        </label>
        <small>{error}</small>
      </details>
      {mode === "loan" ? (
        <Loans key={asset.id} asset={asset} house={house} />
      ) : (
        <Supplies key={asset.id} house={house} asset={asset} />
      )}
    </div>
  );
}
export function Possessions() {
  const { owner, today } = useApp(),
    house = useHouse(owner);
  const [show, open] = useState(() => new URLSearchParams(location.search).has("record"));
  const late = house.data?.loans.filter((v) => !v.returned && v.due < today).length;
  const need = Object.values(house.data?.supplies || {}).filter((v) => replacement(v, today).ready).length;
  return (
    <details className="hz-plan" open={show} onToggle={(e) => open(e.currentTarget.open)}>
      <summary>
        대여 기록과 교체 관리 · 연체 {late || 0} · 교체 {need}
      </summary>
      {show && house.data && <Tools house={house} />}
      <small>{house.message}</small>
    </details>
  );
}
