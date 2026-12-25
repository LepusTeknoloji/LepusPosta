// Postadaki "✨ Yapay zekâ" menüsü: özet, yanıt taslağı, takvim önerisi, çeviri ve ajanlarla çalıştırma.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, ApiHatasi, q, usd, type Ajan, type CalismaSonucu, type Mesaj } from './api'
import { Modal, useDisariTik } from './bilesenler'
import { useDurum } from './durum'
import { cev } from './dil'

export interface YzSonuc { baslik: string; metin: string; hata?: boolean }
interface TakvimOneri { bulundu: boolean; baslik: string; baslangic: string; bitis: string; tum_gun: boolean; yer: string; aciklama: string }

export const YZ_TASLAK = 'lp_yz_taslak'   // sessionStorage: Yaz sayfası yanıtın başına ekler

const adres = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s).trim()

export function YzMenusu({ mesaj, hid, klasor, sonuc }: { mesaj: Mesaj; hid: number; klasor: string; sonuc: (s: YzSonuc | null) => void }) {
  const { hataBildir, bildir, onaySayiYenile } = useDurum()
  const git = useNavigate()
  const [acik, setAcik] = useState(false)
  const [ajanlar, setAjanlar] = useState<Ajan[] | null>(null)
  const [bekle, setBekle] = useState('')
  const [takvim, setTakvim] = useState<TakvimOneri | null>(null)
  const ref = useDisariTik(acik, () => setAcik(false))

  const ac = () => {
    setAcik(a => !a)
    if (!ajanlar) api.get<{ ajanlar: Ajan[] }>('/api/ajanlar').then(r => setAjanlar(r.ajanlar)).catch(() => setAjanlar([]))
  }
  const hata = (x: unknown) => {
    if (x instanceof ApiHatasi && /bağlı değil/.test(x.ham)) {
      if (confirm(cev('Yapay zekâ anahtarınız bağlı değil. Şimdi bağlamak ister misiniz?'))) git('/profil/yapay-zeka')
    } else hataBildir(x)
  }
  const yz = async <T,>(islem: string, ek: Record<string, unknown> = {}) => {
    setAcik(false)
    setBekle(islem)
    try { return await api.post<T>('/api/yz/mesaj', { hesap_id: hid, klasor, uid: mesaj.uid, islem, ...ek }) }
    finally { setBekle('') }
  }

  const ozetle = async () => {
    try { sonuc({ baslik: cev('📝 Özet'), metin: (await yz<{ ozet: string }>('ozet')).ozet }) } catch (x) { hata(x) }
  }
  const taslak = async () => {
    const talimat = prompt(cev('Yanıtta ne söylensin? (boş bırakabilirsiniz)\nör. teşekkür et, cuma teslim edeceğimizi söyle'), '')
    if (talimat === null) return
    try {
      const r = await yz<{ html: string }>('taslak', { talimat })
      sessionStorage.setItem(YZ_TASLAK, JSON.stringify({ hid, uid: mesaj.uid, html: r.html }))
      git(`/yaz${q({ h: hid, k: klasor, uid: mesaj.uid, mod: 'yanitla' })}`)
    } catch (x) { hata(x) }
  }
  const takvimOner = async () => {
    try {
      const r = await yz<{ olay: TakvimOneri }>('takvim')
      if (!r.olay.bulundu) bildir(cev('Bu postada belirli bir tarih ve saat bulunamadı.'), 'uyari')
      else setTakvim({ ...r.olay, bitis: r.olay.bitis || '' })
    } catch (x) { hata(x) }
  }
  const cevir = async (dil: string) => {
    try { sonuc({ baslik: dil === 'tr' ? cev('🌐 Türkçesi') : cev('🌐 English'), metin: (await yz<{ metin: string }>('cevir', { dil })).metin }) } catch (x) { hata(x) }
  }
  const ajanla = async (a: Ajan) => {
    setAcik(false)
    setBekle('ajan')
    try {
      const r = await api.post<CalismaSonucu>(`/api/ajanlar/${a.id}/mesajla`, { hesap_id: hid, klasor, uid: mesaj.uid })
      onaySayiYenile()
      sonuc({ baslik: `${a.simge} ${a.ad}`, hata: r.durum === 'hata',
        metin: (r.durum === 'hata' ? r.hata ?? cev('Hata') : r.ozet || cev('Bitti.')) + (r.onay ? ('\n\n' + cev('⏳ {0} iş onayınızı bekliyor (Ajanlar › Onaylar).', r.onay)) : '') + ` · ${usd(r.tutar_usd)}` })
    } catch (x) { hata(x) } finally { setBekle('') }
  }
  const takvimeKaydet = async () => {
    if (!takvim) return
    try {
      await api.post('/api/takvim/olaylar', { baslik: takvim.baslik, baslangic: takvim.baslangic, bitis: takvim.bitis, tum_gun: takvim.tum_gun,
        yer: takvim.yer, aciklama: takvim.aciklama, katilimcilar: '' })
      setTakvim(null)
      bildir(cev('Takvime eklendi.'))
    } catch (x) { hataBildir(x) }
  }
  const tarihAlani = (alan: 'baslangic' | 'bitis') => (
    <input type={takvim!.tum_gun ? 'date' : 'datetime-local'} value={takvim![alan].slice(0, takvim!.tum_gun ? 10 : 16)}
      onChange={e => setTakvim({ ...takvim!, [alan]: e.target.value })} required={alan === 'baslangic'} />
  )

  return (
    <div className="acilir" ref={ref}>
      <button className="btn yz-btn" onClick={ac} disabled={!!bekle}>{bekle ? cev('✨ Çalışıyor…') : cev('✨ Yapay zekâ ▾')}</button>
      {acik && (
        <div className="acilir-menu yz-menu">
          <div className="menu-baslik">{cev('Bu posta için')}</div>
          <button onClick={ozetle}>{cev('📝 Özetle')}</button>
          <button onClick={taslak}>{cev('✍ Yanıt taslağı hazırla…')}</button>
          <button onClick={takvimOner}>{cev('📅 Takvime etkinlik öner')}</button>
          <button onClick={() => cevir('tr')}>{cev('🌐 Türkçeye çevir')}</button>
          <button onClick={() => cevir('en')}>{cev('🌐 İngilizceye çevir')}</button>
          <div className="menu-baslik">{cev('Ajanlarım')}</div>
          {ajanlar === null && <span className="ipucu menu-ic">{cev('Yükleniyor…')}</span>}
          {ajanlar?.filter(a => !a.hesap_id || a.hesap_id === hid).map(a => (
            <button key={a.id} onClick={() => ajanla(a)}>{a.simge} {a.ad} {cev('ile çalıştır')}</button>
          ))}
          <button className="vurgu" onClick={() => git(`/ajanlar/yeni${q({ h: hid, kimden: adres(mesaj.kimden) })}`)}>{cev('+ Bu postadan yeni ajan oluştur')}</button>
        </div>
      )}
      {takvim && (
        <Modal baslik={cev('📅 Takvime ekle')} kapat={() => setTakvim(null)}>
          <form onSubmit={e => { e.preventDefault(); takvimeKaydet() }}>
            <div className="izgara">
              <div className="alan tam"><label>{cev('Başlık')}</label><input value={takvim.baslik} onChange={e => setTakvim({ ...takvim, baslik: e.target.value })} required /></div>
              <div className="alan"><label>{cev('Başlangıç')}</label>{tarihAlani('baslangic')}</div>
              <div className="alan"><label>{cev('Bitiş')}</label>{tarihAlani('bitis')}</div>
              <label className="onay alan tam"><input type="checkbox" checked={takvim.tum_gun} onChange={e => setTakvim({ ...takvim, tum_gun: e.target.checked,
                baslangic: e.target.checked ? takvim.baslangic.slice(0, 10) : takvim.baslangic.slice(0, 10) + 'T09:00', bitis: '' })} /> {cev('Tüm gün')}</label>
              <div className="alan tam"><label>{cev('Yer')}</label><input value={takvim.yer} onChange={e => setTakvim({ ...takvim, yer: e.target.value })} /></div>
              <div className="alan tam"><label>{cev('Açıklama')}</label><textarea style={{ minHeight: 70 }} value={takvim.aciklama} onChange={e => setTakvim({ ...takvim, aciklama: e.target.value })} /></div>
            </div>
            <p className="ipucu">{cev('Yapay zekâ önerdi; kaydetmeden önce tarihi kontrol edin. Kimseye davet gönderilmez.')}</p>
            <div className="butonlar"><button type="button" className="btn" onClick={() => setTakvim(null)}>{cev('Vazgeç')}</button><button className="btn ana">{cev('Takvime ekle')}</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}
