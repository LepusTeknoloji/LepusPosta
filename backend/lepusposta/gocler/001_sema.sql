-- LepusPosta çok kullanıcılı şema
CREATE TABLE firmalar (
    id          bigserial PRIMARY KEY,
    ad          text NOT NULL,
    olusturma   timestamptz NOT NULL DEFAULT now()
);

-- Giriş yapılabilen alan adları ve posta sunucuları
CREATE TABLE alan_adlari (
    id          bigserial PRIMARY KEY,
    firma_id    bigint NOT NULL REFERENCES firmalar(id),
    alan        text NOT NULL UNIQUE,           -- küçük harf: example.com
    imap_host   text NOT NULL,
    imap_port   int  NOT NULL DEFAULT 993,
    smtp_host   text NOT NULL,
    smtp_port   int  NOT NULL DEFAULT 465,
    ad_denetimi boolean NOT NULL DEFAULT false
);

CREATE TABLE kullanicilar (
    id              bigserial PRIMARY KEY,
    firma_id        bigint NOT NULL REFERENCES firmalar(id),
    email           text NOT NULL UNIQUE,        -- küçük harf; giriş adresi
    ad              text NOT NULL,
    unvan           text NOT NULL DEFAULT '',
    telefon         text NOT NULL DEFAULT '',
    imza            text NOT NULL DEFAULT '',
    rehberde_goster boolean NOT NULL DEFAULT true,
    rol             text NOT NULL DEFAULT 'kullanici' CHECK (rol IN ('yonetici', 'kullanici')),
    aktif           boolean NOT NULL DEFAULT true,
    oturum_surum    int NOT NULL DEFAULT 1,     -- artınca açık oturumlar düşer
    son_giris       timestamptz,
    son_etkinlik    timestamptz,
    olusturma       timestamptz NOT NULL DEFAULT now()
);

-- Kullanıcının posta hesapları (giriş adresi + eklediği diğerleri)
CREATE TABLE hesaplar (
    id           bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    ad           text NOT NULL,
    email        text NOT NULL,
    kullanici    text NOT NULL,
    sifre_enc    bytea,
    imap_host    text NOT NULL,
    imap_port    int  NOT NULL DEFAULT 993,
    smtp_host    text NOT NULL,
    smtp_port    int  NOT NULL DEFAULT 465,
    ad_denetimi  boolean NOT NULL DEFAULT false,
    renk         text NOT NULL DEFAULT '#2563eb',
    birincil     boolean NOT NULL DEFAULT false,  -- giriş adresinin hesabı
    sira         int NOT NULL DEFAULT 0,
    UNIQUE (kullanici_id, email)
);
CREATE INDEX ON hesaplar (kullanici_id);

CREATE TABLE etiketler (
    id           bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    ad           text NOT NULL,
    renk         text NOT NULL DEFAULT '#f59e0b',
    UNIQUE (kullanici_id, ad)
);

CREATE TABLE kurallar (
    id        bigserial PRIMARY KEY,
    hesap_id  bigint NOT NULL REFERENCES hesaplar(id) ON DELETE CASCADE,
    ad        text NOT NULL,
    alan      text NOT NULL CHECK (alan IN ('kimden', 'kime', 'konu', 'metin')),
    deger     text NOT NULL,
    eylem     text NOT NULL CHECK (eylem IN ('tasi', 'etiket', 'okundu', 'sil')),
    hedef     text,
    okundu    boolean NOT NULL DEFAULT false,
    aktif     boolean NOT NULL DEFAULT true
);
CREATE INDEX ON kurallar (hesap_id);

CREATE TABLE kural_durum (
    hesap_id    bigint NOT NULL REFERENCES hesaplar(id) ON DELETE CASCADE,
    uidvalidity text NOT NULL,
    son_uid     bigint NOT NULL,
    PRIMARY KEY (hesap_id, uidvalidity)
);

CREATE TABLE olaylar (
    id           bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    uid          text NOT NULL,
    hesap_id     bigint REFERENCES hesaplar(id) ON DELETE SET NULL,
    kaynak       text NOT NULL CHECK (kaynak IN ('yerel', 'posta')),
    ics          text NOT NULL,
    guncelleme   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (kullanici_id, uid)
);

CREATE TABLE taranan (
    hesap_id    bigint NOT NULL REFERENCES hesaplar(id) ON DELETE CASCADE,
    klasor      text NOT NULL,
    uidvalidity text NOT NULL,
    uid         bigint NOT NULL,
    PRIMARY KEY (hesap_id, klasor, uidvalidity, uid)
);

-- Adres defteri
CREATE TABLE kisiler (
    id           bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    ad           text NOT NULL DEFAULT '',
    email        text NOT NULL,
    telefon      text NOT NULL DEFAULT '',
    firma        text NOT NULL DEFAULT '',
    unvan        text NOT NULL DEFAULT '',
    etiket       text NOT NULL DEFAULT '',
    notlar       text NOT NULL DEFAULT '',
    olusturma    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (kullanici_id, email)
);

-- Gönderilen postalardan toplanan adresler
CREATE TABLE yazisilanlar (
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    email        text NOT NULL,
    ad           text NOT NULL DEFAULT '',
    sayi         int NOT NULL DEFAULT 1,
    son          timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kullanici_id, email)
);

-- Kullanıcının kendi yapay zekâ anahtarı
CREATE TABLE ai_ayarlari (
    kullanici_id bigint PRIMARY KEY REFERENCES kullanicilar(id) ON DELETE CASCADE,
    anahtar_enc  bytea,
    anahtar_son4 text NOT NULL DEFAULT '',
    model        text NOT NULL DEFAULT 'claude-haiku-5-5',
    aylik_sinir  numeric(10, 2) NOT NULL DEFAULT 10,
    maske        boolean NOT NULL DEFAULT true,
    baglanti     timestamptz
);

CREATE TABLE ai_kullanim (
    id           bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    zaman        timestamptz NOT NULL DEFAULT now(),
    is_turu      text NOT NULL,
    giris_token  int NOT NULL DEFAULT 0,
    cikis_token  int NOT NULL DEFAULT 0,
    tutar_usd    numeric(12, 6) NOT NULL DEFAULT 0
);
CREATE INDEX ON ai_kullanim (kullanici_id, zaman);
