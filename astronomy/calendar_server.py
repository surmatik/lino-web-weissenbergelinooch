"""Loopback-only calendar for the interactive view, with a limited in-memory cache."""
import json
import re
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from datetime import date
from sky import calculate, bounds, ephem

profile = json.loads(Path('/input/profile.json').read_text())

@lru_cache(maxsize=128)
def calendar(day):
    start, end = bounds(day)
    return json.dumps(dict(date=str(day), start=start, end=end,
                           sun=calculate(profile, day, ephem.Sun),
                           moon=calculate(profile, day, ephem.Moon)), separators=(',', ':')).encode()

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if not re.fullmatch(r'/20[0-9]{2}-[0-9]{2}-[0-9]{2}', self.path):
            return self.send_error(404)
        try:
            day = date.fromisoformat(self.path[1:])
        except ValueError:
            return self.send_error(400)
        data = calendar(day)
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

if __name__ == '__main__':
    HTTPServer(('127.0.0.1',13006), Handler).serve_forever()
