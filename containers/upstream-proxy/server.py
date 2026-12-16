#!/usr/bin/env python3
"""Allowlisted HTTP/1.1 upstream proxy for the Reklama5 mobile API.

The Cloudflare Worker edge fetch is challenged by Reklama5's Cloudflare rules
(HTTP/2 fingerprint from Worker egress). A container running Python's urllib
speaks plain HTTP/1.1 and is not challenged, so the Worker calls this proxy for
GET/POST/etc. to a strictly allowlisted upstream path.

Security:
- only https://reklama5.mk/apiWeb/... is allowed
- shared secret in the x-proxy-token header (constant-time compare)
- no redirects followed, bounded request/response bodies, fixed timeout
"""

from __future__ import annotations

import gzip
import hmac
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "8080"))
PROXY_TOKEN = os.environ.get("PROXY_TOKEN", "")

ALLOWED_SCHEME = "https"
ALLOWED_HOST = "reklama5.mk"
ALLOWED_PATH_PREFIX = "/apiweb/"
UPLOAD_HOST = "m.reklama5.mk"
UPLOAD_PATH = "/placead/apiuploadfiles"
ALLOWED_METHODS = {"GET", "POST"}
MAX_URL_LENGTH = 4096
MAX_REQUEST_BYTES = 10 * 1024 * 1024
MAX_RESPONSE_BYTES = 6 * 1024 * 1024
UPSTREAM_TIMEOUT_SECONDS = 20.0

UPSTREAM_HEADERS = {
    "User-Agent": "Reklama5App/2",
    "Accept": "application/json",
    "Accept-Language": "mk-MK,mk;q=0.9,en;q=0.8",
    "Accept-Encoding": "identity",
}


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        return None


OPENER = urllib.request.build_opener(NoRedirectHandler())


def validate_target(raw_url: str | None) -> str | None:
    if not raw_url or len(raw_url) > MAX_URL_LENGTH:
        return None
    try:
        parsed = urllib.parse.urlsplit(raw_url)
        port = parsed.port
    except ValueError:
        return None
    if parsed.scheme.lower() != ALLOWED_SCHEME:
        return None
    if not parsed.hostname or port not in (None, 443):
        return None
    if parsed.username or parsed.password:
        return None
    path = parsed.path or "/"
    if ".." in path.split("/"):
        return None
    hostname = parsed.hostname.lower()
    path_lower = path.lower()
    if hostname == ALLOWED_HOST:
        if not (path_lower + "/").startswith(ALLOWED_PATH_PREFIX):
            return None
    elif hostname == UPLOAD_HOST:
        if path_lower != UPLOAD_PATH or parsed.query:
            return None
    else:
        return None
    return urllib.parse.urlunsplit((ALLOWED_SCHEME, hostname, path, parsed.query, ""))


def log_event(event: str, **fields) -> None:
    sys.stdout.write(json.dumps({"message": event, **fields}) + "\n")
    sys.stdout.flush()


class ProxyHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "r55-upstream-proxy/1.0"

    def log_message(self, fmt: str, *args) -> None:  # noqa: ANN002
        # Suppress default request-line logging (it contains the upstream URL).
        return

    def _send(self, status: int, body: bytes, content_type: str = "application/json; charset=utf-8") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, status: int, payload: dict) -> None:
        self._send(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"))

    def do_GET(self) -> None:
        self._handle()

    def do_POST(self) -> None:
        self._handle()

    def _handle(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)

        if parsed.path == "/health" and self.command == "GET":
            return self._json(200, {"ok": True})

        if parsed.path != "/fetch":
            return self._json(404, {"error": "not_found"})

        if not PROXY_TOKEN:
            return self._json(503, {"error": "proxy_token_missing"})

        provided = self.headers.get("x-proxy-token", "")
        if not hmac.compare_digest(provided, PROXY_TOKEN):
            return self._json(401, {"error": "unauthorized"})

        if self.command not in ALLOWED_METHODS:
            return self._json(405, {"error": "method_not_allowed"})

        params = urllib.parse.parse_qs(parsed.query)
        target = validate_target(params.get("url", [None])[0])
        if not target:
            return self._json(400, {"error": "invalid_target"})
        if urllib.parse.urlsplit(target).hostname == UPLOAD_HOST and self.command != "POST":
            return self._json(405, {"error": "method_not_allowed"})

        body: bytes | None = None
        if self.command == "POST":
            length_header = self.headers.get("content-length")
            if length_header is None:
                body = b""
            else:
                try:
                    length = int(length_header)
                except ValueError:
                    return self._json(400, {"error": "invalid_content_length"})
                if length < 0 or length > MAX_REQUEST_BYTES:
                    return self._json(413, {"error": "request_too_large"})
                body = self.rfile.read(length)

        headers = dict(UPSTREAM_HEADERS)
        content_type = self.headers.get("content-type")
        if content_type:
            headers["Content-Type"] = content_type

        request = urllib.request.Request(target, data=body, headers=headers, method=self.command)
        try:
            response = OPENER.open(request, timeout=UPSTREAM_TIMEOUT_SECONDS)
            status = response.status
            raw = response.read(MAX_RESPONSE_BYTES + 1)
            response_headers = response.headers
        except urllib.error.HTTPError as error:
            status = error.code
            raw = error.read(MAX_RESPONSE_BYTES + 1)
            response_headers = error.headers
        except Exception as error:  # noqa: BLE001
            log_event("upstream_unreachable", method=self.command, error=type(error).__name__)
            return self._json(502, {"error": "upstream_unreachable", "detail": str(error)[:180]})

        encoding = (response_headers.get("Content-Encoding") or "").lower() if response_headers else ""
        try:
            if encoding == "gzip":
                raw = gzip.decompress(raw)
            elif encoding == "deflate":
                raw = zlib.decompress(raw)
        except Exception:  # noqa: BLE001
            return self._json(502, {"error": "upstream_decode_failed"})

        if len(raw) > MAX_RESPONSE_BYTES:
            return self._json(502, {"error": "upstream_response_too_large"})

        out_type = "application/json; charset=utf-8"
        if response_headers and response_headers.get("Content-Type"):
            out_type = response_headers.get("Content-Type", out_type)
        log_event("proxied", method=self.command, status=status, bytes=len(raw))
        return self._send(status, raw, out_type)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> None:
    if not PROXY_TOKEN:
        log_event("proxy_starting_without_token")
    server = Server(("0.0.0.0", PORT), ProxyHandler)
    log_event("proxy_listening", port=PORT)
    server.serve_forever()


if __name__ == "__main__":
    main()
