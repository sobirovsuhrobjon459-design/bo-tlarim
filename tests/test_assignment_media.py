"""Topshiriq fayllari (listening audio, video): Telegram kanalida saqlanadi, imzolangan havola bilan beriladi."""

from test_api import as_user, client, main
from test_assignments import _setup

AUDIO = b"ID3" + bytes(range(256)) * 40


class _Response:
    def __init__(self, status_code=200, data=None):
        self.status_code = status_code
        self._data = data or {}
        self.text = str(self._data)

    def json(self):
        return self._data


class _Stream:
    status_code = 200

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def iter_bytes(self, _size):
        yield AUDIO[:1000]
        yield AUDIO[1000:]


def _fake_telegram(monkeypatch, tmp_path):
    sent = []

    def post(url, data=None, files=None, timeout=None):
        sent.append((url, data, files["document"][0], files["document"][1].read()))
        return _Response(data={"ok": True, "result": {"document": {"file_id": "FILE-1"}}})

    downloads = []
    monkeypatch.setattr(main, "BOT_TOKEN", "TEST")
    monkeypatch.setattr(main, "MEDIA_CHAT_ID", "-100500")
    monkeypatch.setattr(main, "MEDIA_CACHE_DIR", tmp_path)
    monkeypatch.setattr(main.httpx, "post", post)
    monkeypatch.setattr(main.httpx, "get", lambda url, params=None, timeout=None: _Response(
        data={"ok": True, "result": {"file_path": "documents/file_1.mp3"}}))
    monkeypatch.setattr(main.httpx, "stream", lambda method, url, timeout=None: downloads.append(url) or _Stream())
    return sent, downloads


def test_listening_audio_yuklanadi_va_oquvchiga_beriladi(monkeypatch, tmp_path):
    cid, pupil = _setup()
    sent, downloads = _fake_telegram(monkeypatch, tmp_path)

    # Fayl turi va hajmi tekshiriladi
    bad = client.post("/api/assignment-media", params={"kind": "audio", "name": "unit1.exe"}, content=b"x", headers=as_user(702))
    assert bad.status_code == 415, bad.text
    monkeypatch.setattr(main, "MEDIA_MAX_BYTES", 100)
    big = client.post("/api/assignment-media", params={"kind": "audio", "name": "unit1.mp3"}, content=AUDIO, headers=as_user(702))
    assert big.status_code == 413, big.text
    monkeypatch.setattr(main, "MEDIA_MAX_BYTES", 20 * 1024 * 1024)
    assert not sent

    uploaded = client.post("/api/assignment-media", params={"kind": "audio", "name": "unit1.mp3"}, content=AUDIO,
                           headers=as_user(702))
    assert uploaded.status_code == 200, uploaded.text
    assert sent[0][1]["chat_id"] == "-100500" and sent[0][2] == "unit1.mp3" and sent[0][3] == AUDIO
    token = uploaded.json()["token"]

    # Boshqa odamning tokeni va audiosiz listening qabul qilinmaydi
    payload = {"kind": "listening", "title": "Listening 1", "questions": [{"text": "Who?", "accept": ["Tom"]}]}
    assert client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json=payload).status_code == 422
    stolen = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701),
                         json={**payload, "subject": "Matematika", "media_token": token})
    assert stolen.status_code == 422, stolen.text
    created = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={**payload, "media_token": token})
    assert created.status_code == 200, created.text
    assert created.json()["media"]["name"] == "unit1.mp3" and created.json()["media"]["size"] == len(AUDIO)

    view = client.get(f"/api/pupil/assignments/{created.json()['id']}", headers=pupil).json()
    url = view["media"]["url"]
    played = client.get(url)
    assert played.status_code == 200 and played.content == AUDIO
    assert played.headers["content-type"].startswith("audio/mpeg")
    # iPhone pleeri qismlab so'raydi (Range); ikkinchi marta Telegram'dan qayta olinmaydi — keshdan
    part = client.get(url, headers={"Range": "bytes=0-99"})
    assert part.status_code == 206 and part.content == AUDIO[:100]
    assert len(downloads) == 1

    # Imzosiz yoki buzilgan havola ishlamaydi
    assert client.get(f"/api/media/{created.json()['id']}").status_code == 404
    assert client.get(url[:-2] + "00").status_code == 404

    done = client.post(f"/api/pupil/assignments/{created.json()['id']}/submit", headers=pupil, json={"answers": ["tom"]}).json()
    assert done["mine"]["score"] == 1


