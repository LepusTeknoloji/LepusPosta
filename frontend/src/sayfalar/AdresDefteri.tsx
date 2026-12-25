import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, basHarfler, kisiRengi, q, type Kisi, type RehberKisi } from '../api'
import { Modal } from '../bilesenler'
import { useDurum } from '../durum'
import { cev, YEREL } from '../dil'

type Sekme = 'kisiler' | 'rehber' | 'sik'
interface Sik { email: string; ad: string; sayi: number; son: string }
const BOS: Partial<Kisi> = { ad: '', email: '', telefon: '', firma: '', unvan: '', etiket: '', notlar: '' }

export default function AdresDefteri() {
  const { kullanici, bildir, hataBildir } = useDurum()
  const git = useNavigate()
  const [sekme, setSekme] = useState<Sekme>('kisiler')
  const [arama, setArama] = useState('')
  const [kisiler, setKisiler] = useState<Kisi[]>([])
  const [rehber, setRehber] = useState<RehberKisi[]>([])
  const [sik, setSik] = useState<Sik[]>([])
  const [sayilar, setSayilar] = useState({ kisilerim: 0, rehber: 0, sik: 0 })
  const [form, setForm] = useState<Partial<Kisi> | null>(null)
  const dosya = useRef<HTMLInputElement>(null)

  const yukle = useCallback(() => {
    const p = q({ q: arama })
    api.get<typeof sayilar>('/api/kisiler/sayilar').then(setSayilar).catch(() => {})
    if (sekme === 'kisiler') api.get<Kisi[]>('/api/kisiler' + p).then(setKisiler).catch(hataBildir)
    if (sekme === 'rehber') api.get<RehberKisi[]>('/api/kisiler/rehber' + p).then(setRehber).catch(hataBildir)
    if (sekme === 'sik') api.get<Sik[]>('/api/kisiler/sik' + p).then(setSik).catch(hataBildir)
  }, [sekme, arama, hataBildir])
  useEffect(() => { const t = setTimeout(yukle, 200); return () => clearTimeout(t) }, [yukle])

  const yaz = (email: string, ad = '') => git(`/yaz${q({ kime: ad ? `${ad.replace(/[",<>]/g, '')} <${email}>` : email })}`)
  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      if (form?.id) await api.put(`/api/kisiler/${form.id}`, form)
      else await api.post('/api/kisiler', form ?? {})
      bildir(cev('Kişi kaydedildi.'))
      setForm(null)
      yukle()
    } catch (x) { hataBildir(x) }
  }
  const alan = kullanici?.email.split('@')[1]

  const Satir = ({ ad, email, alt, rozet, cevrimici, eylem }: { ad: string; email: string; alt: string; rozet?: string; cevrimici?: boolean; eylem: React.ReactNode }) => (
    <div className="kisi">
      <div className="avatar k" style={{ ['--r' as string]: kisiRengi(email) }}>{basHarfler(ad || email)}</div>
      <div className="bilgi"><b>{ad || email}{rozet && <span className="rozet-k">{rozet}</span>}{cevrimici && <span className="cevrimici" title={cev('Son 10 dakikada etkin')} />}</b><small>{alt}</small></div>
      <div className="eylem">{eylem}</div>
    </div>
  )

  return (
    <div className="sayfa">
      <div className="kart">
        <div className="kart-ust">
          <h3>{cev('Adres defteri')}</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input ref={dosya} type="file" accept=".vcf,text/vcard" hidden onChange={async e => {
              const d = e.target.files?.[0]
              if (!d) return
              const fd = new FormData(); fd.append('dosya', d)
              try { const r = await api.post<{ okunan: number; eklenen: number }>('/api/kisiler/vcard', fd); bildir(cev('{0} kişi okundu, {1} yeni kişi eklendi.', r.okunan, r.eklenen)); yukle() }
              catch (x) { hataBildir(x) } finally { e.target.value = '' }
            }} />
            <button className="btn" onClick={() => dosya.current?.click()}>{cev('⇩ vCard içe aktar')}</button>
            <a className="btn" href="/api/kisiler/vcard">{cev('⇧ Dışa aktar')}</a>
            <button className="btn ana" onClick={() => setForm({ ...BOS })}>{cev('+ Kişi ekle')}</button>
          </div>
        </div>
        <div className="sekme-cubuk">
          <button className={sekme === 'kisiler' ? 'secili' : ''} onClick={() => setSekme('kisiler')}>{cev('Kişilerim')} <span className="say">{sayilar.kisilerim}</span></button>
          <button className={sekme === 'rehber' ? 'secili' : ''} onClick={() => setSekme('rehber')}>{cev('Firma rehberi')} <span className="say">{sayilar.rehber}</span></button>
          <button className={sekme === 'sik' ? 'secili' : ''} onClick={() => setSekme('sik')}>{cev('Sık yazışılanlar')} <span className="say">{sayilar.sik}</span></button>
        </div>
        {sekme === 'rehber' && <p className="ipucu" style={{ marginTop: 0 }}>@{alan} {cev('adresiyle LepusPosta’ya giriş yapmış kişiler. Unvan ve telefonu herkes kendi Profilinden düzenler.')}</p>}
        <input className="arama" value={arama} onChange={e => setArama(e.target.value)} placeholder={cev('Ad, e-posta, firma ara…')} />

        {sekme === 'kisiler' && (kisiler.length ? kisiler.map(k => (
          <Satir key={k.id} ad={k.ad} email={k.email} rozet={k.etiket} alt={[k.email, k.firma, k.unvan, k.telefon].filter(Boolean).join(' · ')}
            eylem={<><button className="btn kucuk ana" onClick={() => yaz(k.email, k.ad)}>{cev('✉ Yaz')}</button><button className="btn kucuk" onClick={() => setForm(k)}>{cev('Düzenle')}</button></>} />
        )) : <p className="bos-yazi">{arama ? cev('Sonuç yok.') : cev('Henüz kişi yok. “+ Kişi ekle” ya da vCard içe aktarın.')}</p>)}

        {sekme === 'rehber' && rehber.map(k => (
          <Satir key={k.id} ad={k.ad} email={k.email} cevrimici={k.cevrimici} alt={[k.email, k.unvan, k.telefon].filter(Boolean).join(' · ')}
            eylem={<><button className="btn kucuk ana" onClick={() => yaz(k.email, k.ad)}>{cev('✉ Yaz')}</button>
              <button className="btn kucuk" onClick={() => git(`/takvim${q({ davet: k.email })}`)}>{cev('📅 Toplantı')}</button></>} />
        ))}

        {sekme === 'sik' && sik.map(k => (
          <Satir key={k.email} ad={k.ad} email={k.email} alt={cev('{0} · {1} kez · son {2}', k.email, k.sayi, new Date(k.son).toLocaleDateString(YEREL))}
            eylem={<><button className="btn kucuk ana" onClick={() => yaz(k.email, k.ad)}>{cev('✉ Yaz')}</button>
              <button className="btn kucuk" onClick={() => setForm({ ...BOS, ad: k.ad, email: k.email })}>{cev('Kişilere ekle')}</button></>} />
        ))}
      </div>

      {form && (
        <Modal baslik={form.id ? cev('Kişiyi düzenle') : cev('Yeni kişi')} kapat={() => setForm(null)}>
          <form onSubmit={kaydet}>
            <div className="izgara">
              <div className="alan"><label>{cev('Ad soyad')}</label><input value={form.ad} onChange={e => setForm({ ...form, ad: e.target.value })} autoFocus /></div>
              <div className="alan"><label>{cev('E-posta *')}</label><input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required /></div>
              <div className="alan"><label>{cev('Telefon')}</label><input value={form.telefon} onChange={e => setForm({ ...form, telefon: e.target.value })} /></div>
              <div className="alan"><label>{cev('Firma')}</label><input value={form.firma} onChange={e => setForm({ ...form, firma: e.target.value })} /></div>
              <div className="alan"><label>{cev('Unvan')}</label><input value={form.unvan} onChange={e => setForm({ ...form, unvan: e.target.value })} /></div>
              <div className="alan"><label>{cev('Grup')}</label><input value={form.etiket} onChange={e => setForm({ ...form, etiket: e.target.value })} placeholder={cev('ör. Müşteri, Tedarikçi')} /></div>
              <div className="alan tam"><label>{cev('Not')}</label><textarea style={{ minHeight: 70 }} value={form.notlar} onChange={e => setForm({ ...form, notlar: e.target.value })} /></div>
            </div>
            <div className="butonlar">
              {form.id && <button type="button" className="btn kirmizi" style={{ marginRight: 'auto' }} onClick={async () => {
                if (!confirm(cev('Kişi silinsin mi?'))) return
                try { await api.del(`/api/kisiler/${form.id}`); setForm(null); yukle() } catch (x) { hataBildir(x) }
              }}>{cev('Sil')}</button>}
              <button type="button" className="btn" onClick={() => setForm(null)}>{cev('Vazgeç')}</button>
              <button className="btn ana">{cev('Kaydet')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
