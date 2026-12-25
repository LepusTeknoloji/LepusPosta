-- Kullanıcının arayüz dili. NULL = henüz seçilmedi (ilk girişte tarayıcı dili kaydedilir).
ALTER TABLE kullanicilar ADD COLUMN IF NOT EXISTS dil text CHECK (dil IN ('tr', 'en'));
UPDATE kullanicilar SET dil = 'tr' WHERE dil IS NULL;
