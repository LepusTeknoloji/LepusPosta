"""Yapay zekâ sağlayıcıları: kullanıcı kendi anahtarını ve sağlayıcısını seçer.
Claude resmi `anthropic` SDK'sıyla; ChatGPT, DeepSeek, Gemini ve OpenRouter resmi `openai` SDK'sıyla
(hepsi OpenAI uyumlu sohbet arayüzü sunar) çağrılır. Ajan döngüsü bizde: onay ve izin denetimi gerekir.

Ortak arayüz: Konusma(ayar, sistem, araclar).kullanici(metin) → adim() → Yanit(metin, cagrilar)
→ arac_sonuclari([...]) → adim() ...  Kullanım (token) her adımda toplanır."""
import json
import time
from dataclasses import dataclass, field

from .. import db, guvenlik
from . import istek_kaydi

# ABD doları / 1M token (girdi, çıktı). Claude fiyatları Anthropic'in liste fiyatıdır; diğerleri yaklaşıktır.
# Listede olmayan model için tutar 0 yazılır, token sayıları yine tutulur.
FIYAT = {
    "claude-haiku-5-5": (0.10, 0.50), "claude-sonnet-5-5": (2.00, 10.00), "claude-opus-5-5": (4.00, 20.00),
    "gpt-4.1-mini": (0.40, 1.60), "gpt-4.1": (2.00, 8.00),
    "deepseek-chat": (0.27, 1.10), "deepseek-reasoner": (0.55, 2.19),
    "gemini-2.5-flash": (0.30, 2.50), "gemini-2.5-pro": (1.25, 10.00),
    # Google liste fiyatı, 2026-12-25. 3.6/3.8 Flash 31.12.2026'ya dek yarı fiyat; burada 1.1.2027 fiyatı yazılı
    "gemini-3.1-flash-lite": (0.25, 1.50), "gemini-3.5-flash-lite": (0.30, 2.50), "gemini-3.1-pro-preview": (2.00, 12.00),
    "gemini-3.6-flash": (1.50, 7.50), "gemini-3.8-flash": (1.50, 7.50),
}
ADRES = {
    "openai": None,
    "deepseek": "https://api.deepseek.com",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/",
    "openrouter": "https://openrouter.ai/api/v1",
}


class YZHatasi(Exception):
    """Kullanıcıya gösterilebilir yapay zekâ hatası."""


def tutar(model: str, girdi: int, cikti: int) -> float:
    f = FIYAT.get(model.removeprefix("anthropic/").removeprefix("openai/").removeprefix("google/"))
    return (girdi * f[0] + cikti * f[1]) / 1_000_000 if f else 0.0


def ayar_al(kid: int) -> dict:
    """Kullanıcının çözülmüş yapay zekâ ayarı; bağlı değilse YZHatasi."""
    a = db.tek("SELECT * FROM ai_ayarlari WHERE kullanici_id=%s", (kid,))
    if not a or not a["anahtar_enc"]:
        raise YZHatasi("Yapay zekâ bağlı değil: Profil › Yapay zekâ ekranından sağlayıcınızı ve anahtarınızı girin.")
    return {"kid": kid, "saglayici": a["saglayici"], "model": a["model"], "anahtar": guvenlik.coz(a["anahtar_enc"]),
            "aylik_sinir": float(a["aylik_sinir"]), "maske": a["maske"]}


def bu_ay_harcama(kid: int) -> float:
    r = db.tek("SELECT coalesce(sum(tutar_usd),0) AS t FROM ai_kullanim WHERE kullanici_id=%s "
               "AND zaman >= date_trunc('month', now())", (kid,))
    return float(r["t"])


def sinir_denetle(ayar: dict):
    if ayar["aylik_sinir"] > 0 and bu_ay_harcama(ayar["kid"]) >= ayar["aylik_sinir"]:
        raise YZHatasi(f"Bu ayki yapay zekâ harcama sınırınıza (${ayar['aylik_sinir']:.2f}) ulaşıldı. "
                       "Profil › Yapay zekâ ekranından artırabilirsiniz.")


def kullanim_yaz(ayar: dict, is_turu: str, girdi: int, cikti: int, ajan_id: int | None = None) -> float:
    t = tutar(ayar["model"], girdi, cikti)
    db.calistir("INSERT INTO ai_kullanim (kullanici_id, is_turu, giris_token, cikis_token, tutar_usd, saglayici, model, "
                "ajan_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)",
                (ayar["kid"], is_turu, girdi, cikti, t, ayar["saglayici"], ayar["model"], ajan_id))
    return t


@dataclass
class Arac:
    ad: str
    aciklama: str
    parametreler: dict          # JSON Schema (object)


@dataclass
class Cagri:
    id: str
    ad: str
    girdi: dict


@dataclass
class Yanit:
    metin: str
    cagrilar: list[Cagri] = field(default_factory=list)
    bitti: bool = True


