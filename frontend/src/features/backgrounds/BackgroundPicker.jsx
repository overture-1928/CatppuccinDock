import {ask as askUser} from "../../shared/core/confirm";
import { useEffect, useRef, Fragment } from "react";
import { useFormState, useChange } from "../../shared/core/forms";
import { proxySet } from "valtio/utils";
import { Check, ImageOff, Trash2, Upload, Search } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import { backgroundUrl } from "../../shared/lib/backgrounds.js";
import GifSearch from "./GifSearch";
export default function BackgroundPicker(props) {
  const input = useRef(null);
  const ui = useFormState(() => ({
    items: [],
    loading: true,
    busy: false,
    error: "",
    notice: "",
    usage: null,
    previewError: false,
    failedPreviews: proxySet(),
    searchOpen: false,
    limits: {
      max_bytes: 10 * 1024 * 1024,
      max_input_bytes: 100 * 1024 * 1024,
      max_files: 20,
    },
  }));
  const runtime = useRef({
    controller: undefined,
  }).current;
  const derived = {
    get dailyLimit() {
      return ui.usage?.daily_count_limit != null && ui.usage.today_count >= ui.usage.daily_count_limit;
    },
    get canImport() {
      return ui.usage?.allow_import !== false && !derived.dailyLimit && ui.items.length < ui.limits.max_files;
    },
    get canUpload() {
      return ui.usage?.allow_upload !== false && !derived.dailyLimit && ui.items.length < ui.limits.max_files;
    },
    get selected() {
      return ui.items.find((item) => item.id === props.value);
    },
    get preview() {
      return backgroundUrl({
        banner: props.banner,
        background_id: props.value,
      });
    },
  };
  function size(bytes) {
    return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)}KB` : `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  }
  function selectSaved(id) {
    if (ui.busy || ui.loading) return;
    props.onValueChange(id);
    props.onBannerChange("none");
    ui.notice = "";
  }
  async function refreshUsage() {
    try {
      ui.usage = (await api("backgrounds")).usage;
    } catch {
      /* The next open refreshes usage again. */
    }
  }
  function choose(image) {
    ui.items = [image, ...ui.items.filter((item) => item.id !== image.id)];
    props.onValueChange(image.id);
    props.onBannerChange("none");
    ui.notice = "GIF를 서버에 저장했어요. 아래 저장 버튼을 누르면 탭에 적용됩니다.";
  }
  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || ui.busy || !derived.canUpload) return;
    ui.error = "";
    ui.notice = "";
    if (file.size > ui.limits.max_input_bytes) {
      ui.error = "원본 GIF는 최대 100MB까지 업로드할 수 있어요.";
      return;
    }
    if (!file.size || (!/\.gif$/i.test(file.name) && file.type !== "image/gif")) {
      ui.error = "GIF 파일을 선택해 주세요.";
      return;
    }
    ui.busy = true;
    runtime.controller = new AbortController();
    try {
      const result = await api("backgrounds", {
        method: "POST",
        body: file,
        headers: {
          "Content-Type": "image/gif",
          "X-File-Name": encodeURIComponent(Array.from(file.name).slice(0, 120).join("")),
        },
        signal: runtime.controller.signal,
      });
      choose(result);
      ui.notice = "GIF를 선택했어요. 아래 저장 버튼을 누르면 메인에 적용됩니다.";
    } catch (cause) {
      if (cause.name !== "AbortError") ui.error = cause.message;
    } finally {
      ui.busy = false;
      refreshUsage();
    }
  }
  async function remove() {
    const image = derived.selected;
    if (!image || image.used_by || ui.busy || !await askUser(`‘${image.name}’ GIF를 삭제할까요?`)) return;
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    try {
      await api(`backgrounds/${image.id}`, {
        method: "DELETE",
      });
      ui.items = ui.items.filter((item) => item.id !== image.id);
      props.onValueChange(null);
      ui.notice = "사용하지 않는 GIF를 삭제했어요.";
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  useChange([derived.preview], () => (ui.previewError = false));
  useChange([ui.busy], (value) => props.onBusy?.(value));
  useEffect(() => {
    void (async () => {
      try {
        const result = await api("backgrounds");
        ui.items = result.items;
        ui.limits = {
          ...ui.limits,
          ...result.limits,
        };
        ui.usage = result.usage;
      } catch (cause) {
        ui.error = cause.message;
      } finally {
        ui.loading = false;
      }
    })();
    return () => {
      runtime.controller?.abort();
      props.onBusy?.(false);
    };
  }, []);
  return (
    <div className="background-picker">
      <fieldset disabled={ui.busy || ui.loading} className="background-field">
        <legend>메뉴 제목 배경</legend>
        {ui.loading ? (
          <p role="status" className="settings-description">
            저장된 GIF를 불러오는 중이에요…
          </p>
        ) : null}
        <div className="background-library">
          <button
            type="button"
            aria-pressed={!props.value}
            className="background-choice"
            onClick={() => {
              selectSaved(null);
            }}
          >
            <span className="background-thumbnail background-thumbnail-empty">
              <ImageOff size={24} aria-hidden="true" />
            </span>
            <span className="background-choice-name">배경 없음</span>
            {!props.value ? <Check size={16} aria-hidden="true" className="background-choice-check" /> : null}
          </button>
          {ui.items.map((image) => (
            <button
              key={image.id}
              type="button"
              aria-pressed={props.value === image.id}
              aria-label={`${image.name} 배경 선택`}
              title={image.name}
              className="background-choice"
              onClick={() => {
                selectSaved(image.id);
              }}
            >
              {ui.failedPreviews.has(image.id) ? (
                <span className="background-thumbnail background-thumbnail-empty">
                  <ImageOff size={20} aria-hidden="true" />
                  <span>미리보기 없음</span>
                </span>
              ) : (
                <img
                  src={backgroundUrl({
                    background_id: image.id,
                  })}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="background-thumbnail"
                  onError={() => {
                    ui.failedPreviews.add(image.id);
                  }}
                />
              )}
              <span className="background-choice-name">{image.name}</span>
              {props.value === image.id ? (
                <Check size={16} aria-hidden="true" className="background-choice-check" />
              ) : null}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="background-preview">
        {!derived.preview ? (
          <span>배경 없음</span>
        ) : !ui.previewError ? (
          <img
            src={derived.preview}
            alt="선택한 메뉴 배경 미리보기"
            onError={() => {
              ui.previewError = true;
            }}
          />
        ) : (
          <span>배경을 불러오지 못했어요.</span>
        )}
      </div>
      <div className="background-actions">
        <button
          type="button"
          disabled={ui.busy || ui.loading || ui.usage?.allow_import === false}
          aria-expanded={ui.searchOpen}
          className="secondary-button"
          onClick={() => {
            ui.searchOpen = !ui.searchOpen;
          }}
        >
          <Search size={15} />
          GIF 검색·선택
        </button>
        <button
          type="button"
          disabled={ui.busy || ui.loading || !derived.canUpload}
          className="secondary-button"
          onClick={() => {
            input.current.click();
          }}
        >
          <Upload size={15} />
          {ui.busy ? "처리 중…" : "GIF 업로드"}
        </button>
        <span>
          {ui.items.length}
          {" / "}
          {ui.limits.max_files}개 · 원본 최대 100MB
        </span>
        <input
          ref={input}
          type="file"
          name="gif_background"
          accept="image/gif,.gif"
          aria-label="GIF 파일 선택"
          hidden
          onChange={upload}
        />
      </div>
      {ui.usage?.daily_count_limit != null ? (
        <p className="settings-description">
          {"오늘 GIF 추가 "}
          {ui.usage.today_count}
          {" / "}
          {ui.usage.daily_count_limit}
          {"회 · 원본 "}
          {size(ui.usage.today_bytes)}
          {" / "}
          {size(ui.usage.daily_bytes_limit)}
          {" · "}
          {ui.usage.timezone}
          {" 기준"}
        </p>
      ) : null}
      {derived.dailyLimit ? (
        <p className="settings-description">
          오늘의 GIF 추가 횟수를 모두 사용했어요. 저장된 GIF는 계속 선택할 수 있습니다.
        </p>
      ) : null}
      {ui.usage && !ui.usage.allow_import && !ui.usage.allow_upload ? (
        <p className="settings-description">관리자가 새 GIF 추가를 비활성화했어요. 저장된 GIF를 선택해 주세요.</p>
      ) : null}
      {ui.searchOpen ? (
        <GifSearch
          disabled={ui.busy || ui.loading}
          allowImport={derived.canImport}
          onSelect={choose}
          onSettled={refreshUsage}
          onBusy={(event) => {
            ui.busy = event;
          }}
        />
      ) : null}
      {derived.selected ? (
        <div className="background-details">
          <span>
            <strong>{derived.selected.name}</strong>
            <small>
              {derived.selected.width}
              {" × "}
              {derived.selected.height}
              {" · "}
              {size(derived.selected.byte_size)}
              {" · "}
              {derived.selected.used_by ? `${derived.selected.used_by}개 탭에서 사용 중` : "아직 사용하지 않음"}
            </small>
          </span>
          <button
            type="button"
            aria-label="선택한 GIF 삭제"
            disabled={ui.busy || !!derived.selected.used_by}
            className="icon-button danger"
            onClick={remove}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ) : null}
      {derived.selected?.used_by ? (
        <p className="settings-description">
          사용 중인 GIF는 탭의 배경을 다른 것으로 바꾸고 저장한 뒤 삭제할 수 있어요.
        </p>
      ) : null}
      {derived.selected?.source ? (
        <p className="settings-description">
          {derived.selected.source.author}
          {" · "}
          <a href={derived.selected.source.page_url} target="_blank" rel="noopener noreferrer">
            {derived.selected.source.title}
            {" · "}
            {derived.selected.source.license || "출처"}
          </a>
          {derived.selected.source.license_url ? (
            <Fragment>
              {" · "}
              <a href={derived.selected.source.license_url} target="_blank" rel="noopener noreferrer">
                라이선스
              </a>
            </Fragment>
          ) : null}
        </p>
      ) : null}
      <p className="settings-description">
        큰 GIF는 애니메이션을 유지하며 해상도·프레임·색상 수를 조절해 10MB 이하로 저장합니다. 메인에서는 메뉴 제목 뒤를
        가운데 기준으로 채웁니다.
      </p>
      {ui.busy ? (
        <p role="status" className="settings-description">
          GIF를 확인하고 필요한 경우 크기를 줄이는 중이에요…
        </p>
      ) : null}
      {ui.error ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice ? (
        <p role="status" className="form-notice">
          {ui.notice}
        </p>
      ) : null}
    </div>
  );
}
