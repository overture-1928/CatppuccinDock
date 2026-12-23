import {tr} from "../lib/locale.js"
import { useStore } from "zustand";
import { Download } from "lucide-react";
import { install, installState } from "../lib/pwa.js";

export default function AppInstall({ details = false }) {
  const { pending, secure, installed, proxy, busy } = useStore(installState);
  const available = !proxy && !installed && !!pending;
  if (!details && !available) return null;
  return <div className="app-install" data-settings-anchor="install">
    {available && <button className={details ? "primary-button" : "search-launch"} disabled={busy}
      aria-label="CatppuccinDock 앱 설치" title={tr("앱으로 설치")} onClick={install}>
      <Download size={18}/>{details && <span>{tr("앱으로 설치")}</span>}
    </button>}
    {details && <p className="settings-description">{proxy ? "code-server 프록시에서는 앱 설치를 지원하지 않습니다. 포털의 별도 HTTPS 주소에서 설치해 주세요."
      : installed ? "CatppuccinDock 앱이 설치되어 있습니다."
      : !secure ? "HTTPS 주소로 접속하면 크롬·Edge에서 앱으로 설치할 수 있습니다. localhost 접속도 지원합니다."
      : available ? "설치하면 바탕화면·시작 메뉴에서 포털을 독립된 앱 창으로 열 수 있습니다."
      : "크롬 메뉴의 ‘전송, 저장 및 공유 → 페이지를 앱으로 설치’에서 설치할 수 있습니다. 설치 가능한 브라우저에서는 설치 버튼도 표시됩니다."}</p>}
  </div>;
}