class Konusma:
    """Sağlayıcıdan bağımsız çok adımlı konuşma. Alt sınıflar geçmişi kendi biçiminde tutar."""

    def __init__(self, ayar: dict, sistem: str, araclar: list[Arac] = (), en_cok_token: int = 8000):
        self.ayar, self.sistem, self.araclar, self.en_cok = ayar, sistem, list(araclar), en_cok_token
        self.girdi = self.cikti = 0
        self.mesajlar: list[dict] = []
        # İstek kaydı için; çağıran doldurur. Ek modüller doldurmazsa "modul" görünür
        self.is_turu, self.ajan_id, self.calisma_id, self.adim_no = "modul", None, None, 0

    def kullanici(self, metin: str): ...
    def arac_sonuclari(self, sonuclar: list[tuple[str, str, bool]]): ...   # (çağrı id, sonuç metni, hata mı)
    def _istek(self) -> Yanit: ...

    def adim(self) -> Yanit:
        """Sağlayıcıya bir istek; sonucu ne olursa olsun istek kaydına düşer."""
        self.adim_no += 1
        yapi = istek_kaydi.yapi(self.sistem, self.mesajlar, [a.ad for a in self.araclar])
        g, c, bas = self.girdi, self.cikti, time.monotonic()
        hata = durum = ham = None
        try:
            return self._istek()
        except Exception as e:
            hata = str(e)[:1000] if isinstance(e, YZHatasi) else type(e).__name__
            durum, ham = istek_kaydi.hata_ayrintisi(e, self.ayar.get("anahtar") or "")
            raise
        finally:
            girdi, cikti = self.girdi - g, self.cikti - c
            istek_kaydi.yaz(self.ayar, is_turu=self.is_turu, adim=self.adim_no, girdi=girdi, cikti=cikti,
                            sure_ms=int((time.monotonic() - bas) * 1000), tutar=tutar(self.ayar["model"], girdi, cikti),
                            hata=hata, http_durum=durum, hata_yaniti=ham, yapi=yapi,
                            ajan_id=self.ajan_id, calisma_id=self.calisma_id)


class ClaudeKonusma(Konusma):
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        import anthropic
        self._a = anthropic
        self.istemci = anthropic.Anthropic(api_key=self.ayar["anahtar"], max_retries=2, timeout=180.0)
        self.mesajlar: list[dict] = []

    def kullanici(self, metin):
        self.mesajlar.append({"role": "user", "content": metin})

    def arac_sonuclari(self, sonuclar):
        # Paralel çağrıların hepsi tek kullanıcı mesajında döner
        self.mesajlar.append({"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": i, "content": s, **({"is_error": True} if h else {})}
            for i, s, h in sonuclar]})

    def _istek(self):
        a = self._a
        istek = {"model": self.ayar["model"], "max_tokens": self.en_cok, "system": self.sistem,
                 "messages": self.mesajlar, "output_config": {"effort": "low"}}
        if self.araclar:
            istek["tools"] = [{"name": t.ad, "description": t.aciklama, "input_schema": t.parametreler}
                              for t in self.araclar]
        try:
            if self.ayar["model"].startswith("claude-sonnet-5-5"):
                # Güvenlik sınıflandırıcısı reddederse istek sunucu tarafında yedek modelle yeniden çalışır
                y = self.istemci.beta.messages.create(**istek, betas=["server-side-fallback-2026-07-01"],
                                                      fallbacks="default")
            else:
                y = self.istemci.messages.create(**istek)
        except a.AuthenticationError as e:
            raise YZHatasi("Claude anahtarı geçersiz ya da iptal edilmiş.") from e
        except a.PermissionDeniedError as e:
            raise YZHatasi("Claude anahtarının bu modele yetkisi yok.") from e
        except a.NotFoundError as e:
            raise YZHatasi(f"Model bulunamadı: {self.ayar['model']}") from e
        except a.RateLimitError as e:
            raise YZHatasi("Claude istek sınırı aşıldı; biraz sonra yeniden deneyin.") from e
        except a.BadRequestError as e:
            raise YZHatasi(f"Claude isteği kabul etmedi: {e.message}") from e
        except a.APIStatusError as e:
            raise YZHatasi(f"Claude hata verdi ({e.status_code}).") from e
        except a.APIConnectionError as e:
            raise YZHatasi("Claude'a bağlanılamadı.") from e
        self.girdi += y.usage.input_tokens
        self.cikti += y.usage.output_tokens
        if y.stop_reason == "refusal":
            raise YZHatasi("Model bu isteği güvenlik gerekçesiyle yanıtlamadı.")
        # Düşünme blokları dahil yanıt aynen geçmişe eklenir
        self.mesajlar.append({"role": "assistant", "content": y.content})
        metin = "".join(b.text for b in y.content if b.type == "text").strip()
        cagrilar = [Cagri(b.id, b.name, dict(b.input or {})) for b in y.content if b.type == "tool_use"]
        if y.stop_reason == "max_tokens" and not cagrilar:
            metin += "\n\n(yanıt uzunluk sınırında kesildi)"
        return Yanit(metin, cagrilar, bitti=not cagrilar)


