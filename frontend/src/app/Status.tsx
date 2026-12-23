import { Component, type ReactNode } from "react";
import { appUrl } from "../shared/lib/navigation.js";
import { CloudOff, Link2Off, RefreshCw, ShieldCheck, PanelTop } from "lucide-react";
import { tr } from "../shared/lib/locale.js";
import "./status.css";

export function Loading({label="Dock을 불러오는 중이에요"}:{label?:string}){
  return <div className="app-status" role="status">
    <span className="app-spinner" aria-hidden="true"/>{tr(label)}
  </div>;
}

type Failure = {
  title:string;
  retry:()=>unknown;
  error?:unknown;
  expired?:string;
  paused?:boolean;
  leave?:()=>void;
};

// Only an explicit refusal or expiry is a closed link. A disconnected
// browser, a proxy error and a failed server response are all retryable.
export function FailureScreen({title,error,retry,paused,expired,leave}:Failure) {
  const status=(error as {status?:number}|null)?.status;
  const closed=!!expired && [400,401,403,404,410,422].includes(status??0);
  const Icon=closed?Link2Off:CloudOff;
  return <main className="app-status">
    <div className="request-state">
      <span className="public-symbol"><Icon size={22}/></span>
      <div role="alert">
        <h1>{tr(closed?expired!:paused?"인터넷 연결을 기다리고 있습니다.":title)}</h1>
        <p>{tr(closed?"보낸 사람에게 새 링크를 요청하세요.":paused?
          "연결되면 자동으로 다시 불러옵니다.":"연결 상태를 확인하고 잠시 후 다시 시도하세요.")}</p>
      </div>
      <div className="request-actions">
        {!closed&&!paused&&<button onClick={()=>void retry()}><RefreshCw size={15}/>{tr("다시 시도")}</button>}
        {leave&&<button onClick={leave}>{tr("방문자 화면 종료")}</button>}
      </div>
    </div>
  </main>;
}

export function RecoveryScreen({changed=false}:{changed?:boolean}) {
  const Icon = changed ? ShieldCheck : PanelTop;
  return <main className="app-status">
    <div className="request-state">
      <span className="public-symbol"><Icon size={22}/></span>
      <div role="alert">
        <h1>{tr(changed ? "계정 또는 권한이 변경되었습니다." : "화면을 열지 못했습니다.")}</h1>
        <p>{tr(changed ? "이전 화면을 닫았습니다. 새로고침하면 현재 계정으로 계속합니다." :
          "화면을 다시 불러오세요. 문제가 계속되면 복구 모드에서 개인 설정을 확인하세요.")}</p>
      </div>
      <div className="request-actions">
        <button onClick={()=>window.location.reload()}><RefreshCw size={15}/>{tr("새로고침")}</button>
        {!changed && <button onClick={()=>window.location.replace(appUrl("?safe=1"))}>{tr("복구 모드로 시작")}</button>}
      </div>
    </div>
  </main>;
}

export class AppBoundary extends Component<{children:ReactNode}> {
  state = {failed:false};
  static getDerivedStateFromError() {return {failed:true};}
  render() {return this.state.failed ? <RecoveryScreen/> : this.props.children;}
}
