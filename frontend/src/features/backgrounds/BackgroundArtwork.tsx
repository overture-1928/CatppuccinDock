import {tr} from "../../shared/lib/locale.js";
import { useCallback, useId, useEffect, useRef } from "react";
import { useFormState, afterRender } from "../../shared/core/forms";
import { ExternalLink, Info } from "lucide-react";
import { activateWidgetPanel, releaseWidgetPanel } from "../widgets/widgetPanels.js";
import type { StartPage } from "../../shared/core/portal";

type ArtworkProps = {
  source: StartPage["tabs"][number]["background_source"];
  children: React.ReactNode;
};
export default function BackgroundArtwork(props: ArtworkProps) {
  const credit = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const ui = useFormState(() => ({
    open: false,
    dismissed: false,
    position: {},
  }));
  const runtime = useRef({
    version: 0,
  }).current;
  const panelId = useId();
  function place() {
    if (!ui.open || !credit.current || !panel.current) return;
    const anchor = credit.current.getBoundingClientRect();
    const width = Math.min(320, innerWidth - 24);
    const below = innerHeight - anchor.bottom - 12;
    const above = anchor.top - 12;
    const showBelow = below >= Math.min(panel.current.scrollHeight, above);
    ui.position = {
      width: `${width}px`,
      left: `${Math.max(12, Math.min(anchor.left, innerWidth - width - 12))}px`,
      top: showBelow ? `${anchor.bottom}px` : "auto",
      bottom: showBelow ? "auto" : `${innerHeight - anchor.top}px`,
      maxHeight: `${Math.max(0, showBelow ? below : above)}px`,
    };
  }
  async function reveal() {
    if (ui.dismissed || ui.open) return;
    activateWidgetPanel(close);
    const current = ++runtime.version;
    ui.open = true;
    await afterRender();
    if (!ui.open || current !== runtime.version) return;
    panel.current?.showPopover?.();
    place();
  }
  const close = useCallback(() => {
    runtime.version++;
    panel.current?.hidePopover?.();
    ui.open = false;
    releaseWidgetPanel(close);
  }, [runtime, ui]);
  function dismiss(event: React.MouseEvent<HTMLAnchorElement>) {
    // A new tab preserves :hover and focus in the opener. Hide until a fresh
    // pointer entry or keyboard focus, rather than waiting for an outside click.
    ui.dismissed = true;
    close();
    if (event.detail > 0) event.currentTarget.blur();
  }
  function focus() {
    ui.dismissed = false;
    reveal();
  }
  function leave(event: React.PointerEvent | React.FocusEvent) {
    if (!credit.current?.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)) close();
  }
  function outside(event: PointerEvent) {
    if (!credit.current?.contains(event.target as Node | null)) close();
  }
  function escape(event: React.KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
    ui.dismissed = true;
    credit.current?.querySelector("a")?.focus({
      preventScroll: true,
    });
    // The focus handler may reopen; Escape always wins.
    ui.dismissed = true;
    close();
  }
  useEffect(() => {
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      close();
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, []);
  return (
    <div
      className="startpage-art"
      onPointerEnter={() => {
        ui.dismissed = false;
      }}
    >
      {props.children}
      {props.source ? (
        <div
          ref={credit}
          data-dismissed={ui.dismissed}
          className="background-credit"
          onPointerEnter={reveal}
          onPointerLeave={leave}
          onBlur={leave}
          onKeyDown={(event) => {
            event.stopPropagation();
            escape(event);
          }}
        >
          <a
            href={props.source.page_url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GIF 출처와 라이선스 보기 · 새 탭"
            aria-describedby={ui.open ? panelId : undefined}
            className="background-credit-trigger"
            onFocus={focus}
            onClick={dismiss}
          >
            <Info size={13} aria-hidden="true" />
            <span>출처</span>
          </a>
          <section
            id={panelId}
            ref={panel}
            popover="manual"
            data-open={ui.open}
            style={ui.position}
            aria-label="GIF 출처 정보"
            className="background-credit-panel"
          >
            <strong>{props.source.title || "GIF 배경"}</strong>
            <dl>
              <div>
                <dt>작성자</dt>
                <dd>{props.source.author || "제공된 작성자 정보 없음"}</dd>
              </div>
              <div>
                <dt>라이선스</dt>
                <dd>
                  {props.source.license_url ? (
                    <a href={props.source.license_url} target="_blank" rel="noopener noreferrer" onClick={dismiss}>
                      {props.source.license || "라이선스 확인"} <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  ) : (
                    <span>{props.source.license || "이용 조건 확인 필요"}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>{tr("표시 방식")}</dt>
                <dd>
                  메뉴 배경에 맞춰 가운데 영역을 표시합니다. 저장 과정에서 크기·프레임·색상 조정 또는 영상의 GIF 변환이
                  적용되었을 수 있습니다.
                </dd>
              </div>
            </dl>
            <a href={props.source.page_url} target="_blank" rel="noopener noreferrer" onClick={dismiss}>
              {"원본 정보 페이지 "}
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </section>
        </div>
      ) : null}
    </div>
  );
}
