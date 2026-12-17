#!/usr/bin/env python3
"""Sekai OCR: reads the Japanese text in a cropped manga speech bubble with manga-ocr
(github.com/kha-white/manga-ocr, model kha-white/manga-ocr-base, Apache-2.0).

Listens on 127.0.0.1 only; Sekai (and friends' copies) call it from the same machine.
  GET  /health -> {"ready": bool, "error": str|null}
  POST /ocr    (image bytes) -> {"text": "..."}
  POST /translate {"text": "..."} -> {"text": "..."}   Japanese to English, offline (Argos Translate), if installed
Installed and started by deploy/ocr.sh as the sekai-ocr service.
"""
import io
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("SEKAI_OCR_PORT", "7331"))
MAX_BYTES = 8 * 1024 * 1024
state = {"ready": False, "error": None, "translate": False}
model = None
lock = threading.Lock()


def load():
    global model
    try:
        import torch
        torch.set_num_threads(int(os.environ.get("SEKAI_OCR_THREADS", "2")))
        from manga_ocr import MangaOcr
        model = MangaOcr()  # downloads the model (about 450 MB) the first time
        state["ready"] = True
    except Exception as error:  # shown in Sekai's settings
        state["error"] = f"{type(error).__name__}: {error}"
    try:
        import argostranslate.translate
        langs = {l.code: l for l in argostranslate.translate.get_installed_languages()}
        if "ja" in langs and "en" in langs and langs["ja"].get_translation(langs["en"]):
            state["translate"] = True
    except Exception:
        pass


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, state)
        else:
            self.reply(404, {"error": "Not found"})

    def do_POST(self):
        if self.path == "/translate":
            self.translate()
            return
        if self.path != "/ocr":
            self.reply(404, {"error": "Not found"})
            return
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > MAX_BYTES:
            self.reply(413, {"error": "Send an image under 8 MB."})
            return
        body = self.rfile.read(size)
        if not state["ready"]:
            self.reply(503, {"error": state["error"] or "Text reading is still starting (the first start downloads its model). Try again in a minute."})
            return
        try:
            from PIL import Image
            image = Image.open(io.BytesIO(body)).convert("RGB")
            with lock:
                text = model(image)
            self.reply(200, {"text": text})
        except Exception as error:
            self.reply(400, {"error": f"Couldn't read that image ({type(error).__name__})."})

    def translate(self):
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > 64 * 1024:
            self.reply(413, {"error": "Send some text."})
            return
        if not state["translate"]:
            self.reply(503, {"error": "Offline translation isn't installed. Run: sudo bash /opt/sekai/deploy/ocr.sh"})
            return
        try:
            text = json.loads(self.rfile.read(size)).get("text", "")
            import argostranslate.translate
            with lock:
                out = argostranslate.translate.translate(text, "ja", "en")
            self.reply(200, {"text": out})
        except Exception as error:
            self.reply(400, {"error": f"Couldn't translate that ({type(error).__name__})."})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    threading.Thread(target=load, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
