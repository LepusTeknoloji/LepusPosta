-- Yapılacaklar: listeler, görevler (tarih/saat, takvimde göster, hatırlatma, bağlı posta)
CREATE TABLE IF NOT EXISTS gorev_listeleri (
    id bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    ad text NOT NULL,
    renk text NOT NULL DEFAULT '#156f8a',
    sira int NOT NULL DEFAULT 0,
    UNIQUE (kullanici_id, ad)
);

CREATE TABLE IF NOT EXISTS gorevler (
    id bigserial PRIMARY KEY,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    liste_id bigint REFERENCES gorev_listeleri(id) ON DELETE SET NULL,
    baslik text NOT NULL,
    notlar text NOT NULL DEFAULT '',
    tarih date,
    saat time,
    takvimde boolean NOT NULL DEFAULT false,
    onemli boolean NOT NULL DEFAULT false,
    hatirlatma_dk int CHECK (hatirlatma_dk IS NULL OR hatirlatma_dk BETWEEN 0 AND 10080),
    hatirlatildi boolean NOT NULL DEFAULT false,
    tamam boolean NOT NULL DEFAULT false,
    tamam_zamani timestamptz,
    -- gelen postadan oluşturulduysa
    posta_hesap_id bigint REFERENCES hesaplar(id) ON DELETE SET NULL,
    posta_klasor text,
    posta_uid bigint,
    posta_konu text,
    posta_kimden text,
    olusturma timestamptz NOT NULL DEFAULT now(),
    guncelleme timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gorevler_kullanici ON gorevler (kullanici_id, tamam, tarih);
CREATE INDEX IF NOT EXISTS gorevler_hatirlat ON gorevler (tarih) WHERE NOT tamam AND NOT hatirlatildi AND hatirlatma_dk IS NOT NULL;
