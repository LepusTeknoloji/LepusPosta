-- İstenmeyen (Junk) klasörünün gece temizliği ve "İstenmeyen'e taşı" kural eylemi
ALTER TABLE hesaplar
    ADD COLUMN IF NOT EXISTS spam_sil_gun      int,   -- NULL = kapalı; 0 = önceki günlerden kalanların hepsi; N = N günden eskiler
    ADD COLUMN IF NOT EXISTS spam_sil_son      date,  -- en son çalıştığı gün (yerel)
    ADD COLUMN IF NOT EXISTS spam_sil_son_sayi int,
    ADD COLUMN IF NOT EXISTS spam_sil_hata     text;

ALTER TABLE kurallar DROP CONSTRAINT kurallar_eylem_check;
ALTER TABLE kurallar ADD CONSTRAINT kurallar_eylem_check CHECK (eylem IN ('tasi', 'etiket', 'okundu', 'sil', 'ajan', 'spam'));
