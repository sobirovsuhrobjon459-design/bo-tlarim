"""Tezlik: katta js/css oldindan siqiladi, sekin so'rovlar o'lchanadi, yetishmagan indekslar yaratiladi."""

import gzip

from test_api import as_user, client, main, reset_database


def test_tezlik_app_js_oldindan_siqiladi():
    version = main._asset_version()
    raw = (main.FRONTEND_DIR / "js" / "app.js").read_bytes()

    first = client.get(f"/js/app.js?v={version}", headers={"Accept-Encoding": "gzip"})
    assert first.status_code == 200
    assert first.headers["content-encoding"] == "gzip"
    assert first.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert first.headers["content-type"].startswith("application/javascript")
    assert first.content == raw  # httpx o'zi ochadi
    etag = first.headers["etag"]

    # Ikkinchi marta qayta siqilmaydi — o'sha keshdan
    middleware = next(m for m in _middlewares() if isinstance(m, main.PrecompressedAssets))
    cached = middleware._cache["/js/app.js"]
    again = client.get(f"/js/app.js?v={version}", headers={"Accept-Encoding": "gzip"})
    assert again.headers["etag"] == etag and middleware._cache["/js/app.js"] is cached
    assert gzip.decompress(cached[1]) == raw

    not_modified = client.get(f"/js/app.js?v={version}", headers={"Accept-Encoding": "gzip", "If-None-Match": etag})
    assert not_modified.status_code == 304

    # gzip'siz so'rov — oddiy fayl
    plain = client.get(f"/css/style.css?v={version}", headers={"Accept-Encoding": "identity"})
    assert plain.status_code == 200 and "content-encoding" not in plain.headers


def _middlewares():
    app = client.app.middleware_stack
    while app is not None:
        yield app
        app = getattr(app, "app", None)


def test_tezlik_server_timing_va_admin_hisoboti():
    reset_database()
    response = client.get("/api/health?db=1")
    assert response.status_code == 200
    body = response.json()
    assert len(body["db_ms"]) == 3
    assert "server-timing" in response.headers

    me = client.get("/api/me", headers=as_user(777))
    assert "sql" in me.headers["server-timing"]

    assert client.get("/api/admin/slow", headers=as_user(777)).status_code == 403
    report = client.get("/api/admin/slow", headers=as_user(4242))
    assert report.status_code == 200, report.text
    routes = {row["route"]: row for row in report.json()["routes"]}
    assert "GET /api/me" in routes and routes["GET /api/me"]["avg_sql"] > 0


def test_tezlik_yetishmagan_indeks_yaratiladi(tmp_path):
    from sqlalchemy import create_engine, inspect, text

    target = create_engine("sqlite:///" + (tmp_path / "eski.db").as_posix())
    main.Base.metadata.create_all(target)
    with target.begin() as connection:  # eski baza: ustun bor, indeksi yo'q
        connection.execute(text("DROP INDEX ix_credit_purchases_user_id"))

    def names():
        return {item["name"] for item in inspect(target).get_indexes("credit_purchases")}

    assert "ix_credit_purchases_user_id" not in names()
    main._create_missing_indexes(target)
    assert "ix_credit_purchases_user_id" in names()
    main._create_missing_indexes(target)  # qayta ishga tushsa ham xato yo'q
    target.dispose()
