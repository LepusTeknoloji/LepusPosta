-- Telefon uygulaması: kayıtlı cihazlar, tek kullanımlık WebView geçiş kodları, yeni posta bildirimi durumu
CREATE TABLE IF NOT EXISTS mobil_cihazlar (
    id           bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    ad           text NOT NULL DEFAULT '',
    platform     text NOT NULL DEFAULT 'android',
    surum        text NOT NULL DEFAULT '',
    anahtar_ozet text NOT NULL UNIQUE,      -- telefondaki yenileme anahtarının SHA-256'sı; her yenilemede değişir
    push_token   text UNIQUE,               -- FCM kayıt belirteci
    bildirim     boolean NOT NULL DEFAULT true,
    olusturma    timestamptz NOT NULL DEFAULT now(),
    son_kullanim timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mobil_cihazlar_kullanici ON mobil_cihazlar (kullanici_id);

CREATE TABLE IF NOT EXISTS mobil_gecis (
    ozet         text PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    bitis        timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS bildirim_durum (
    hesap_id    bigint NOT NULL REFERENCES hesaplar(id) ON DELETE CASCADE,
    uidvalidity text NOT NULL,
    son_uid     bigint NOT NULL,
    PRIMARY KEY (hesap_id, uidvalidity)
);

-- Sunucu geneli gizli ayarlar (ör. FCM hizmet hesabı); değer şifreli
CREATE TABLE IF NOT EXISTS sistem_ayarlari (
    ad         text PRIMARY KEY,
    deger      bytea NOT NULL,
    guncelleme timestamptz NOT NULL DEFAULT now()
);
