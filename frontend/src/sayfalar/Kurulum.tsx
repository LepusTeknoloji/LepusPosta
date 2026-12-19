// İlk kurulum sihirbazı: firma, alan adları (sunucu otomatik bulunur), ilk yönetici.
import { useState } from 'react'
import { api } from '../api'
import { useDurum } from '../durum'
import { PoweredBy } from '../imza'

const METIN = {
  tr: {
    baslik: 'Kurulum', alt: 'LepusPosta ilk kez açılıyor. Üç adımda hazır.',
    kod: 'Kurulum kodu', kodIpucu: 'Sunucu açılırken günlüğe yazılır: docker compose logs app ya da journalctl -u lepusposta-api',
    firma: 'Kurum adı', firmaOrnek: 'ör. Örnek Ltd.',
    alanlar: 'Posta alan adları', alanIpucu: 'Bu alan adlarındaki herkes kendi e-posta şifresiyle giriş yapabilir.',
    alanEkle: 'Sunucuyu bul', bulunuyor: 'Aranıyor…', bulunamadi: 'bulunamadı, elle girin',
    imap: 'IMAP sunucusu', smtp: 'SMTP sunucusu', port: 'Port', sil: 'Kaldır', adUyari: 'Sertifika adı eşleşmiyor; yalnız sertifika zinciri doğrulanacak.',
    yonetici: 'İlk yönetici', email: 'E-posta adresi', sifre: 'E-posta şifresi',
    sifreIpucu: 'Şifre posta sunucusunda doğrulanır; LepusPosta ayrı şifre tutmaz.',
    kur: 'Kurulumu tamamla', kuruluyor: 'Doğrulanıyor…', alanGerek: 'En az bir alan adı ekleyin.',
  },
  en: {
    baslik: 'Setup', alt: 'LepusPosta is starting for the first time. Three steps and you are done.',
    kod: 'Setup code', kodIpucu: 'Printed in the server log at startup: docker compose logs app or journalctl -u lepusposta-api',
    firma: 'Organization name', firmaOrnek: 'e.g. Example Ltd.',
    alanlar: 'Mail domains', alanIpucu: 'Everyone on these domains can sign in with their own mailbox password.',
    alanEkle: 'Find server', bulunuyor: 'Detecting…', bulunamadi: 'not found, enter manually',
    imap: 'IMAP server', smtp: 'SMTP server', port: 'Port', sil: 'Remove', adUyari: 'Certificate name does not match; only the certificate chain will be verified.',
    yonetici: 'First administrator', email: 'Email address', sifre: 'Mailbox password',
    sifreIpucu: 'The password is checked against your mail server; LepusPosta stores no separate password.',
    kur: 'Finish setup', kuruluyor: 'Verifying…', alanGerek: 'Add at least one domain.',
  },
}
type Dil = keyof typeof METIN
interface Alan { alan: string; imap_host: string; imap_port: number; smtp_host: string; smtp_port: number; ad_denetimi: boolean; bulunamadi?: boolean }
interface Bulunan { host: string; port: number; ad_denetimi: boolean }