def test_video_fayl_yoki_havola(monkeypatch, tmp_path):
    cid, _pupil = _setup()
    _fake_telegram(monkeypatch, tmp_path)
    audio = client.post("/api/assignment-media", params={"kind": "audio", "name": "a.mp3"}, content=AUDIO,
                        headers=as_user(702)).json()["token"]
    # Video'ga audio fayl biriktirilmaydi
    wrong = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702),
                        json={"kind": "video", "title": "Clip", "media_token": audio})
    assert wrong.status_code == 422, wrong.text
    video = client.post("/api/assignment-media", params={"kind": "video", "name": "clip.mp4"}, content=AUDIO,
                        headers=as_user(702)).json()["token"]
    created = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702),
                          json={"kind": "video", "title": "Clip", "media_token": video})
    assert created.status_code == 200, created.text
    assert created.json()["media"]["kind"] == "video" and created.json()["video_url"] is None
    # Fayl ham, havola ham bo'lmasa — xato
    empty = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={"kind": "video", "title": "Clip"})
    assert empty.status_code == 422


def _pdf_bytes(pages: int) -> bytes:
    import io

    from reportlab.pdfgen import canvas

    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer)
    for index in range(pages):
        pdf.drawString(72, 720, f"Reading text, page {index + 1}")
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def test_reading_pdf_yoki_rasm(monkeypatch, tmp_path):
    cid, pupil = _setup()
    sent, downloads = _fake_telegram(monkeypatch, tmp_path)
    pdf = _pdf_bytes(2)

    class _PdfStream(_Stream):
        def iter_bytes(self, _size):
            yield pdf

    monkeypatch.setattr(main.httpx, "stream", lambda method, url, timeout=None: downloads.append(url) or _PdfStream())

    # Buzilgan PDF Telegram'ga yuborilmaydi
    broken = client.post("/api/assignment-media", params={"kind": "pdf", "name": "text.pdf"}, content=b"not a pdf",
                         headers=as_user(702))
    assert broken.status_code == 422, broken.text
    assert not sent

    uploaded = client.post("/api/assignment-media", params={"kind": "pdf", "name": "text.pdf"}, content=pdf,
                           headers=as_user(702))
    assert uploaded.status_code == 200, uploaded.text
    assert uploaded.json()["pages"] == 2

    # Reading'da fayl bo'lsa matn shart emas; Listening'ga PDF biriktirilmaydi
    questions = [{"text": "What?", "accept": ["text"]}]
    token = uploaded.json()["token"]
    wrong = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702),
                        json={"kind": "listening", "title": "L", "media_token": token, "questions": questions})
    assert wrong.status_code == 422, wrong.text
    no_text = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702),
                          json={"kind": "reading", "title": "R", "questions": questions})
    assert no_text.status_code == 422
    created = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702),
                          json={"kind": "reading", "title": "R", "media_token": token, "questions": questions})
    assert created.status_code == 200, created.text
    assert created.json()["media"]["kind"] == "pdf" and created.json()["media"]["pages"] == 2

    # O'quvchiga PDF sahifalari JPEG bo'lib beriladi, ikkinchi marta qayta chizilmaydi
    view = client.get(f"/api/pupil/assignments/{created.json()['id']}", headers=pupil).json()
    assert view["media"]["pages"] == 2
    page = client.get(view["media"]["url"] + "&page=2")
    assert page.status_code == 200 and page.headers["content-type"] == "image/jpeg"
    assert page.content[:3] == b"\xff\xd8\xff"
    assert client.get(view["media"]["url"] + "&page=2").content == page.content
    assert client.get(view["media"]["url"] + "&page=3").status_code == 404
    assert len(downloads) == 1

    # Rasm ham bo'ladi
    image = client.post("/api/assignment-media", params={"kind": "image", "name": "page.jpg"}, content=b"\xff\xd8\xff" + AUDIO,
                        headers=as_user(702)).json()["token"]
    with_image = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702),
                             json={"kind": "reading", "title": "R2", "media_token": image, "questions": questions})
    assert with_image.status_code == 200, with_image.text
    assert with_image.json()["media"]["kind"] == "image"
