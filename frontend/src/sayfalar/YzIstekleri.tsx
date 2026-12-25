import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Modal } from '../bilesenler'
import { cev, YEREL } from '../dil'
import { useDurum } from '../durum'

interface Istek {
  id: number; zaman: string; is_turu: string; saglayici: string; model: string; adim: number; sure_ms: number
  giris_token: number; cikis_token: number; tutar_usd: number; basarili: boolean; http_durum: number | null
  hata: string | null; kullanici_id: number; kullanici: string
}
interface Ayrinti extends Istek {
  hata_yaniti: string | null; ajan_id: number | null; calisma_id: number | null
  yapi: { mesajlar?: { rol: string; karakter: number; araclar: string[] }[]; araclar?: string[] }
}
const SAGLAYICI: Record<string, string> = { anthropic: 'Claude', openai: 'ChatGPT', deepseek: 'DeepSeek', gemini: 'Gemini', openrouter: 'OpenRouter' }
const isler = (): Record<string, string> => ({
  ajan: cev('Ajan'), ajan_deneme: cev('Ajan denemesi'), ajan_oneri: cev('Ajan önerisi'), ozet: cev('Özet'), taslak: cev('Taslak'),
  ceviri: cev('Çeviri'), takvim: cev('Takvim önerisi'), dene: cev('Bağlantı denemesi'), ticket_duzenle: cev('Ticket: maili düzenle'), modul: cev('Ek modül'),
})
const saniye = (ms: number) => cev('{0} sn', (ms / 1000).toLocaleString(YEREL, { maximumFractionDigits: 1 }))
const sayi = (n: number) => n.toLocaleString(YEREL)
const zaman = (s: string) => new Date(s).toLocaleString(YEREL, { dateStyle: 'short', timeStyle: 'medium' })

function guzel(ham: string) {
  try { return JSON.stringify(JSON.parse(ham), null, 2) } catch { return ham }
}

function Sonuc({ i }: { i: Istek }) {
  return i.basarili ? <span className="durum">{cev('Tamam')}</span>
    : <span className="durum hata">{i.http_durum ? cev('Hata {0}', i.http_durum) : cev('Hata')}</span>
}

