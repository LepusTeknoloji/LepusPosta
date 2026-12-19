-- 003: Yapay zekâ ajanları, onaylar, bildirimler, tatil günleri; kural eylemi "ajan"

CREATE TABLE ajanlar (
    id            bigserial PRIMARY KEY,
    kullanici_id  bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    ad            text NOT NULL,
    simge         text NOT NULL DEFAULT '✨',
    talimat       text NOT NULL,
    ek_bilgi      text NOT NULL DEFAULT '',
    hesap_id      bigint REFERENCES hesaplar(id) ON DELETE CASCADE,   -- boş: tüm hesaplarım
    klasor        text NOT NULL DEFAULT 'INBOX',
    tetik         text NOT NULL DEFAULT 'yeni_posta' CHECK (tetik IN ('yeni_posta', 'zamanli', 'elle', 'kural')),
    suzgec_alan   text NOT NULL DEFAULT '' CHECK (suzgec_alan IN ('', 'kimden', 'konu')),
    suzgec_deger  text NOT NULL DEFAULT '',
    zaman_tur     text NOT NULL DEFAULT 'hafta_ici' CHECK (zaman_tur IN ('her_gun', 'hafta_ici', 'haftalik', 'dakika')),
    zaman_saat    time NOT NULL DEFAULT '08:30',
    zaman_gun     int  NOT NULL DEFAULT 1 CHECK (zaman_gun BETWEEN 1 AND 7),       -- haftalık: 1 = Pazartesi
    zaman_dakika  int  NOT NULL DEFAULT 60 CHECK (zaman_dakika BETWEEN 15 AND 1440),
    tatil_atla    boolean NOT NULL DEFAULT true,
    araclar       text[] NOT NULL DEFAULT '{oku}',
    aktif         boolean NOT NULL DEFAULT true,
    sonraki       timestamptz,          -- zamanlı: bir sonraki çalışma
    calisiyor     timestamptz,          -- aynı ajan iki kez aynı anda çalışmasın (kira)
    son_calisma   timestamptz,
    olusturma     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ajanlar (kullanici_id);

-- Yeni posta tetiği: hesap + klasör başına en son görülen UID
CREATE TABLE ajan_izleme (
    ajan_id     bigint NOT NULL REFERENCES ajanlar(id) ON DELETE CASCADE,
    hesap_id    bigint NOT NULL REFERENCES hesaplar(id) ON DELETE CASCADE,
    uidvalidity text NOT NULL,
    son_uid     bigint NOT NULL,
    PRIMARY KEY (ajan_id, hesap_id)
);

-- Kural eylemi "ajana gönder" ile gelen postalar
CREATE TABLE ajan_kuyruk (
    id        bigserial PRIMARY KEY,
    ajan_id   bigint NOT NULL REFERENCES ajanlar(id) ON DELETE CASCADE,
    hesap_id  bigint NOT NULL REFERENCES hesaplar(id) ON DELETE CASCADE,
    klasor    text NOT NULL,
    uid       bigint NOT NULL,
    olusturma timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ajan_calismalari (
    id            bigserial PRIMARY KEY,
    ajan_id       bigint REFERENCES ajanlar(id) ON DELETE CASCADE,
    kullanici_id  bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    tetik         text NOT NULL,
    deneme        boolean NOT NULL DEFAULT false,
    baslangic     timestamptz NOT NULL DEFAULT now(),
    bitis         timestamptz,
    durum         text NOT NULL DEFAULT 'calisiyor' CHECK (durum IN ('calisiyor', 'tamam', 'hata', 'atlandi')),
    posta_sayisi  int NOT NULL DEFAULT 0,
    ozet          text NOT NULL DEFAULT '',
    adimlar       jsonb NOT NULL DEFAULT '[]',
    tutar_usd     numeric(12, 6) NOT NULL DEFAULT 0,
    hata          text
);
CREATE INDEX ON ajan_calismalari (ajan_id, baslangic DESC);
CREATE INDEX ON ajan_calismalari (kullanici_id, baslangic);

-- İnsan onayı bekleyen işler: yanıt gönderme, takvime ekleme
CREATE TABLE onaylar (
    id            bigserial PRIMARY KEY,
    kullanici_id  bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    ajan_id       bigint REFERENCES ajanlar(id) ON DELETE SET NULL,
    calisma_id    bigint REFERENCES ajan_calismalari(id) ON DELETE SET NULL,
    tur           text NOT NULL CHECK (tur IN ('gonder', 'takvim')),
    baslik        text NOT NULL,
    veri          jsonb NOT NULL,
    durum         text NOT NULL DEFAULT 'bekliyor' CHECK (durum IN ('bekliyor', 'onaylandi', 'reddedildi', 'taslak')),
    olusturma     timestamptz NOT NULL DEFAULT now(),
    karar_zamani  timestamptz
);
CREATE INDEX ON onaylar (kullanici_id, durum);

CREATE TABLE bildirimler (
    id            bigserial PRIMARY KEY,
    kullanici_id  bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    baslik        text NOT NULL,
    metin         text NOT NULL DEFAULT '',
    baglanti      text NOT NULL DEFAULT '',
    okundu        boolean NOT NULL DEFAULT false,
    olusturma     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON bildirimler (kullanici_id, okundu);

ALTER TABLE ai_kullanim ADD COLUMN ajan_id bigint REFERENCES ajanlar(id) ON DELETE SET NULL;
ALTER TABLE kullanicilar ADD COLUMN onay_epostasi boolean NOT NULL DEFAULT true;

ALTER TABLE kurallar DROP CONSTRAINT kurallar_eylem_check;
ALTER TABLE kurallar ADD CONSTRAINT kurallar_eylem_check CHECK (eylem IN ('tasi', 'etiket', 'okundu', 'sil', 'ajan'));

-- Resmî ve dinî tatiller (zamanlı ajanlar "tatilde atla"). Kaynak: Diyanet İşleri Başkanlığı, 2026–2030.
-- Yarım günler (arifeler) iş günü sayılır.
CREATE TABLE tatiller (
    tarih  date NOT NULL,
    ad     text NOT NULL,
    yarim  boolean NOT NULL DEFAULT false,
    PRIMARY KEY (tarih, ad)
);
INSERT INTO tatiller (tarih, ad, yarim) VALUES
  ('2026-01-01','Yılbaşı',false),
  ('2026-03-19','Ramazan Bayramı arifesi',true),
  ('2026-03-20','Ramazan Bayramı 1. gün',false),
  ('2026-03-21','Ramazan Bayramı 2. gün',false),
  ('2026-03-22','Ramazan Bayramı 3. gün',false),
  ('2026-04-23','Ulusal Egemenlik ve Çocuk Bayramı',false),
  ('2026-05-01','Emek ve Dayanışma Günü',false),
  ('2026-05-19','Atatürk''ü Anma, Gençlik ve Spor Bayramı',false),
  ('2026-05-26','Kurban Bayramı arifesi',true),
  ('2026-05-27','Kurban Bayramı 1. gün',false),
  ('2026-05-28','Kurban Bayramı 2. gün',false),
  ('2026-05-29','Kurban Bayramı 3. gün',false),
  ('2026-05-30','Kurban Bayramı 4. gün',false),
  ('2026-07-15','Demokrasi ve Millî Birlik Günü',false),
  ('2026-08-30','Zafer Bayramı',false),
  ('2026-10-28','Cumhuriyet Bayramı arifesi',true),
  ('2026-10-29','Cumhuriyet Bayramı',false),
  ('2027-01-01','Yılbaşı',false),
  ('2027-03-08','Ramazan Bayramı arifesi',true),
  ('2027-03-09','Ramazan Bayramı 1. gün',false),
  ('2027-03-10','Ramazan Bayramı 2. gün',false),
  ('2027-03-11','Ramazan Bayramı 3. gün',false),
  ('2027-04-23','Ulusal Egemenlik ve Çocuk Bayramı',false),
  ('2027-05-01','Emek ve Dayanışma Günü',false),
  ('2027-05-15','Kurban Bayramı arifesi',true),
  ('2027-05-16','Kurban Bayramı 1. gün',false),
  ('2027-05-17','Kurban Bayramı 2. gün',false),
  ('2027-05-18','Kurban Bayramı 3. gün',false),
  ('2027-05-19','Atatürk''ü Anma, Gençlik ve Spor Bayramı',false),
  ('2027-05-19','Kurban Bayramı 4. gün',false),
  ('2027-07-15','Demokrasi ve Millî Birlik Günü',false),
  ('2027-08-30','Zafer Bayramı',false),
  ('2027-10-28','Cumhuriyet Bayramı arifesi',true),
  ('2027-10-29','Cumhuriyet Bayramı',false),
  ('2028-01-01','Yılbaşı',false),
  ('2028-02-25','Ramazan Bayramı arifesi',true),
  ('2028-02-26','Ramazan Bayramı 1. gün',false),
  ('2028-02-27','Ramazan Bayramı 2. gün',false),
  ('2028-02-28','Ramazan Bayramı 3. gün',false),
  ('2028-04-23','Ulusal Egemenlik ve Çocuk Bayramı',false),
  ('2028-05-01','Emek ve Dayanışma Günü',false),
  ('2028-05-04','Kurban Bayramı arifesi',true),
  ('2028-05-05','Kurban Bayramı 1. gün',false),
  ('2028-05-06','Kurban Bayramı 2. gün',false),
  ('2028-05-07','Kurban Bayramı 3. gün',false),
  ('2028-05-08','Kurban Bayramı 4. gün',false),
  ('2028-05-19','Atatürk''ü Anma, Gençlik ve Spor Bayramı',false),
  ('2028-07-15','Demokrasi ve Millî Birlik Günü',false),
  ('2028-08-30','Zafer Bayramı',false),
  ('2028-10-28','Cumhuriyet Bayramı arifesi',true),
  ('2028-10-29','Cumhuriyet Bayramı',false),
  ('2029-01-01','Yılbaşı',false),
  ('2029-02-13','Ramazan Bayramı arifesi',true),
  ('2029-02-14','Ramazan Bayramı 1. gün',false),
  ('2029-02-15','Ramazan Bayramı 2. gün',false),
  ('2029-02-16','Ramazan Bayramı 3. gün',false),
  ('2029-04-23','Kurban Bayramı arifesi',true),
  ('2029-04-23','Ulusal Egemenlik ve Çocuk Bayramı',false),
  ('2029-04-24','Kurban Bayramı 1. gün',false),
  ('2029-04-25','Kurban Bayramı 2. gün',false),
  ('2029-04-26','Kurban Bayramı 3. gün',false),
  ('2029-04-27','Kurban Bayramı 4. gün',false),
  ('2029-05-01','Emek ve Dayanışma Günü',false),
  ('2029-05-19','Atatürk''ü Anma, Gençlik ve Spor Bayramı',false),
  ('2029-07-15','Demokrasi ve Millî Birlik Günü',false),
  ('2029-08-30','Zafer Bayramı',false),
  ('2029-10-28','Cumhuriyet Bayramı arifesi',true),
  ('2029-10-29','Cumhuriyet Bayramı',false),
  ('2030-01-01','Yılbaşı',false),
  ('2030-02-03','Ramazan Bayramı arifesi',true),
  ('2030-02-04','Ramazan Bayramı 1. gün',false),
  ('2030-02-05','Ramazan Bayramı 2. gün',false),
  ('2030-02-06','Ramazan Bayramı 3. gün',false),
  ('2030-04-12','Kurban Bayramı arifesi',true),
  ('2030-04-13','Kurban Bayramı 1. gün',false),
  ('2030-04-14','Kurban Bayramı 2. gün',false),
  ('2030-04-15','Kurban Bayramı 3. gün',false),
  ('2030-04-16','Kurban Bayramı 4. gün',false),
  ('2030-04-23','Ulusal Egemenlik ve Çocuk Bayramı',false),
  ('2030-05-01','Emek ve Dayanışma Günü',false),
  ('2030-05-19','Atatürk''ü Anma, Gençlik ve Spor Bayramı',false),
  ('2030-07-15','Demokrasi ve Millî Birlik Günü',false),
  ('2030-08-30','Zafer Bayramı',false),
  ('2030-10-28','Cumhuriyet Bayramı arifesi',true),
  ('2030-10-29','Cumhuriyet Bayramı',false);
