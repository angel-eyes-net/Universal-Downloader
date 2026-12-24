#!/usr/bin/env python3
"""Universal Downloader helper: serves the page and runs yt-dlp for it.

    pip install -U "yt-dlp[default]"
    python server.py

Everything under /api needs the private key in the printed link, except finished
files, whose addresses contain a random id that only the key holder is given.
"""
import argparse
import hmac
import json
import re
import secrets
import shutil
import socket
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlsplit

import yt_dlp

ROOT = Path(__file__).resolve().parent
KEY_FILE = Path.home() / '.universal-downloader-key'
KEEP_SECONDS = 3600
STATIC = {
    '/': ('index.html', 'text/html; charset=utf-8'),
    '/style.css': ('style.css', 'text/css; charset=utf-8'),
    '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
    '/platforms.js': ('platforms.js', 'text/javascript; charset=utf-8'),
    '/manifest.webmanifest': ('manifest.webmanifest', 'application/manifest+json'),
    '/icons/icon.svg': ('icons/icon.svg', 'image/svg+xml'),
    **{f'/icons/{n}.png': (f'icons/{n}.png', 'image/png')
       for n in ('icon-180', 'icon-192', 'icon-512', 'icon-512-full')},
}
QUALITIES = {'video': {'max', '1080', '720', '480'}, 'audio': {'mp3', 'm4a'}}

jobs = {}
pool = ThreadPoolExecutor(max_workers=3)


def load_key():
    if KEY_FILE.exists() and (key := KEY_FILE.read_text().strip()):
        return key
    key = secrets.token_urlsafe(16)
    KEY_FILE.touch(mode=0o600)
    KEY_FILE.write_text(key)
    return key


def clean_error(err):
    text = re.sub(r'\x1b\[[\d;]*m', '', str(err)).removeprefix('ERROR: ')
    text = text.split('; please report this issue')[0]
    if re.search(r'log ?in|sign in|cookies|private|authentication', text, re.I):
        return ('This link needs you to be signed in. Restart the helper with '
                '--cookies-from-browser and your browser\'s name, such as firefox.')
    return text[:300]


def run_job(job, url, kind, quality, args):
    def on_progress(d):
        job['title'] = d.get('info_dict', {}).get('title') or job['title']
        total = d.get('total_bytes') or d.get('total_bytes_estimate')
        job['state'] = 'downloading'
        job['percent'] = min(100, 100 * d.get('downloaded_bytes', 0) / total) if total else None

    def on_process(d):
        job['state'] = 'processing'

    options = {
        'paths': {'home': str(job['dir'])},
        'outtmpl': '%(title).120B [%(id).40B].%(ext)s',
        'noplaylist': True,
        'playlistend': 20,  # keeps multi-video posts, stops whole channels
        'windowsfilenames': True,
        'quiet': True,
        'no_warnings': True,
        'noprogress': True,
        'progress_hooks': [on_progress],
        'postprocessor_hooks': [on_process],
        'js_runtimes': {'deno': {}, 'node': {}},
    }
    if args.cookies_from_browser:
        options['cookiesfrombrowser'] = (args.cookies_from_browser,)
    if kind == 'audio':
        options['format'] = 'bestaudio/best'
        options['postprocessors'] = [{'key': 'FFmpegExtractAudio', 'preferredcodec': quality}]
    else:
        # H.264 and AAC first: they play everywhere, phones included.
        res = 'res' if quality == 'max' else f'res:{quality}'
        options['format_sort'] = [res, 'vcodec:h264', 'acodec:aac']
        options['merge_output_format'] = 'mp4'
    try:
        job['state'] = 'starting'
        with yt_dlp.YoutubeDL(options) as ydl:
            ydl.download([url])
        files = sorted(p for p in job['dir'].iterdir() if p.is_file() and p.suffix not in ('.part', '.ytdl'))
        if not files:
            raise RuntimeError('No video or audio was found at that link.')
        job['files'] = files
        job['state'] = 'done'
    except Exception as err:  # shown to the person who asked
        job['error'] = clean_error(err)
        job['state'] = 'error'
    job['ended'] = time.time()


