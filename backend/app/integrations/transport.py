"""Pinned HTTP requests for bundled adapters. Paths, verbs and headers are set by adapters."""
from contextlib import contextmanager
import ipaddress
import json
import socket
import time
from urllib.parse import quote, urlencode, urlsplit

from app.services.monitoring import pinned_http_connection, safe_addresses, safe_request_target, secure_tls_context


class ServiceError(Exception):
    """Messages are authored locally and may be displayed to the connection owner."""

    def __init__(self, message="서비스를 확인하세요.", *, kind="service"):
        self.kind = kind
        self.public_message = message[:240] if isinstance(message, str) else "서비스를 확인하세요."
        super().__init__(message)


class Client:
    def __init__(self, config, secret):
        self.url = urlsplit(config['base_url'])
        self.private = config['allow_private']
        self.secret = secret
        self.requests, self.quota, self.resume = 0, None, None
        self.deadline = time.monotonic() + 12

    def connect(self, addresses, port):
        # A dual-stack name can have listeners on just one address family.
        # Try only the validated IPs and never retry after sending credentials.
        last_error = None
        for address in addresses:
            remaining = self.deadline - time.monotonic()
            if remaining <= 0:
                break
            try:
                return socket.create_connection((address, port), timeout=min(4, remaining))
            except OSError as exc:
                last_error = exc
        raise OSError('unable to connect') from last_error

    def certificate(self):
        if self.url.scheme != 'https':
            raise ServiceError('HTTPS 서버 주소를 입력하세요.')
        host, port = self.url.hostname, self.url.port or 443
        addresses = safe_addresses(host, port, self.private)
        with self.connect(addresses, port) as sock:
            with secure_tls_context().wrap_socket(sock, server_hostname=host) as tls:
                return tls.getpeercert()

    def get(self, path, *, auth=None, query=None, headers=None):
        return self.exchange(path, auth=auth, query=query, headers=headers)

    @contextmanager
    def response(self,path,*,auth=None,query=None,headers=None,body=None,method=None,accept='application/json'):
        host = self.url.hostname
        tls = self.url.scheme == 'https'
        port = self.url.port or (443 if tls else 80)
        addresses = safe_addresses(host, port, self.private)
        if getattr(self,"local_only",False) and not all(ipaddress.ip_address(ip).is_private for ip in addresses):
            raise ServiceError("로컬 전용 모드에서는 내부 주소만 사용할 수 있습니다.")
        if not tls and (not self.private or not all(ipaddress.ip_address(ip).is_private for ip in addresses)):
            raise ServiceError('HTTP는 내부 주소를 허용한 사설망에서만 사용할 수 있어요. HTTPS 주소를 확인하세요.')
        target = safe_request_target(self.url.path.rstrip('/') + path, urlencode(query or {},quote_via=quote) if headers and "X-Amz-Date" in headers else urlencode(query or {}))
        connection = pinned_http_connection()
        try:
            connection.sock = self.connect(addresses, port)
            if tls:
                connection.sock = secure_tls_context().wrap_socket(connection.sock, server_hostname=host)
            if getattr(self, "response_timeout", None):
                connection.sock.settimeout(self.response_timeout)
            connection.putrequest(method or ('GET' if body is None else 'POST'), target, skip_host=True, skip_accept_encoding=True)
            connection.putheader('Host', self.url.netloc)
            connection.putheader('Accept', accept)
            connection.putheader('Connection', 'close')
            if auth:
                connection.putheader('Authorization', auth)
            for key, value in (headers or {}).items():
                connection.putheader(key, value)
            if body is not None:
                connection.putheader('Content-Length', str(len(body)))
            self.requests += 1
            connection.endheaders(body) if body is not None else connection.endheaders()
            with connection.getresponse() as response:
                from .usage import observe_headers
                observe_headers(self,response)
                yield response
        finally:
            connection.close()

    def exchange(self, path, *, auth=None, query=None, headers=None, body=None, mode='json', method=None, accept='application/json', cap=2*1024*1024):
        with self.response(path,auth=auth,query=query,headers=headers,body=body,method=method,accept=accept) as response:
            if mode=="transmission" and response.status==409:
                return response.getheader("X-Transmission-Session-Id","")
            if response.status in (401, 403):
                raise ServiceError('인증 정보와 서비스 조회 권한을 확인하세요.', kind='auth' if response.status == 401 else 'permission')
            if not 200 <= response.status < 300:
                kind = {404: 'path', 429: 'rate'}.get(response.status)
                if not kind:
                    kind = 'redirect' if 300 <= response.status < 400 else 'upstream' if response.status >= 500 else 'request'
                raise ServiceError(f'서비스 주소 또는 조회 설정을 확인하세요 (HTTP {response.status}).', kind=kind)
            if mode == 'login':
                from http.cookies import SimpleCookie
                cookie = SimpleCookie(response.getheader('Set-Cookie') or '')
                if 'SID' not in cookie or response.read(8).strip() != b'Ok.':
                    raise ServiceError('다운로드 서버 로그인을 확인하세요.')
                return cookie['SID'].value
            if mode == 'empty':
                return None
            limit = cap
            data = bytearray()
            while time.monotonic() < self.deadline:
                chunk = response.read1(min(65536, limit + 1 - len(data)))
                if not chunk:
                    if mode == "bytes":
                        return bytes(data)
                    if mode == 'xml':
                        from defusedxml.ElementTree import fromstring
                        from xml.etree.ElementTree import ParseError
                        try:
                            return fromstring(bytes(data), forbid_dtd=True)
                        except ParseError as exc:
                            raise ServiceError("DAV 응답을 읽지 못했습니다.") from exc
                    if mode == 'image':
                        from io import BytesIO
                        from PIL import Image
                        with Image.open(BytesIO(data), formats=['JPEG','PNG','WEBP']) as src:
                            if src.width * src.height > 4000000:
                                raise ValueError('image too large')
                            src.thumbnail((240,240))
                            out = BytesIO()
                            src.convert('RGB').save(out, 'JPEG', quality=82)
                            return out.getvalue()
                    return json.loads(data)
                data.extend(chunk)
                if len(data) > limit:
                    raise ServiceError(f'응답이 {limit//1024}KB를 초과합니다. 조회 범위를 줄여 주세요.', kind='size')
            raise ServiceError('서비스 응답 시간이 초과됐어요.', kind='timeout')
