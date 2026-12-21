# Servidor local para el entrenamiento: sirve las fotos de LSC70 y
# guarda archivos (puntos detectados y el modelo) en carpetas fijas.
import http.server, functools, sys, os, re
ROOT, CACHE, MODEL = sys.argv[1], sys.argv[2], sys.argv[3]
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS')
        super().end_headers()
    def do_OPTIONS(self):
        self.send_response(204); self.end_headers()
    def do_PUT(self):
        m = re.fullmatch(r'/(cache|model)/([A-Za-z0-9_.-]+)', self.path)
        if not m: self.send_response(400); self.end_headers(); return
        folder = CACHE if m.group(1) == 'cache' else MODEL
        os.makedirs(folder, exist_ok=True)
        data = self.rfile.read(int(self.headers['Content-Length']))
        with open(os.path.join(folder, m.group(2)), 'wb') as f: f.write(data)
        self.send_response(200); self.end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', 8001), functools.partial(H, directory=ROOT)).serve_forever()
