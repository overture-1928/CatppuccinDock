import {ask} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect } from "react";
import { api } from "../../../shared/lib/api";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { MemberPicker, rowTitle } from "../../settings/components/Directory";
const path = "library/collections";
export function Families({ manage, tabs, links, reload }) {
  const [groups, set] = useState([]),
    [id, pick] = useState(""),
    [title, name] = useState(""),
    [included, choose] = useState([]),
    [dest, send] = useState(""),
    [busy, wait] = useState(false),
    [issue, report] = useState(""),
    [keep, preserve] = useState(true);
  const active = groups.find((v) => v.id === id);
  const categories = tabs.flatMap((t) =>
    t.categories.map((c) => ({ id: c.id, name: t.name + " / " + c.name })),
  );
  useEffect(() => {
    let current = true;
    api(path)
      .then((v) => {
        if (current) set(v);
      })
      .catch((e) => {
        if (current) report(e.message);
      });
    return () => {
      current = false;
    };
  }, []);
  function edit(v) {
    pick(v?.id || "");
    name(v?.name || "");
    choose(v?.links || []);
    send(v?.category || "");
    preserve(true);
    report("");
  }
  async function act(remove = false) {
    if (
      remove &&
      !await ask(
        manage
          ? tr("구독한 카드를 회수하고 이 모음 게시를 끝낼까요?")
          : keep
            ? tr("현재 허용된 링크만 개인 사본으로 남기고 구독을 해제할까요?")
            : tr("이 모음으로 추가된 링크를 제거하고 구독을 해제할까요?"),
      )
    )
      return;
    wait(true);
    report("");
    try {
      const data = manage
        ? { id, name: title, links: included, revision: active?.revision, withdraw: remove }
        : { leave: remove, category: dest, keep };
      await api(manage ? "admin/" + path : path + "/" + id, { method: "POST", body: JSON.stringify(data) });
      const list = await api(path);
      set(list);
      edit(list.find((v) => v.id === id));
      await reload();
      report(
        remove
          ? tr("처리했습니다.")
          : manage
            ? tr("모음을 게시했습니다.")
            : tr("구독을 갱신했습니다. 이미 있는 주소는 중복으로 추가하지 않습니다."),
      );
    } catch (e) {
      report(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <details className="settings-card hz-family settings-form">
      <summary>{tr(manage?"가족 공용 북마크 모음 관리":"가족 공용 북마크 모음 구독")}</summary>
      <small>
        {manage
          ? tr("구독자가 볼 수 있는 링크만 전달됩니다. 모음에서 제외하면 이 구독으로 추가된 항목도 회수됩니다.")
          : tr("원본과 따로 이름을 바꿀 수 있습니다. 관리자가 모음에서 뺀 링크는 사라집니다. 해제할 때 허용된 링크의 개인 사본을 남길 수 있습니다.")}
      </small>
      <label>
        {tr("공용 모음")}
        <ThemeSelect label={tr("공용 모음")} value={id} disabled={busy || (!manage && !groups.length)}
          onValueChange={key=>edit(groups.find(v=>v.id===key))}
          options={[
            {value:"",label:tr(manage?"새 모음":groups.length?"구독할 모음 선택":"공개된 모음 없음")},
            ...groups.filter(v=>!manage || v.mine).map(v=>({value:v.id,
              label:v.name+" · "+v.links.length+tr("개")+(v.category?" · "+tr("구독 중"):"")})),
          ]}/>
      </label>
      {manage ? (
        <>
          <label>
            {tr("모음 이름")}
            <input value={title} maxLength={60} onChange={(e) => name(e.target.value)} />
          </label>
          <MemberPicker key={id} rows={links.filter(v=>v.published||included.includes(v.id))}
            name={rowTitle} hint={link=>link.published?link.source_name:tr("공개 해제됨")}
            value={included} change={choose} limit={80} label="모음에 넣을 링크 검색" disabled={busy}
            empty={tr("공개 링크 관리에서 먼저 링크를 공개하세요.")}/>
          <button
            type="button"
            className="primary-button"
            disabled={busy || !included.length || !title.trim()}
            onClick={() => act()}
          >
            {tr("모음 게시")}
          </button>
          {active && (
            <button type="button" className="secondary-button" disabled={busy} onClick={() => act(true)}>
              {tr("모음 회수")}
            </button>
          )}
        </>
      ) : (
        active && (
          <>
            <small>
              {links
                .filter((v) => included.includes(v.id))
                .map((v) => v.name)
                .join(" · ")}
            </small>
            <label>
              {tr("새 링크를 받을 위치")}
              <ThemeSelect label={tr("새 링크를 받을 위치")} value={dest} onValueChange={send} disabled={busy}
                placeholder={tr("탭과 카테고리 선택")}
                options={categories.map(v=>({value:v.id,label:v.name}))}/>
            </label>
            <button
              className="primary-button"
              type="button"
              disabled={!categories.some((v) => v.id === dest) || !included.length || busy}
              onClick={() => act()}
            >
              {tr(active.category ? "구독 갱신" : "모음 구독")}
            </button>
            {!!active.category && (
              <>
                <label className="checkbox-label">
                  <input type="checkbox" checked={keep} onChange={(e) => preserve(e.target.checked)} />
                  {tr("해제 시 개인 사본 남기기")}
                </label>
                <button type="button" className="secondary-button" disabled={busy} onClick={() => act(true)}>
                  {tr("모음 구독 해제")}
                </button>
              </>
            )}
          </>
        )
      )}
      {issue && <p role="status">{issue}</p>}
    </details>
  );
}