class OpenAIKonusma(Konusma):
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        import openai
        self._o = openai
        self.istemci = openai.OpenAI(api_key=self.ayar["anahtar"], base_url=ADRES[self.ayar["saglayici"]],
                                     max_retries=2, timeout=180.0)
        self.mesajlar: list[dict] = [{"role": "system", "content": self.sistem}]

    def kullanici(self, metin):
        self.mesajlar.append({"role": "user", "content": metin})

    def arac_sonuclari(self, sonuclar):
        for i, s, h in sonuclar:
            self.mesajlar.append({"role": "tool", "tool_call_id": i, "content": ("HATA: " if h else "") + s})

    def _istek(self):
        o = self._o
        istek = {"model": self.ayar["model"], "messages": self.mesajlar}
        if self.araclar:
            istek["tools"] = [{"type": "function", "function": {"name": t.ad, "description": t.aciklama,
                                                                "parameters": t.parametreler}} for t in self.araclar]
        ad = {"openai": "ChatGPT", "deepseek": "DeepSeek", "gemini": "Gemini", "openrouter": "OpenRouter"}[self.ayar["saglayici"]]
        try:
            y = self.istemci.chat.completions.create(**istek)
        except o.AuthenticationError as e:
            raise YZHatasi(f"{ad} anahtarı geçersiz.") from e
        except o.NotFoundError as e:
            raise YZHatasi(f"{ad}: model bulunamadı ({self.ayar['model']}).") from e
        except o.RateLimitError as e:
            raise YZHatasi(f"{ad} istek sınırı ya da bakiye yetersiz.") from e
        except o.APIStatusError as e:
            raise YZHatasi(f"{ad} hata verdi ({e.status_code}).") from e
        except o.APIConnectionError as e:
            raise YZHatasi(f"{ad} sunucusuna bağlanılamadı.") from e
        if y.usage:
            self.girdi += y.usage.prompt_tokens or 0
            self.cikti += y.usage.completion_tokens or 0
        m = y.choices[0].message
        kayit = {"role": "assistant", "content": m.content or ""}
        cagrilar = []
        if m.tool_calls:
            kayit["tool_calls"] = [_cagri_kaydi(c) for c in m.tool_calls]
            for c in m.tool_calls:
                try:
                    girdi = json.loads(c.function.arguments or "{}")
                except json.JSONDecodeError:
                    girdi = {"_bozuk": c.function.arguments}
                cagrilar.append(Cagri(c.id, c.function.name, girdi if isinstance(girdi, dict) else {}))
        self.mesajlar.append(kayit)
        return Yanit((m.content or "").strip(), cagrilar, bitti=not cagrilar)


def _cagri_kaydi(c) -> dict:
    """Modelin araç çağrısı, geçmişe geri gönderilecek biçimde. Sağlayıcının eklediği alanlar korunur: Gemini 3
    modelleri her çağrıyla bir thought_signature (extra_content.google) gönderir ve sonraki istekte geri ister;
    gelmezse 400 "Function call is missing a thought_signature" döner."""
    kayit = {"id": c.id, "type": "function", "function": {"name": c.function.name, "arguments": c.function.arguments}}
    for ad, deger in (getattr(c, "model_extra", None) or {}).items():
        if deger is not None and ad not in kayit:
            kayit[ad] = deger
    return kayit


def konusma(ayar: dict, sistem: str, araclar: list[Arac] = (), en_cok_token: int = 8000) -> Konusma:
    sinif = ClaudeKonusma if ayar["saglayici"] == "anthropic" else OpenAIKonusma
    return sinif(ayar, sistem, araclar, en_cok_token)


def tek_soru(ayar: dict, sistem: str, metin: str, is_turu: str, en_cok_token: int = 4000) -> str:
    """Araçsız tek istek; sınır denetimi ve kullanım kaydı dahil."""
    sinir_denetle(ayar)
    k = konusma(ayar, sistem, (), en_cok_token)
    k.is_turu = is_turu
    k.kullanici(metin)
    try:
        return k.adim().metin
    finally:
        if k.girdi or k.cikti:
            kullanim_yaz(ayar, is_turu, k.girdi, k.cikti)


def json_coz(metin: str) -> dict:
    """Model yanıtındaki ilk JSON nesnesini çıkarır (kod bloğu içinde olsa da)."""
    bas, son = metin.find("{"), metin.rfind("}")
    if bas < 0 or son <= bas:
        raise YZHatasi("Yapay zekâ beklenen biçimde yanıt vermedi.")
    try:
        return json.loads(metin[bas:son + 1])
    except json.JSONDecodeError as e:
        raise YZHatasi("Yapay zekâ beklenen biçimde yanıt vermedi.") from e