def sweep():
    while True:
        time.sleep(60)
        for job_id, job in list(jobs.items()):
            if job['ended'] and time.time() - job['ended'] > KEEP_SECONDS:
                shutil.rmtree(job['dir'], ignore_errors=True)
                jobs.pop(job_id, None)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def end_headers(self):
        # Any page may ask, but only with the key. This lets the GitHub Pages copy connect.
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def reply(self, data, status=200):
        self.send_body(json.dumps(data).encode(), 'application/json', status)

    def send_body(self, body, mime, status=200):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store' if mime == 'application/json' else 'no-cache')
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        if hmac.compare_digest(self.headers.get('X-Key', '').encode(), self.server.key.encode()):
            return True
        self.reply({'error': 'Wrong key.'}, 401)
        return False

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Methods', 'GET, POST')
        self.send_header('Access-Control-Allow-Headers', 'X-Key, Content-Type')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in STATIC:
            name, mime = STATIC[path]
            return self.send_body((ROOT / name).read_bytes(), mime)
        if match := re.fullmatch(r'/api/files/([\w-]+)/(\d+)', path):
            return self.send_file(*match.groups())
        if not path.startswith('/api/'):
            return self.reply({'error': 'Not found.'}, 404)
        if not self.allowed():
            return
        if path == '/api/ping':
            return self.reply({'ok': True})
        job = jobs.get(path.removeprefix('/api/jobs/'))
        if not job:
            return self.reply({'error': 'That download has expired.'}, 404)
        self.reply({
            **{k: job[k] for k in ('state', 'title', 'percent', 'error')},
            'files': [{'name': p.name, 'size': p.stat().st_size} for p in job['files']],
        })

    def do_POST(self):
        if urlsplit(self.path).path != '/api/jobs':
            return self.reply({'error': 'Not found.'}, 404)
        if not self.allowed():
            return
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 20_000:
                raise ValueError
            data = json.loads(self.rfile.read(length))
            url, kind, quality = data['url'], data['type'], data['quality']
            parts = urlsplit(url)
            if parts.scheme not in ('http', 'https') or not parts.hostname or quality not in QUALITIES[kind]:
                raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.reply({'error': 'That link or option isn\'t valid.'}, 400)
        job_id = secrets.token_urlsafe(16)
        folder = Path(self.server.tmp) / job_id
        folder.mkdir()
        job = jobs[job_id] = {'state': 'queued', 'title': None, 'percent': None, 'error': None,
                              'files': [], 'dir': folder, 'ended': None}
        pool.submit(run_job, job, url, kind, quality, self.server.args)
        self.reply({'id': job_id}, 201)

    def send_file(self, job_id, index):
        job = jobs.get(job_id)
        if not job or int(index) >= len(job['files']):
            return self.reply({'error': 'That download has expired.'}, 404)
        path = job['files'][int(index)]
        with path.open('rb') as file:
            self.send_response(200)
            self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('Content-Length', str(path.stat().st_size))
            self.send_header('Content-Disposition', f"attachment; filename*=UTF-8''{quote(path.name, safe='')}")
            self.end_headers()
            try:
                shutil.copyfileobj(file, self.wfile, 1 << 20)
            except ConnectionError:
                pass  # the person cancelled


def lan_address():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(('192.0.2.1', 9))  # sends nothing, only picks the outgoing interface
            return s.getsockname()[0]
        except OSError:
            return None


def main():
    parser = argparse.ArgumentParser(description='Helper for the Universal Downloader page.')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--local-only', action='store_true', help='refuse other devices on your network')
    parser.add_argument('--cookies-from-browser', metavar='BROWSER',
                        help='use your sign-ins from this browser, e.g. firefox')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='universal-downloader-', ignore_cleanup_errors=True) as tmp:
        server = ThreadingHTTPServer(('127.0.0.1' if args.local_only else '0.0.0.0', args.port), Handler)
        server.daemon_threads = True
        server.key, server.tmp, server.args = load_key(), tmp, args
        threading.Thread(target=sweep, daemon=True).start()
        print('Universal Downloader is running. Keep this window open.\n')
        print(f'  On this computer:  http://localhost:{args.port}/#key={server.key}')
        if not args.local_only and (ip := lan_address()):
            print(f'  On your phone:     http://{ip}:{args.port}/#key={server.key}')
        print('\nAnyone with the link can use it, so keep it private. Press Ctrl+C to stop.', flush=True)
        if not shutil.which('ffmpeg'):
            print('\nffmpeg is missing. Install it for audio and for quality above 720p.', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print('\nStopped.')
        pool.shutdown(wait=False, cancel_futures=True)


if __name__ == '__main__':
    main()
