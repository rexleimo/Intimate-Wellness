"""Serve built application assets only through Playwright request interception."""
import mimetypes
from urllib.parse import unquote, urlsplit


def route_offline_assets(context, root):
    def local_response(route):
        path = unquote(urlsplit(route.request.url).path).lstrip('/') or 'index.html'
        directory = root / ('public' if path.startswith('models/') else 'dist')
        target = (directory / path).resolve()
        if not target.is_relative_to(directory.resolve()) or not target.is_file():
            route.fulfill(status=404, body='Offline asset unavailable')
            return
        mime = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm'}.get(
            target.suffix, mimetypes.guess_type(target.name)[0] or 'application/octet-stream')
        route.fulfill(status=200, content_type=mime, body=target.read_bytes())
    context.route('http://pelvic-offline.test/**', local_response)
