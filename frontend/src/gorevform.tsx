// Görev ayrıntı formu: Yapılacaklar sağ paneli, postadan görev ve takvimden görev penceresi.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, q, type Gorev, type GorevForm, type GorevListe } from './api'
import { Modal } from './bilesenler'
import { useDurum } from './durum'
import { cev } from './dil'

export const HATIRLATMA: [number | null, string][] = [[null, cev('Yok')], [0, cev('Zamanında')], [15, cev('15 dk önce')], [60, cev('1 saat önce')], [1440, cev('1 gün önce')]]
export const bosGorev = (x: Partial<GorevForm> = {}): GorevForm => ({ baslik: '', notlar: '', liste_id: null, tarih: null, saat: null,
  takvimde: false, onemli: false, hatirlatma_dk: null, ...x })

export function GorevFormu({ ilk, listeler, kaydedildi, kapat }: {
  ilk: GorevForm; listeler: GorevListe[]; kaydedildi: (g: Gorev | null) => void; kapat?: () => void
}) {
  const { hataBildir, bildir, hesapSec, onaySayiYenile } = useDurum()
  const git = useNavigate()
  const [f, setF] = useState<GorevForm>(ilk)
  const [bekle, setBekle] = useState(false)
  useEffect(() => setF(ilk), [ilk])
  const d = (x: Partial<GorevForm>) => setF(v => ({ ...v, ...x }))

  const kaydet = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setBekle(true)
    try {
      const g = await api[f.id ? 'put' : 'post']<Gorev>(f.id ? `/api/gorevler/${f.id}` : '/api/gorevler', { ...f })
      bildir(f.id ? cev('Görev kaydedildi.') : cev('Görev eklendi.'))
      onaySayiYenile()
      kaydedildi(g)
    } catch (x) { hataBildir(x) } finally { setBekle(false) }
  }
  const tamam = async () => {
    if (!f.id) return
    try { const g = await api.patch<Gorev>(`/api/gorevler/${f.id}/tamam`, { tamam: !f.tamam }); onaySayiYenile(); kaydedildi(g) } catch (x) { hataBildir(x) }
  }
  const sil = async () => {
    if (!f.id || !confirm(cev('Görev silinsin mi?'))) return
    try { await api.del(`/api/gorevler/${f.id}`); onaySayiYenile(); kaydedildi(null) } catch (x) { hataBildir(x) }
  }
  const postayaGit = () => {
    if (!f.posta_hesap_id) return
    hesapSec(f.posta_hesap_id)
    git(`/posta${q({ k: f.posta_klasor || 'INBOX', uid: f.posta_uid })}`)
  }

  return (
    <form onSubmit={kaydet} className="gorev-formu">
      <div className="alan"><label>{cev('Başlık *')}</label><input value={f.baslik} onChange={e => d({ baslik: e.target.value })} maxLength={300} required autoFocus={!f.id} /></div>
      <div className="alan"><label>{cev('Not')}</label><textarea value={f.notlar} onChange={e => d({ notlar: e.target.value })} maxLength={10000} style={{ minHeight: 90 }} /></div>
      <div className="izgara">
        <div className="alan"><label>{cev('Tarih')}</label><input type="date" value={f.tarih ?? ''} onChange={e => d(e.target.value ? { tarih: e.target.value } : { tarih: null, saat: null, takvimde: false, hatirlatma_dk: null })} /></div>
        <div className="alan"><label>{cev('Saat')}</label><input type="time" value={f.saat ?? ''} disabled={!f.tarih} onChange={e => d({ saat: e.target.value || null })} /></div>
        <div className="alan"><label>{cev('Liste')}</label>
          <select value={f.liste_id ?? ''} onChange={e => d({ liste_id: Number(e.target.value) || null })}>
            <option value="">{cev('Listesiz')}</option>{listeler.map(l => <option key={l.id} value={l.id}>{l.ad}</option>)}
          </select></div>
        <div className="alan"><label>{cev('Hatırlatma')}</label>
          <select value={f.hatirlatma_dk ?? ''} disabled={!f.tarih} onChange={e => d({ hatirlatma_dk: e.target.value === '' ? null : Number(e.target.value) })}>
            {HATIRLATMA.map(([v, y]) => <option key={String(v)} value={v ?? ''}>{y}</option>)}
          </select></div>
      </div>
      <label className="satir2"><span><b>{cev('Takvimde göster')}</b><small>{f.tarih ? cev('Takvimde kesik çizgili kutu olarak görünür; tamamlanınca üstü çizilir.') : cev('Önce bir tarih seçin.')}</small></span>
        <input type="checkbox" className="anahtar-kutu2" checked={f.takvimde} disabled={!f.tarih} onChange={e => d({ takvimde: e.target.checked })} /></label>
      <label className="satir2"><span><b>{cev('Önemli')}</b></span><input type="checkbox" className="anahtar-kutu2" checked={f.onemli} onChange={e => d({ onemli: e.target.checked })} /></label>
      {f.hatirlatma_dk !== null && f.tarih && <p className="ipucu" style={{ margin: '4px 0' }}>{cev('Hatırlatma uygulamada ve (Profil › Yapay zekâ\'da kapatmadıysanız) e-postayla gelir')}{f.saat ? '' : cev('; saat yoksa 09:00 esas alınır')}.</p>}
      {f.posta_uid && <div className="bag">{cev('📧 Postadan:')} <a onClick={postayaGit}><b>{f.posta_konu || cev('(konu yok)')}</b></a>{f.posta_kimden && ` · ${f.posta_kimden}`}</div>}
      <div className="butonlar">
        {f.id && <button type="button" className="btn kirmizi" style={{ marginRight: 'auto' }} onClick={sil}>{cev('Sil')}</button>}
        {kapat && <button type="button" className="btn" onClick={kapat}>{cev('Vazgeç')}</button>}
        {f.id && <button type="button" className="btn" onClick={tamam}>{f.tamam ? cev('↺ Geri al') : cev('✓ Tamamlandı')}</button>}
        <button className="btn ana" disabled={bekle}>{f.id ? cev('Kaydet') : cev('Görev ekle')}</button>
      </div>
    </form>
  )
}

/** Yapılacaklar dışından (posta, takvim) görev açma/ekleme penceresi. */
export function GorevModal({ gorevId, ilk, kapat, degisti }: { gorevId?: number; ilk?: Partial<GorevForm>; kapat: () => void; degisti?: () => void }) {
  const { hataBildir } = useDurum()
  const [listeler, setListeler] = useState<GorevListe[]>([])
  const [f, setF] = useState<GorevForm | null>(gorevId ? null : bosGorev(ilk))
  useEffect(() => {
    api.get<{ listeler: GorevListe[] }>('/api/gorevler/ozet').then(r => setListeler(r.listeler)).catch(() => {})
    if (gorevId) api.get<Gorev>(`/api/gorevler/${gorevId}`).then(setF).catch(e => { hataBildir(e); kapat() })
  }, [gorevId]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal baslik={gorevId ? cev('Görev') : cev('✓ Yapılacaklara ekle')} kapat={kapat}>
      {f ? <GorevFormu ilk={f} listeler={listeler} kapat={kapat} kaydedildi={() => { degisti?.(); kapat() }} /> : <p className="ipucu">{cev('Yükleniyor…')}</p>}
    </Modal>
  )
}
