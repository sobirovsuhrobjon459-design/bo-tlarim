"""Video/audio topshiriq: o'quvchi qancha ko'rgani hisoblanadi, savolsiz bo'lsa «Ko'rdim» kamida 80% dan keyin."""

from test_assignments import _setup
from test_api import as_user, client


def test_video_korish_vaqti_va_kordim_sharti():
    cid, pupil = _setup()
    created = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "video", "title": "Podkast", "video_url": "https://youtu.be/dQw4w9WgXcQ"})
    assert created.status_code == 200, created.text
    aid = created.json()["id"]

    view = client.get(f"/api/pupil/assignments/{aid}", headers=pupil).json()
    assert view["watch"] is None and view["watch_required"] == 80

    # Uzunligi bilinmagan bo'lsa ham vaqt yig'iladi; bitta yuborishda 10 daqiqadan ortiq bo'lmaydi
    assert client.post(f"/api/pupil/assignments/{aid}/watch", headers=pupil, json={"seconds": 601}).status_code == 422
    watched = client.post(f"/api/pupil/assignments/{aid}/watch", headers=pupil, json={"seconds": 30, "duration": 200})
    assert watched.status_code == 200, watched.text
    assert watched.json()["watch"] == {**watched.json()["watch"], "seconds": 30, "duration": 200, "percent": 15}

    # 15% ko'rilgan — «Ko'rdim» qabul qilinmaydi va topshirilgan hisoblanmaydi
    early = client.post(f"/api/pupil/assignments/{aid}/submit", headers=pupil, json={"text": "", "answers": []})
    assert early.status_code == 422 and "15%" in early.json()["detail"]
    teacher = client.get(f"/api/assignments/{aid}", headers=as_user(702)).json()
    vali = teacher["students"][0]
    assert not vali["submitted"] and vali["watch"]["seconds"] == 30 and vali["watch"]["percent"] == 15

    client.post(f"/api/pupil/assignments/{aid}/watch", headers=pupil, json={"seconds": 140})
    done = client.post(f"/api/pupil/assignments/{aid}/submit", headers=pupil, json={"text": "", "answers": []})
    assert done.status_code == 200, done.text
    assert done.json()["mine"] is not None and done.json()["watch"]["percent"] == 85
    assert client.get(f"/api/assignments/{aid}", headers=as_user(702)).json()["students"][0]["submitted"]


def test_korish_vaqti_faqat_video_va_audio_uchun():
    cid, pupil = _setup()
    task = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "title": "Insho", "body": "Yozing"}).json()
    assert client.post(f"/api/pupil/assignments/{task['id']}/watch", headers=pupil, json={"seconds": 5}).status_code == 422
    assert client.get(f"/api/assignments/{task['id']}", headers=as_user(702)).json()["students"][0]["watch"] is None
