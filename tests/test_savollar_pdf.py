"""O'qituvchi "faqat kalit" testiga savollar PDF'ini yuklaydi; o'quvchi test kodi bilan kirib, savollarni ko'rib ishlaydi."""

import base64
import io

from test_api import as_user, client, create_test, register_teacher, reset_database


def _pdf(pages: int = 2) -> str:
    from PIL import Image

    images = [Image.new("RGB", (595, 842), "white") for _ in range(pages)]
    buffer = io.BytesIO()
    images[0].save(buffer, format="PDF", save_all=True, append_images=images[1:])
    return "data:application/pdf;base64," + base64.b64encode(buffer.getvalue()).decode()


def test_savollar_pdf_yuklanadi_va_oquvchi_test_kodi_bilan_koradi():
    reset_database()
    register_teacher()
    created = create_test()
    base = f"/api/teacher/tests/{created['id']}/questions-pdf"

    # Noto'g'ri fayl va begona o'qituvchi
    assert client.put(base, json={"file_name": "a.png", "data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="},
                      headers=as_user(555)).status_code == 422
    register_teacher(556, "Boshqa", "Ustoz")
    assert client.put(base, json={"file_name": "s.pdf", "data": _pdf()}, headers=as_user(556)).status_code == 404

    uploaded = client.put(base, json={"file_name": "savollar.pdf", "data": _pdf(2)}, headers=as_user(555))
    assert uploaded.status_code == 200, uploaded.text
    assert uploaded.json()["questions_pdf"] == {"pages": 2, "file_name": "savollar.pdf"}
    detail = client.get(f"/api/teacher/tests/{created['id']}", headers=as_user(555)).json()
    assert detail["questions_pdf"]["pages"] == 2
    assert client.get(f"{base}/1", headers=as_user(555)).json()["image"].startswith("data:image/jpeg;base64,")

    # O'quvchi kod bilan boshlaydi — sahifalar soni keladi, rasmlarini faqat o'zi oladi
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901)).json()
    assert started["mode"] == "key" and started["pdf_pages"] == 2
    page_url = f"/api/attempts/{started['attempt_id']}/questions-pdf"
    assert client.get(f"{page_url}/2", headers=as_user(901)).json()["image"].startswith("data:image/jpeg")
    assert client.get(f"{page_url}/3", headers=as_user(901)).status_code == 404
    assert client.get(f"{page_url}/1", headers=as_user(902)).status_code == 404

    # Yakunlagach — sahifalar endi berilmaydi
    finished = client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}},
                           headers=as_user(901))
    assert finished.status_code == 200, finished.text
    assert client.get(f"{page_url}/1", headers=as_user(901)).status_code == 404

    # O'chirish
    assert client.delete(base, headers=as_user(555)).json() == {"questions_pdf": None}
    other = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(903)).json()
    assert other["pdf_pages"] == 0

    # To'liq (savollari ilovada) testga PDF yuklanmaydi
    full = create_test(mode="full", key_questions=[], questions=[
        {"text": "2+2", "a": "3", "b": "4", "c": "5", "d": "6", "correct": "B"}])
    assert client.put(f"/api/teacher/tests/{full['id']}/questions-pdf", json={"file_name": "s.pdf", "data": _pdf()},
                      headers=as_user(555)).status_code == 400
