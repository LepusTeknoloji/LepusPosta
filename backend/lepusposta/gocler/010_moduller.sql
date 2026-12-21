-- Ek modüllerin durumu ve lisansları (modüllerin kendisi ana kodda değil; bkz. moduller.py)
CREATE TABLE IF NOT EXISTS moduller (
    ad          text PRIMARY KEY,
    etkin       boolean NOT NULL DEFAULT false,
    lisans      text NOT NULL DEFAULT '',
    lisans_bilgi jsonb,
    acan_id     bigint REFERENCES kullanicilar(id) ON DELETE SET NULL,
    guncelleme  timestamptz NOT NULL DEFAULT now()
);
