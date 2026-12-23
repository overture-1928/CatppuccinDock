"""Expose a bounded, local explanation without server payloads or exception text."""

import http.client
import json
import socket
import ssl

from cryptography.fernet import InvalidToken

from .transport import ServiceError


def failure_info(exc):
    if isinstance(exc, ServiceError):
        return exc.kind, exc.public_message
    if isinstance(exc, InvalidToken):
        return "secret", "저장된 인증 정보를 읽을 수 없습니다."
    if isinstance(exc, ssl.SSLCertVerificationError):
        return "certificate", "서버 인증서를 검증하지 못했습니다."
    if isinstance(exc, ssl.SSLError):
        return "tls", "서버와 TLS 연결을 맺지 못했습니다."
    if isinstance(exc, socket.gaierror) or isinstance(exc.__cause__, socket.gaierror):
        return "dns", "서버 이름을 확인하지 못했습니다."
    if isinstance(exc, TimeoutError) or isinstance(exc.__cause__, TimeoutError):
        return "timeout", "서비스 응답 시간이 초과됐어요."
    if isinstance(exc, ConnectionRefusedError) or isinstance(
        exc.__cause__, ConnectionRefusedError
    ):
        return "refused", "서버가 연결을 거부했습니다."
    if isinstance(exc, OSError):
        return "network", "서버에 연결하지 못했습니다."
    if isinstance(exc, http.client.HTTPException):
        return "protocol", "서버의 HTTP 응답을 읽지 못했습니다."
    if isinstance(exc, json.JSONDecodeError):
        return "json", "서버 응답이 올바른 JSON 형식이 아닙니다."
    if isinstance(exc, ValueError):
        # Only translate literal policy messages from safe_addresses.
        reasons = {
            "DNS 조회 실패": ("dns", "서버 이름을 확인하지 못했습니다."),
            "이 주소는 상태 확인 대상으로 허용되지 않습니다.": (
                "blocked",
                "연결할 수 없는 주소입니다.",
            ),
            "내부 주소 상태 확인을 허용해 주세요.": (
                "private",
                "사설망 주소에 대한 연결이 꺼져 있습니다.",
            ),
        }
        if str(exc) in reasons:
            return reasons[str(exc)]
    return "format", "서버 응답에서 필요한 값을 찾지 못했습니다."
