"""FastAPI uygulaması. Çalıştırma: uv run uvicorn lepusposta.ana:app --port 8055"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import ayar, db, moduller
from .api import duzen, giris, gorevler, hesaplar, kisiler, kurulum, mobil, posta, profil, yonetim, yz
from .api import moduller as moduller_api


@asynccontextmanager
async def omur(app: FastAPI):
    db.goc()
    moduller.acilista_goc()
    kurulum.acilista_duyur()
    yield
    db.kapat()


app = FastAPI(title="LepusPosta", version="1.0.0", lifespan=omur, docs_url="/api/belgeler", openapi_url="/api/openapi.json")


@app.middleware("http")
async def csrf(request: Request, call_next):
    # Durum değiştiren her API isteği özel başlık taşımalı: başka siteden form/fetch bunu gönderemez (CORS kapalı).
    if request.url.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
        if request.headers.get("x-lp") != "1":
            return JSONResponse({"hata": "Geçersiz istek (X-LP başlığı yok)"}, status_code=403)
    yanit = await call_next(request)
    if request.url.path.startswith("/api/"):
        yanit.headers["Cache-Control"] = "no-store"
    return yanit


@app.exception_handler(StarletteHTTPException)
async def http_hatasi(request: Request, e: StarletteHTTPException):
    return JSONResponse({"hata": e.detail}, status_code=e.status_code)


@app.exception_handler(RequestValidationError)
async def dogrulama_hatasi(request: Request, e: RequestValidationError):
    alanlar = ", ".join(".".join(str(x) for x in h["loc"][1:]) for h in e.errors())
    return JSONResponse({"hata": f"Eksik ya da geçersiz alan: {alanlar}", "ayrinti": e.errors()}, status_code=422)


for modul in (kurulum, giris, mobil, hesaplar, posta, duzen, kisiler, profil, yonetim, yz, gorevler, moduller_api):
    app.include_router(modul.r)

# Ayrı kurulan ek modüllerin uçları (/api/m/<ad>); lisansı olmayan modülün uçları 404 döner
moduller.baglan(app)


@app.get("/api/durum", include_in_schema=False)
def durum():
    """Sağlık denetimi (oturumsuz): veritabanına ulaşılıyor mu."""
    db.tek("SELECT 1 AS ok")
    return {"tamam": True, "surum": app.version}


# Derlenmiş React ön yüzü (frontend/dist) varsa aynı porttan sunulur
if (ayar.FRONTEND_DIST / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=ayar.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{yol:path}", include_in_schema=False)
    def spa(yol: str):
        if yol.startswith("api/"):
            return JSONResponse({"hata": "Bulunamadı"}, status_code=404)
        dosya = (ayar.FRONTEND_DIST / yol).resolve()
        if yol and dosya.is_file() and ayar.FRONTEND_DIST.resolve() in dosya.parents:
            return FileResponse(dosya)
        # index.html önbelleğe alınmasın: yeni sürüm yayınlanınca tarayıcı yeni dosyaları alsın
        return FileResponse(ayar.FRONTEND_DIST / "index.html", headers={"Cache-Control": "no-cache"})