/** Yönetim › Yapay zekâ istekleri bölümü (yetki denetimi sunucuda ve Yonetim sayfasında). */
export default function YzIstekleri() {
  const { kullanici, bildir, hataBildir } = useDurum()
  const git = useNavigate()
  const [satirlar, setSatirlar] = useState<Istek[] | null>(null)
  const [devam, setDevam] = useState(false)
  const [uyeler, setUyeler] = useState<{ id: number; ad: string }[]>([])
  const [s, setS] = useState({ gun: '7', kullanici: '', is_turu: '', saglayici: '', hatali: false })
  const [a, setA] = useState<Ayrinti | null>(null)
  const yetkili = kullanici?.rol === 'yonetici'
  const adlar = isler()

  const getir = useCallback((once?: number) => {
    const p = new URLSearchParams({ gun: s.gun })
    if (s.kullanici) p.set('kullanici', s.kullanici)
    if (s.is_turu) p.set('is_turu', s.is_turu)
    if (s.saglayici) p.set('saglayici', s.saglayici)
    if (s.hatali) p.set('hatali', 'true')
    if (once) p.set('once', String(once))
    return api.get<{ satirlar: Istek[]; devam: boolean }>(`/api/yonetim/yz-istekler?${p}`)
  }, [s])
  const yenile = useCallback(() => {
    let gecerli = true
    getir().then(r => { if (gecerli) { setSatirlar(r.satirlar); setDevam(r.devam) } }).catch(hataBildir)
    return () => { gecerli = false }
  }, [getir, hataBildir])
  useEffect(() => { if (yetkili) return yenile() }, [yetkili, yenile])
  useEffect(() => { if (yetkili) api.get<{ id: number; ad: string }[]>('/api/yonetim/kullanicilar').then(setUyeler).catch(hataBildir) }, [yetkili, hataBildir])

  if (!yetkili) return null
  const yapiMetni = (y: Ayrinti['yapi']) => [
    ...(y.mesajlar ?? []).map((m, n) => `${String(n + 1).padStart(2)}  ${m.rol.padEnd(10)} ${[
      m.karakter || !m.araclar.length ? cev('{0} karakter', sayi(m.karakter)) : '', m.araclar.length ? cev('araç çağrısı: {0}', m.araclar.join(', ')) : '',
    ].filter(Boolean).join(' · ')}`),
    ...(y.araclar?.length ? [cev('Araçlar: {0}', y.araclar.join(', '))] : []),
  ].join('\n')

  return (
    <>
      <div className="kart">
        <div className="kart-ust"><h3>{cev('Yapay zekâ istekleri')}</h3><button className="btn" onClick={() => yenile()}>{cev('Yenile')}</button></div>
        <div className="istek-suzgec">
          <select aria-label={cev('Dönem')} value={s.gun} onChange={e => setS({ ...s, gun: e.target.value })}>
            <option value="1">{cev('Son 24 saat')}</option><option value="7">{cev('Son 7 gün')}</option><option value="30">{cev('Son 30 gün')}</option></select>
          <select aria-label={cev('Kullanıcı')} value={s.kullanici} onChange={e => setS({ ...s, kullanici: e.target.value })}>
            <option value="">{cev('Tüm kullanıcılar')}</option>{uyeler.map(u => <option key={u.id} value={u.id}>{u.ad}</option>)}</select>
          <select aria-label={cev('İş')} value={s.is_turu} onChange={e => setS({ ...s, is_turu: e.target.value })}>
            <option value="">{cev('Tüm işler')}</option>{Object.entries(adlar).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select aria-label={cev('Sağlayıcı')} value={s.saglayici} onChange={e => setS({ ...s, saglayici: e.target.value })}>
            <option value="">{cev('Tüm sağlayıcılar')}</option>{Object.entries(SAGLAYICI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <label className="onay"><input type="checkbox" checked={s.hatali} onChange={e => setS({ ...s, hatali: e.target.checked })} /> {cev('Yalnız hatalar')}</label>
        </div>
        <div className="tablo-kap"><table className="tablo istek-tablo">
          <thead><tr><th>{cev('Zaman')}</th><th>{cev('İş')}</th><th>{cev('Kullanıcı')}</th><th>{cev('Sağlayıcı / model')}</th><th>{cev('Adım')}</th><th>{cev('Token (giriş / çıkış)')}</th><th>{cev('Süre')}</th><th>{cev('Sonuç')}</th></tr></thead>
          <tbody>{satirlar?.map(i => (
            <tr key={i.id} className={i.basarili ? '' : 'hatali'} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.click() }}
              onClick={() => api.get<Ayrinti>(`/api/yonetim/yz-istekler/${i.id}`).then(setA).catch(hataBildir)}>
              <td>{zaman(i.zaman)}</td><td>{adlar[i.is_turu] ?? i.is_turu}</td><td>{i.kullanici}</td>
              <td>{SAGLAYICI[i.saglayici] ?? i.saglayici}<small>{i.model}</small></td><td>{i.adim}</td>
              <td>{i.giris_token || i.cikis_token ? `${sayi(i.giris_token)} / ${sayi(i.cikis_token)}` : '—'}</td><td>{saniye(i.sure_ms)}</td><td><Sonuc i={i} /></td>
            </tr>
          ))}</tbody>
        </table></div>
        {satirlar?.length === 0 && <p className="ipucu">{cev('Bu süzgeçle kayıt yok.')}</p>}
        {devam && <button className="btn" style={{ marginTop: 10 }} onClick={() => getir(satirlar?.at(-1)?.id)
          .then(r => { setSatirlar(x => [...(x ?? []), ...r.satirlar]); setDevam(r.devam) }).catch(hataBildir)}>{cev('Daha eskiler')}</button>}
        <p className="ipucu">{cev('Satıra tıklayınca ayrıntı açılır. Kayıtlar 30 gün saklanır. Posta içeriği ve API anahtarı kaydedilmez.')}</p>
      </div>

      {a && (
        <Modal baslik={cev('İstek ayrıntısı')} kapat={() => setA(null)} genis>
          <table className="istek-kv"><tbody>
            <tr><td>{cev('Zaman')}</td><td>{zaman(a.zaman)} · {saniye(a.sure_ms)}</td></tr>
            <tr><td>{cev('İş')}</td><td>{adlar[a.is_turu] ?? a.is_turu}{a.calisma_id ? ' · ' + cev('çalışma #{0}', a.calisma_id) : ''} · {cev('{0}. adım', a.adim)}
              {a.ajan_id && a.kullanici_id === kullanici.id && <> · <a href={`/ajanlar/${a.ajan_id}`} onClick={e => { e.preventDefault(); git(`/ajanlar/${a.ajan_id}`) }}>{cev('Ajanı aç')}</a></>}</td></tr>
            <tr><td>{cev('Kullanıcı')}</td><td>{a.kullanici}</td></tr>
            <tr><td>{cev('Model')}</td><td>{SAGLAYICI[a.saglayici] ?? a.saglayici} · {a.model}</td></tr>
            <tr><td>Token</td><td>{sayi(a.giris_token)} / {sayi(a.cikis_token)} · ${a.tutar_usd.toFixed(6)}</td></tr>
            <tr><td>{cev('Sonuç')}</td><td><Sonuc i={a} /> {a.hata}</td></tr>
          </tbody></table>
          {a.hata_yaniti && <><h4>{cev('Sağlayıcının hata yanıtı')}</h4><pre className="istek-kod hatali">{guzel(a.hata_yaniti)}</pre></>}
          <h4>{cev('Gönderilen isteğin yapısı')}</h4><pre className="istek-kod">{yapiMetni(a.yapi)}</pre>
          <p className="ipucu">{cev('Mesaj metinleri yerine yalnız uzunlukları gösterilir.')}</p>
          <div className="butonlar">
            <button className="btn" onClick={() => navigator.clipboard.writeText([`#${a.id} ${a.zaman} ${a.is_turu} ${a.saglayici}/${a.model}`, a.http_durum ?? '', a.hata ?? '', a.hata_yaniti ?? '', yapiMetni(a.yapi)].filter(Boolean).join('\n'))
              .then(() => bildir(cev('Kopyalandı.'))).catch(hataBildir)}>{cev('Kopyala')}</button>
            <button className="btn ana" onClick={() => setA(null)}>{cev('Kapat')}</button></div>
        </Modal>
      )}
    </>
  )
}
