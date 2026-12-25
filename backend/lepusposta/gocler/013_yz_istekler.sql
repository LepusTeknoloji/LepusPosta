-- Yapay zekâ istek kaydı (Yönetim › Yapay zekâ istekleri). Mesaj metni ve anahtar tutulmaz; yalnız yapı ve hata yanıtı.
CREATE TABLE IF NOT EXISTS yz_istekler (
    id           bigserial PRIMARY KEY,
    zaman        timestamptz NOT NULL DEFAULT now(),
    kullanici_id bigint REFERENCES kullanicilar(id) ON DELETE CASCADE,
    is_turu      text NOT NULL,
    saglayici    text NOT NULL,
    model        text NOT NULL,
    adim         integer NOT NULL DEFAULT 1,
    sure_ms      integer NOT NULL DEFAULT 0,
    giris_token  integer NOT NULL DEFAULT 0,
    cikis_token  integer NOT NULL DEFAULT 0,
    tutar_usd    numeric(12,6) NOT NULL DEFAULT 0,
    basarili     boolean NOT NULL,
    http_durum   integer,
    hata         text,                       -- kullanıcıya gösterilen ileti
    hata_yaniti  text,                       -- sağlayıcının ham hata yanıtı (anahtar gizlenir)
    yapi         jsonb NOT NULL DEFAULT '{}'::jsonb,
    ajan_id      bigint REFERENCES ajanlar(id) ON DELETE SET NULL,
    calisma_id   bigint REFERENCES ajan_calismalari(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS yz_istekler_zaman ON yz_istekler (zaman);
CREATE INDEX IF NOT EXISTS yz_istekler_kullanici ON yz_istekler (kullanici_id, id DESC);
