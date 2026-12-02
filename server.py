"""Local stand for "Шахматы взглядом": serves dist/ on 127.0.0.1 with correct MIME types."""
import http.server, socket, sys, threading, webbrowser, functools, pathlib

ROOT = pathlib.Path(__file__).resolve().parent / 'site'
TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
         '.json': 'application/json', '.task': 'application/octet-stream', '.bin': 'application/octet-stream',
         '.css': 'text/css', '.html': 'text/html; charset=utf-8'}

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *args):
        pass

def free_port(start=8765):
    for port in range(start, start + 20):
        with socket.socket() as s:
            if s.connect_ex(('127.0.0.1', port)) != 0:
                return port
    sys.exit('Нет свободного порта 8765–8784.')

if __name__ == '__main__':
    port = free_port()
    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(Handler, directory=str(ROOT)))
    url = f'http://localhost:{port}/?play=gaze'
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    print(f'Игра открыта в браузере: {url}\nНе закрывайте это окно, пока играете. Остановить: Ctrl+C.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
