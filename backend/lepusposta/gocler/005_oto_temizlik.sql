-- Gelen kutusunda eski postaların gece otomatik silinmesi (hesap başına parametre)
ALTER TABLE hesaplar
    ADD COLUMN IF NOT EXISTS oto_sil_gun      int,                         -- NULL = kapalı; şu günden eski postalar
    ADD COLUMN IF NOT EXISTS oto_sil_kalici   boolean NOT NULL DEFAULT true, -- false = çöp kutusuna taşı
    ADD COLUMN IF NOT EXISTS oto_sil_son      date,                        -- en son çalıştığı gün (yerel)
    ADD COLUMN IF NOT EXISTS oto_sil_son_sayi int,
    ADD COLUMN IF NOT EXISTS oto_sil_hata     text;
