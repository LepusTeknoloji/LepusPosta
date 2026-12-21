-- Paylaşımlı takvim: bir kullanıcı takvimini aynı firmadaki başka kullanıcılara açar.
--   mesgul  : yalnız dolu saatleri görür (başlık ve ayrıntı gizli)
--   gor     : etkinlikleri ayrıntısıyla görür
--   duzenle : görür; davetsiz yerel etkinlik ekler, değiştirir, siler
-- (006 numarası istenmeyen posta göçüne ayrıldı.)
CREATE TABLE takvim_paylasimlari (
    sahip_id     bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    kullanici_id bigint NOT NULL REFERENCES kullanicilar(id) ON DELETE CASCADE,
    yetki        text NOT NULL CHECK (yetki IN ('mesgul', 'gor', 'duzenle')),
    olusturma    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (sahip_id, kullanici_id),
    CHECK (sahip_id <> kullanici_id)
);
CREATE INDEX takvim_paylasimlari_kullanici ON takvim_paylasimlari (kullanici_id);
