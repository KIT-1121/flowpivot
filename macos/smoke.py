import http.server
import pathlib
import subprocess
import sys
import tempfile
import threading


class Upstream(http.server.BaseHTTPRequestHandler):
    def do_CONNECT(self):
        if self.path != "zpn-mac-smoke.invalid:80":
            self.send_error(400)
            return
        self.send_response(200)
        self.end_headers()
        request = self.rfile.readline()
        if not request.startswith(b"GET /proxy-proof "):
            return
        while self.rfile.readline().strip():
            pass
        self.wfile.write(
            b"HTTP/1.1 200 OK\r\nContent-Length: 12\r\nConnection: close\r\n\r\nzpn-proxied\n"
        )

    def do_GET(self):
        if self.path != "http://zpn-mac-smoke.invalid/proxy-proof":
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Length", "12")
        self.end_headers()
        self.wfile.write(b"zpn-proxied\n")


def main():
    app = pathlib.Path(sys.argv[1])
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Upstream) as upstream:
        threading.Thread(target=upstream.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory() as scratch:
            yaml = pathlib.Path(scratch) / "subscription.yaml"
            yaml.write_text(
                "proxies:\n"
                "  - name: Smoke proxy\n"
                "    type: http\n"
                "    server: 127.0.0.1\n"
                f"    port: {upstream.server_port}\n"
                "  - {name: Unsupported, type: unsupported, server: 127.0.0.1, port: 9}\n",
                encoding="utf-8",
            )
            subprocess.run(
                [str(app / "Contents/MacOS/ZPN"), "--self-test", str(yaml),
                 "http://zpn-mac-smoke.invalid/proxy-proof"],
                check=True,
                timeout=35,
            )
        upstream.shutdown()


if __name__ == "__main__":
    main()