export default function Kurulum() {
  const { yenile } = useDurum()
  const [dil, setDil] = useState<Dil>(() => navigator.language.toLowerCase().startsWith('tr') ? 'tr' : 'en')
  const t = METIN[dil]
  const [kod, setKod] = useState('')
  const [firma, setFirma] = useState('')
  const [yeniAlan, setYeniAlan] = useState('')
  const [alanlar, setAlanlar] = useState<Alan[]>([])
  const [email, setEmail] = useState('')
  const [sifre, setSifre] = useState('')
  const [bekle, setBekle] = useState('')
  const [hata, setHata] = useState('')

  const alanEkle = async () => {
    const alan = yeniAlan.trim().toLowerCase().replace(/^.*@/, '')
    if (!alan || alanlar.some(a => a.alan === alan)) return
    setHata('')
    setBekle('bul')
    try {
      const r = await api.post<{ imap: Bulunan | null; smtp: Bulunan | null }>('/api/kurulum/bul', { kod, alan })
      setAlanlar(l => [...l, {
        alan, imap_host: r.imap?.host ?? `mail.${alan}`, imap_port: r.imap?.port ?? 993,
        smtp_host: r.smtp?.host ?? `mail.${alan}`, smtp_port: r.smtp?.port ?? 465,
        ad_denetimi: (r.imap?.ad_denetimi ?? true) && (r.smtp?.ad_denetimi ?? true), bulunamadi: !r.imap || !r.smtp,
      }])
      setYeniAlan('')
      if (!email) setEmail(`@${alan}`)
    } catch (x) { setHata(x instanceof Error ? x.message : String(x)) } finally { setBekle('') }
  }
  const degis = (i: number, x: Partial<Alan>) => setAlanlar(l => l.map((a, j) => j === i ? { ...a, ...x } : a))

  const kur = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!alanlar.length) { setHata(t.alanGerek); return }
    setHata('')
    setBekle('kur')
    try {
      await api.post('/api/kurulum', { kod, firma, alanlar: alanlar.map(({ bulunamadi: _, ...a }) => a), email, sifre })
      await yenile()
      window.location.replace('/posta')
    } catch (x) { setHata(x instanceof Error ? x.message : String(x)) } finally { setBekle('') }
  }

  return (
    <div className="giris-zemin">
      <form className="giris-kart kurulum-kart" onSubmit={kur}>
        <div className="logo"><img src="/isaret.svg" alt="" />Lepus<span style={{ color: 'var(--lepus-yesil)' }}>Posta</span>
          <span className="dil-sec">{(['tr', 'en'] as Dil[]).map(d => <button type="button" key={d} className={d === dil ? 'secili' : ''} onClick={() => setDil(d)}>{d.toUpperCase()}</button>)}</span></div>
        <h2>{t.baslik}</h2>
        <p className="ipucu" style={{ marginTop: 0 }}>{t.alt}</p>

        <div className="alan"><label>1 · {t.kod}</label><input value={kod} onChange={e => setKod(e.target.value)} required autoFocus placeholder="XXXX-XXXX-XXXX" spellCheck={false} />
          <span className="ipucu">{t.kodIpucu}</span></div>
        <div className="alan" style={{ marginTop: 12 }}><label>{t.firma}</label><input value={firma} onChange={e => setFirma(e.target.value)} required maxLength={200} placeholder={t.firmaOrnek} /></div>

        <div className="alan" style={{ marginTop: 16 }}><label>2 · {t.alanlar}</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input style={{ flex: 1, minWidth: 0 }} value={yeniAlan} onChange={e => setYeniAlan(e.target.value)} placeholder="example.com" spellCheck={false}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); alanEkle() } }} />
            <button type="button" className="btn" onClick={alanEkle} disabled={!kod || !yeniAlan.trim() || !!bekle}>{bekle === 'bul' ? t.bulunuyor : t.alanEkle}</button>
          </div>
          <span className="ipucu">{t.alanIpucu}</span></div>
        {alanlar.map((a, i) => (
          <div key={a.alan} className="kurulum-alan">
            <div className="kurulum-alan-ust"><b>@{a.alan}</b>{a.bulunamadi && <span className="ipucu"> · {t.bulunamadi}</span>}
              <button type="button" className="mini2" onClick={() => setAlanlar(l => l.filter((_, j) => j !== i))}>{t.sil}</button></div>
            <div className="kurulum-satir"><label>{t.imap}</label><input value={a.imap_host} onChange={e => degis(i, { imap_host: e.target.value })} />
              <input type="number" value={a.imap_port} onChange={e => degis(i, { imap_port: Number(e.target.value) })} title={t.port} /></div>
            <div className="kurulum-satir"><label>{t.smtp}</label><input value={a.smtp_host} onChange={e => degis(i, { smtp_host: e.target.value })} />
              <input type="number" value={a.smtp_port} onChange={e => degis(i, { smtp_port: Number(e.target.value) })} title={t.port} /></div>
            {!a.ad_denetimi && <span className="ipucu">⚠ {t.adUyari}</span>}
          </div>
        ))}

        <div className="alan" style={{ marginTop: 16 }}><label>3 · {t.yonetici} — {t.email}</label>
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username" /></div>
        <div className="alan" style={{ marginTop: 10 }}><label>{t.sifre}</label>
          <input type="password" value={sifre} onChange={e => setSifre(e.target.value)} required autoComplete="current-password" />
          <span className="ipucu">{t.sifreIpucu}</span></div>
        {hata && <div className="hata-kutu" style={{ margin: '12px 0 0' }}>{hata}</div>}
        <button className="btn ana" disabled={!!bekle} style={{ width: '100%', justifyContent: 'center', padding: 10, marginTop: 16 }}>
          {bekle === 'kur' ? t.kuruluyor : t.kur}</button>
        <PoweredBy />
      </form>
    </div>
  )
}
