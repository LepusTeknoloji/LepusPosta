-- Kullanıcı kendi yapay zekâ sağlayıcısını seçer (Claude, ChatGPT, DeepSeek, Gemini, OpenRouter)
ALTER TABLE ai_ayarlari ADD COLUMN saglayici text NOT NULL DEFAULT 'anthropic';
ALTER TABLE ai_kullanim ADD COLUMN saglayici text NOT NULL DEFAULT 'anthropic';
ALTER TABLE ai_kullanim ADD COLUMN model text NOT NULL DEFAULT '';
