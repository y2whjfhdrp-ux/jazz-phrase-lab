# POC-06 確認ページ用のサーバー（PC用）
#   python serve.py         → https://（PCのIP）:8443/  （iPadで「安全な接続ではありません」と出たら「詳細を表示」→「このWebサイトを閲覧」）
#   python serve.py http    → http://（PCのIP）:8016/
# Windowsで .js の種類が正しく伝わらないことがあるため、ここで指定している。
import http.server, ssl, sys, os, socket
os.chdir(os.path.dirname(os.path.abspath(__file__)))
H = http.server.SimpleHTTPRequestHandler
H.extensions_map.update({'.js': 'text/javascript', '.mjs': 'text/javascript', '.mp3': 'audio/mpeg', '.json': 'application/json', '.musicxml': 'application/xml'})
class NoCache(H):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
use_http = len(sys.argv) > 1 and sys.argv[1] == 'http'
port = 8016 if use_http else 8443
httpd = http.server.ThreadingHTTPServer(('0.0.0.0', port), NoCache)
if not use_http:
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain('cert/cert.pem', 'cert/key.pem')
    httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
ip = '（PCのIPアドレス）'
try:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(('10.255.255.255', 1)); ip = s.getsockname()[0]; s.close()
except Exception:
    pass
scheme = 'http' if use_http else 'https'
print(f'PC:   {scheme}://localhost:{port}/')
print(f'iPad: {scheme}://{ip}:{port}/  （IPが違う場合は ipconfig で確認）')
print('止めるときは Ctrl+C')
httpd.serve_forever()
