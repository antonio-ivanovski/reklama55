"""Focused tests for the upstream proxy container's security boundaries.

Run from the repository root with:
    python3 -m unittest discover -s containers/upstream-proxy -p 'test_*.py'
"""

from __future__ import annotations

import gzip
import http.client
import importlib.util
import io
import json
import sys
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True

SERVER_PATH = Path(__file__).with_name("server.py")
SPEC = importlib.util.spec_from_file_location("upstream_proxy_server", SERVER_PATH)
assert SPEC is not None and SPEC.loader is not None
proxy = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(proxy)

TOKEN = "test-proxy-token-value"
BAD_HEADERS = {"Content-Encoding": "identity"}


class FakeHeaders:
    def __init__(self, values: dict[str, str] | None = None) -> None:
        self._values = {key.lower(): value for key, value in (values or {}).items()}

    def get(self, key: str, default: str | None = None) -> str | None:
        return self._values.get(key.lower(), default)


class FakeResponse:
    def __init__(
        self,
        body: bytes,
        status: int = 200,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.status = status
        self._body = body
        self.headers = FakeHeaders(headers or BAD_HEADERS)

    def read(self, amount: int | None = None) -> bytes:
        if amount is None or amount < 0:
            return self._body
        return self._body[:amount]


class FakeOpener:
    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.response: FakeResponse | None = None
        self.error: Exception | None = None

    def open(self, request: urllib.request.Request, timeout: float | None = None):
        self.calls.append({"request": request, "timeout": timeout})
        if self.error is not None:
            raise self.error
        if self.response is None:
            raise RuntimeError("no fake upstream response configured")
        return self.response


def request_header(request: urllib.request.Request, name: str) -> str | None:
    for key, value in request.headers.items():
        if key.lower() == name.lower():
            return value
    return None


class ValidateTargetTests(unittest.TestCase):
    def test_allows_reklama5_apiweb_and_exact_upload_endpoint(self) -> None:
        self.assertEqual(
            proxy.validate_target("https://reklama5.mk/apiWeb/Login?foo=bar"),
            "https://reklama5.mk/apiWeb/Login?foo=bar",
        )
        self.assertEqual(
            proxy.validate_target("https://REKLAMA5.MK/apiWeb/Search"),
            "https://reklama5.mk/apiWeb/Search",
        )
        self.assertEqual(
            proxy.validate_target("https://m.reklama5.mk/PlaceAd/apiUploadFiles"),
            "https://m.reklama5.mk/PlaceAd/apiUploadFiles",
        )

    def test_rejects_disallowed_schemes_hosts_paths_credentials_and_ports(self) -> None:
        rejected = [
            None,
            "",
            "http://reklama5.mk/apiWeb/Login",
            "https://evil.example/apiWeb/Login",
            "https://cdn.reklama5.mk/apiWeb/Login",
            "https://reklama5.mk/other/Login",
            "https://reklama5.mk/apiWebX/Login",
            "https://reklama5.mk/apiWeb/../secret",
            "https://user:pass@reklama5.mk/apiWeb/Login",
            "https://reklama5.mk:8443/apiWeb/Login",
            "https://m.reklama5.mk/PlaceAd/apiUploadFiles?query=1",
            "https://m.reklama5.mk/PlaceAd/other",
            "https://m.reklama5.mk/apiWeb/Login",
            "https://reklama5.mk/apiWeb/" + "a" * 5000,
        ]
        for target in rejected:
            with self.subTest(target=target):
                self.assertIsNone(proxy.validate_target(target))


class ProxyHandlerTests(unittest.TestCase):
    def setUp(self) -> None:
        self._original_token = proxy.PROXY_TOKEN
        self._original_opener = proxy.OPENER
        self._original_log_event = proxy.log_event
        self._original_max_request = proxy.MAX_REQUEST_BYTES
        self._original_max_response = proxy.MAX_RESPONSE_BYTES
        proxy.PROXY_TOKEN = TOKEN
        proxy.log_event = lambda event, **fields: None
        self.opener = FakeOpener()
        proxy.OPENER = self.opener
        self.server = proxy.Server(("127.0.0.1", 0), proxy.ProxyHandler)
        self.thread = threading.Thread(
            target=lambda: self.server.serve_forever(poll_interval=0.05),
            daemon=True,
        )
        self.thread.start()
        self.port = int(self.server.server_address[1])

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        proxy.PROXY_TOKEN = self._original_token
        proxy.OPENER = self._original_opener
        proxy.log_event = self._original_log_event
        proxy.MAX_REQUEST_BYTES = self._original_max_request
        proxy.MAX_RESPONSE_BYTES = self._original_max_response

    def request(
        self,
        method: str,
        path: str,
        headers: dict[str, str] | None = None,
        body: bytes | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        request_headers = {"Connection": "close"}
        if headers:
            request_headers.update(headers)
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            connection.request(method, path, body=body, headers=request_headers)
            response = connection.getresponse()
            data = response.read()
            return (
                response.status,
                {key.lower(): value for key, value in response.getheaders()},
                data,
            )
        finally:
            connection.close()

    def fetch_path(self, target: str) -> str:
        return "/fetch?url=" + urllib.parse.quote(target, safe="")

    def decode_json(self, body: bytes) -> dict:
        return json.loads(body.decode("utf-8"))

    def test_health_and_unknown_paths(self) -> None:
        status, _, body = self.request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(self.decode_json(body), {"ok": True})

        status, _, body = self.request("GET", "/nope")
        self.assertEqual(status, 404)
        self.assertEqual(self.decode_json(body), {"error": "not_found"})

    def test_auth_token_and_method_guards(self) -> None:
        target = "https://reklama5.mk/apiWeb/Login"
        status, _, body = self.request("GET", self.fetch_path(target))
        self.assertEqual(status, 401)
        self.assertEqual(self.decode_json(body), {"error": "unauthorized"})

        status, _, body = self.request(
            "GET",
            self.fetch_path(target),
            headers={"x-proxy-token": "wrong-token"},
        )
        self.assertEqual(status, 401)
        self.assertEqual(self.decode_json(body), {"error": "unauthorized"})

        status, _, body = self.request(
            "GET",
            self.fetch_path("https://evil.example/apiWeb/Login"),
            headers={"x-proxy-token": TOKEN},
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.decode_json(body), {"error": "invalid_target"})

        status, _, body = self.request(
            "GET",
            self.fetch_path("https://m.reklama5.mk/PlaceAd/apiUploadFiles"),
            headers={"x-proxy-token": TOKEN},
        )
        self.assertEqual(status, 405)
        self.assertEqual(self.decode_json(body), {"error": "method_not_allowed"})

        proxy.PROXY_TOKEN = ""
        status, _, body = self.request(
            "POST",
            self.fetch_path("https://m.reklama5.mk/PlaceAd/apiUploadFiles"),
            headers={"x-proxy-token": TOKEN},
            body=b"abc",
        )
        self.assertEqual(status, 503)
        self.assertEqual(self.decode_json(body), {"error": "proxy_token_missing"})
        self.assertEqual(self.opener.calls, [])

    def test_rejects_disallowed_targets_without_calling_upstream(self) -> None:
        targets = [
            "http://reklama5.mk/apiWeb/Login",
            "https://evil.example/apiWeb/Login",
            "https://reklama5.mk/other/Login",
            "https://m.reklama5.mk/PlaceAd/apiUploadFiles?extra=1",
        ]
        for target in targets:
            with self.subTest(target=target):
                status, _, body = self.request(
                    "GET",
                    self.fetch_path(target),
                    headers={"x-proxy-token": TOKEN},
                )
                self.assertEqual(status, 400)
                self.assertEqual(self.decode_json(body), {"error": "invalid_target"})
        self.assertEqual(self.opener.calls, [])

    def test_forwards_allowed_get_with_bounded_headers(self) -> None:
        target = "https://reklama5.mk/apiWeb/Search?page=1"
        self.opener.response = FakeResponse(
            b'{"status":true,"values":[]}',
            headers={"Content-Type": "application/json; charset=utf-8"},
        )
        status, headers, body = self.request(
            "GET",
            self.fetch_path(target),
            headers={"x-proxy-token": TOKEN},
        )
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("cache-control"), "no-store")
        self.assertIn("application/json", headers.get("content-type", ""))
        self.assertEqual(self.decode_json(body), {"status": True, "values": []})
        self.assertEqual(len(self.opener.calls), 1)
        call = self.opener.calls[0]
        self.assertEqual(call["timeout"], proxy.UPSTREAM_TIMEOUT_SECONDS)
        request = call["request"]
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.full_url, target)
        self.assertIsNone(request.data)
        self.assertEqual(request_header(request, "User-Agent"), "Reklama5App/2")
        self.assertEqual(request_header(request, "Accept"), "application/json")
        self.assertEqual(request_header(request, "Accept-Encoding"), "identity")

    def test_forwards_allowed_upload_post_with_body(self) -> None:
        target = "https://m.reklama5.mk/PlaceAd/apiUploadFiles"
        self.opener.response = FakeResponse(
            b"upload-12345678.png",
            headers={"Content-Type": "text/plain"},
        )
        status, headers, body = self.request(
            "POST",
            self.fetch_path(target),
            headers={
                "x-proxy-token": TOKEN,
                "Content-Type": "multipart/form-data; boundary=test",
            },
            body=b"--test--\r\n",
        )
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("cache-control"), "no-store")
        self.assertEqual(body, b"upload-12345678.png")
        self.assertEqual(len(self.opener.calls), 1)
        request = self.opener.calls[0]["request"]
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(request.full_url, target)
        self.assertEqual(request.data, b"--test--\r\n")
        self.assertEqual(
            request_header(request, "Content-Type"),
            "multipart/form-data; boundary=test",
        )

    def test_rejects_oversized_and_invalid_request_bodies(self) -> None:
        proxy.MAX_REQUEST_BYTES = 8
        target = "https://m.reklama5.mk/PlaceAd/apiUploadFiles"

        status, _, body = self.request(
            "POST",
            self.fetch_path(target),
            headers={"x-proxy-token": TOKEN, "Content-Type": "image/png"},
            body=b"x" * 9,
        )
        self.assertEqual(status, 413)
        self.assertEqual(self.decode_json(body), {"error": "request_too_large"})

        status, _, body = self.request(
            "POST",
            self.fetch_path(target),
            headers={
                "x-proxy-token": TOKEN,
                "Content-Type": "image/png",
                "Content-Length": "not-a-number",
            },
            body=b"",
        )
        self.assertEqual(status, 400)
        self.assertEqual(self.decode_json(body), {"error": "invalid_content_length"})
        self.assertEqual(self.opener.calls, [])

    def test_rejects_oversized_and_decoded_oversized_responses(self) -> None:
        proxy.MAX_RESPONSE_BYTES = 16
        target = "https://reklama5.mk/apiWeb/Login"

        self.opener.response = FakeResponse(
            b"x" * 17,
            headers={"Content-Type": "application/json"},
        )
        status, _, body = self.request(
            "GET",
            self.fetch_path(target),
            headers={"x-proxy-token": TOKEN},
        )
        self.assertEqual(status, 502)
        self.assertEqual(self.decode_json(body), {"error": "upstream_response_too_large"})

        self.opener.response = FakeResponse(
            b"x" * 16,
            headers={"Content-Type": "application/json"},
        )
        status, _, body = self.request(
            "GET",
            self.fetch_path(target),
            headers={"x-proxy-token": TOKEN},
        )
        self.assertEqual(status, 200)
        self.assertEqual(body, b"x" * 16)

        proxy.MAX_RESPONSE_BYTES = 64
        compressed = gzip.compress(b"a" * 200)
        self.assertLessEqual(len(compressed), 64)
        self.opener.response = FakeResponse(
            compressed,
            headers={
                "Content-Type": "application/json",
                "Content-Encoding": "gzip",
            },
        )
        status, _, body = self.request(
            "GET",
            self.fetch_path(target),
            headers={"x-proxy-token": TOKEN},
        )
        self.assertEqual(status, 502)
        self.assertEqual(self.decode_json(body), {"error": "upstream_response_too_large"})

    def test_upstream_http_error_is_returned_without_leaking_proxy_token(self) -> None:
        target = "https://reklama5.mk/apiWeb/Login"
        self.opener.error = urllib.error.HTTPError(
            target,
            401,
            "Unauthorized",
            FakeHeaders({"Content-Type": "application/json"}),
            io.BytesIO(b'{"status":false,"errorCode":2}'),
        )
        status, _, body = self.request(
            "POST",
            self.fetch_path(target),
            headers={"x-proxy-token": TOKEN, "Content-Type": "application/x-www-form-urlencoded"},
            body=b"email=a%40b.c",
        )
        self.assertEqual(status, 401)
        self.assertEqual(self.decode_json(body), {"status": False, "errorCode": 2})
        self.assertNotIn(TOKEN.encode("utf-8"), body)


class RedirectTests(unittest.TestCase):
    def test_no_redirect_handler_does_not_follow_upstream_redirects(self) -> None:
        hits: list[str] = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802
                hits.append(self.path)
                if self.path == "/redirect":
                    self.send_response(302)
                    self.send_header("Location", "/target")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("Content-Length", "2")
                self.end_headers()
                self.wfile.write(b"ok")

            def log_message(self, fmt: str, *args) -> None:  # noqa: ANN002
                return

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(
            target=lambda: server.serve_forever(poll_interval=0.05),
            daemon=True,
        )
        thread.start()
        try:
            port = int(server.server_address[1])
            opener = urllib.request.build_opener(proxy.NoRedirectHandler())
            with self.assertRaises(urllib.error.HTTPError) as context:
                opener.open(f"http://127.0.0.1:{port}/redirect", timeout=3)
            self.assertEqual(context.exception.code, 302)
            context.exception.close()
            self.assertEqual(hits, ["/redirect"])
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
