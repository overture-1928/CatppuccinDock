import { useEffect, useState } from "react";
import { Activity, ArrowUpRight, RefreshCw } from "lucide-react";
import { appUrl } from "../../shared/lib/navigation";
import "./services.css";

const hints: Record<string, [string, string]> = {
  dns: ["서버 이름 확인", "서버 주소의 철자와 독이 실행되는 환경의 DNS 설정을 확인하세요."],
  private: [
    "사설망 연결 꺼짐",
    "본인이 관리하는 내부 서비스라면 연결 수정에서 주소와 내부 주소 허용 여부를 확인하세요.",
  ],
  blocked: [
    "사용할 수 없는 주소",
    "루프백 등 지원하지 않는 주소입니다. 서비스에 할당된 서버 주소를 확인하세요.",
  ],
  refused: ["연결 거부", "지정한 포트에서 서비스가 실행 중인지 확인하세요."],
  timeout: ["응답 지연", "서버 상태를 확인한 뒤 잠시 후 다시 조회하세요."],
  certificate: ["인증서 확인", "서버 이름과 인증서의 도메인, 만료일, 인증서 체인을 확인하세요."],
  tls: ["TLS 연결 실패", "HTTPS를 지원하는 주소와 포트를 사용 중인지 확인하세요."],
  network: ["네트워크 확인", "독이 실행되는 환경에서 해당 서비스에 접근할 수 있는지 확인하세요."],
  auth: ["인증 실패", "토큰의 만료 여부와 인증 방식을 확인하세요. 수정 화면에서 새 키를 입력할 수 있습니다."],
  permission: ["접근 권한 부족", "이 연결의 계정으로 필요한 자료를 읽을 수 있는지 확인하세요."],
  secret: ["인증 정보 확인", "저장된 키를 읽을 수 없습니다. 연결을 수정해 인증 정보를 다시 입력하세요."],
  path: ["API 경로 확인", "서버 주소에 API 경로가 중복됐는지, 올바른 서비스에 연결했는지 확인하세요."],
  request: ["요청 설정 확인", "주소의 공통 경로와 서비스별 추가 입력값을 확인하세요."],
  redirect: ["주소 변경", "다른 페이지로 이동하는 주소입니다. 최종 API 주소를 직접 입력하세요."],
  rate: ["서버 요청 한도", "서비스의 요청 한도를 확인하고 위젯 갱신 간격을 늘려 보세요."],
  upstream: [
    "서비스 응답 오류",
    "원본 서비스나 중간 프록시에서 오류를 반환했습니다. 복구 후 다시 확인하세요.",
  ],
  size: ["응답 용량 초과", "조회하는 자료의 범위를 줄여 보세요."],
  json: ["JSON 응답 확인", "API가 로그인 페이지나 HTML을 반환하고 있는지 확인하세요."],
  format: ["응답 구조 확인", "서비스의 API 버전과 조회할 필드가 맞는지 확인하세요."],
  protocol: ["응답 전송 오류", "포트와 HTTP 또는 HTTPS 설정이 올바른지 확인하세요."],
  service: ["연결 확인 필요", "연결 설정과 서비스가 제공하는 조회 항목을 확인하세요."],
};

export function useRetryCountdown(until: number) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    if (!until) return;
    const time = Date.now();
    set(time);
    if (until <= time) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      set(t);
      if (t >= until) clearInterval(id);
    }, 500);
    return () => clearInterval(id);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

export function ConnectionHint({ kind, provider, id }: { kind?: string; provider: string; id?: string }) {
  const [label, tip] = hints[kind || "service"] || hints.service;
  return (
    <div className="connection-hint">
      <strong>
        <Activity size={13} aria-hidden />
        {label}
      </strong>
      <span>{tip}</span>
      {id && (
        <a href={appUrl("admin/?" + new URLSearchParams({ section: provider, anchor: "connection-" + id }))}>
          연결 설정 열기 <ArrowUpRight size={14} aria-hidden />
        </a>
      )}
    </div>
  );
}

export function Retry({
  until,
  busy,
  retry,
  label,
  disabled,
}: {
  until: number;
  disabled?: boolean;
  busy: boolean;
  retry: () => void;
  label: string;
}) {
  const seconds = useRetryCountdown(until);
  return (
    <button
      type="button"
      className="connection-retry"
      aria-label={label}
      disabled={disabled || busy || seconds > 0}
      onClick={retry}
    >
      <RefreshCw size={14} aria-hidden />
      {busy ? "조회 중" : seconds ? seconds + "초 후 재시도" : "다시 확인"}
    </button>
  );
}

export function ConnectionProblem({
  provider,
  id,
  error,
  busy,
  retry,
}: {
  provider: string;
  id: string;
  error: Error & { issue?: string; retryAfter?: number };
  busy: boolean;
  retry: () => void;
}) {
  return (
    <div className="connection-problem">
      <ConnectionHint provider={provider} id={id} kind={error.issue} />
      <Retry label="연결 다시 확인" busy={busy} retry={retry} until={error.retryAfter || 0} />
    </div>
  );
}
