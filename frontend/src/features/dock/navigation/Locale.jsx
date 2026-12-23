import { useState, useLayoutEffect } from "react";
import { Undo2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { tr, language } from "../../../shared/lib/locale";
const labels = {
  language: "Language · 언어",
  search_engine: "내 검색 엔진",
  clock_format: "내 시간 표시 형식",
  timezone: "내 시간대",
  weather_location: "내 날씨 위치",
  temperature_scale: "내 온도 단위",
  animation_mode: "내 슬라이드 효과",
};
export function SessionLocale({ account, children }) {
  const q = useQuery({
    queryKey: ["user-language", account],
    queryFn: () => api("account/preferences"),
    gcTime: 0,
    staleTime: Infinity,
  });
  const lang = q.data?.effective?.language === "en" ? "en" : "ko";
  const [ready, set] = useState("");
  useLayoutEffect(() => {
    if (q.isPending) return;
    document.documentElement.lang = lang;
    set(lang);
    return () => {
      document.documentElement.lang = "ko";
    };
  }, [lang, q.isPending]);
  return ready === lang ? children : null;
}
const display = (v) =>
  tr(
    {
      ko: "한국어",
      en: "English",
      C: "섭씨 °C",
      F: "화씨 °F",
      system: "기기 설정 따르기",
      off: "끄기",
      on: "항상 켜기",
      "12h": "12시간 · AM/PM",
      "24h": "24시간",
      d: "DuckDuckGo",
      g: "Google",
      p: "Perplexity",
      y: "Yandex",
    }[v] || String(v),
  );
export function preferenceDraft(draft) {
  return {
    ...draft,
    timezone: draft.timezone?.trim() || null,
    weather_location: draft.weather_location?.trim() || null,
  };
}

export function pendingPreferences(data, draft) {
  return Object.keys(labels).filter(key => (draft[key] ?? null) !== (data.overrides[key] ?? null));
}

export function DraftChanges({data, draft, fields, undo, busy}) {
  if (!fields.length) return null;
  function describe(key, value) {
    if (value == null) return tr("관리자 기본값") + " · " + describe(key, data.defaults[key] ?? "");
    return key === "timezone" || key === "weather_location" ? value : display(value);
  }
  return (
    <details className="preference-changes">
      <summary>{tr("저장 전 변경 사항")} · {fields.length}</summary>
      <ul>
        {fields.map(key => (
          <li key={key}>
            <div>
              <strong>{tr(labels[key])}</strong>
              <span>{describe(key, data.overrides[key])} → <b>{describe(key, draft[key])}</b></span>
            </div>
            <button type="button" className="icon-button" disabled={busy} title={tr("되돌리기")}
              aria-label={tr(labels[key]) + " " + tr("되돌리기")} onClick={() => undo(key)}>
              <Undo2 size={16} />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Differences({ data, apply, busy }) {
  const [ids, toggle] = useState([]);
  const keys = Object.keys(data.overrides).filter((k) => Object.hasOwn(labels, k));
  const selected = keys.filter((k) => ids.includes(k));
  if (!keys.length) return null;
  const next = { ...data.overrides };
  for (const k of selected) delete next[k];
  const sample = { ...data.defaults, ...next };
  const locale = sample.language === "en" ? "en-US" : "ko-KR";
  const clock = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hour12: sample.clock_format === "12h",
    timeZone: sample.timezone,
  }).format(new Date());
  return (
    <details style={{ marginBlock: 15 }}>
      <summary>
        {tr("변경한 항목만 비교")} · {keys.length}
      </summary>
      <div className="settings-form">
        {keys.map((k) => (
          <label key={k} className="checkbox-label">
            <input
              type="checkbox"
              checked={ids.includes(k)}
              onChange={(e) => toggle(e.target.checked ? [...ids, k] : ids.filter((v) => v !== k))}
            />
            {tr(labels[k])} · {display(data.overrides[k])} → {display(data.defaults[k])}
          </label>
        ))}
        {!!selected.length && (
          <>
            <b>{tr("선택 초기화 미리보기")}</b>
            <div className="settings-card">
              <strong>
                {clock} · {sample.weather_location} · °{sample.temperature_scale}
              </strong>
              <p>
                {display(sample.search_engine)} · {display(sample.animation_mode)} ·{" "}
                {display(sample.language)}
              </p>
            </div>
            <small>
              {language() === "en"
                ? "Other saved settings are retained. Unsaved edits will be discarded."
                : "나머지 저장값은 유지되며 아직 저장하지 않은 입력은 사라집니다."}
            </small>
            <button type="button" disabled={busy} className="secondary-button" onClick={() => apply(next)}>
              {tr("선택한 항목만 초기화")}
            </button>
          </>
        )}
      </div>
    </details>
  );
}
