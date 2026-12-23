// Ek modüller: ana koda girmeden ayrı kurulan, lisansla açılan paketler.
// Modül kendi ön yüzünü bir ES modülü (index.js) olarak getirir: export default function bagla(el, baglam) { ... }
//   Dönüş: kapat() ya da { kapat(), guncelle(yol, arama) }. guncelle varsa adres değişince modül yeniden kurulmaz, yalnız bu çağrılır.
//   export const tamSayfa = true: modül posta ekranı gibi tüm genişliği kullanır.
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, q } from './api'
import { cev, dil } from './dil'
import { useDurum } from './durum'

export interface ModulOzet { ad: string; baslik: string; surum: string; menu: { baslik: string; yol: string; simge?: string }[]; on_yuz: string | null }

let onbellek: Promise<ModulOzet[]> | null = null
export function modulleriYenile() { onbellek = null }

export function useModuller(): ModulOzet[] {
  const [m, setM] = useState<ModulOzet[]>([])
  useEffect(() => {
    onbellek ??= api.get<ModulOzet[]>('/api/moduller').catch(() => [])
    onbellek.then(setM)
  }, [])
  return m
}

interface Kurulu { kapat?: () => void; guncelle?: (yol: string, arama: string) => void }
type Bagla = (el: HTMLElement, baglam: Record<string, unknown>) => void | (() => void) | Kurulu

export function ModulSayfasi() {
  const { ad = '' } = useParams()
  const yer = useLocation()
  const git = useNavigate()
  const { kullanici, bildir, hataBildir } = useDurum()
  const moduller = useModuller()
  const kap = useRef<HTMLDivElement>(null)
  const [hata, setHata] = useState('')
  const [tam, setTam] = useState(false)
  const [kurulum, setKurulum] = useState(0)        // guncelle() vermeyen modülü adres değişince yeniden kurmak için
  const m = moduller.find(x => x.ad === ad)
  const altYol = yer.pathname.slice(`/m/${ad}`.length) || '/'
  const kurulu = useRef<Kurulu | null>(null)
  const simdi = useRef({ yol: altYol, arama: yer.search, git, kullanici })
  simdi.current = { yol: altYol, arama: yer.search, git, kullanici }
  const verilen = useRef('')                       // modülün bildiği adres

  useEffect(() => {
    if (!m?.on_yuz || !kap.current) return
    let iptal = false
    const el = kap.current
    setHata('')
    import(/* @vite-ignore */ m.on_yuz).then((mod: { default: Bagla; tamSayfa?: boolean }) => {
      if (iptal) return
      setTam(!!mod.tamSayfa)
      const { yol, arama, kullanici } = simdi.current
      verilen.current = yol + arama
      const r = mod.default(el, { api, q, kullanici, bildir, hataBildir, dil, yol, arama,
        git: (y: string) => simdi.current.git(`/m/${ad}${y}`) })
      kurulu.current = typeof r === 'function' ? { kapat: r } : r ?? {}
    }).catch(e => setHata(cev('Modül yüklenemedi: {0}', e instanceof Error ? e.message : e)))
    return () => { iptal = true; kurulu.current?.kapat?.(); kurulu.current = null; el.replaceChildren() }
  }, [m?.on_yuz, ad, kurulum, bildir, hataBildir])

  useEffect(() => {
    if (!kurulu.current || verilen.current === altYol + yer.search) return
    verilen.current = altYol + yer.search
    if (kurulu.current.guncelle) kurulu.current.guncelle(altYol, yer.search)
    else setKurulum(n => n + 1)
  }, [altYol, yer.search])

  if (!moduller.length) return <div className="sayfa" />
  if (!m) return <div className="sayfa"><div className="kart">{cev('Bu modül kurulu ya da açık değil.')}</div></div>
  return <div className={tam ? 'modul-tam' : 'sayfa modul-sayfa'}>{hata && <div className="kart">{hata}</div>}<div ref={kap} /></div>
}

interface YonetimModul extends ModulOzet {
  aciklama: string; kaynak: string; lisans_gerekli: boolean; etkin: boolean; calisiyor: boolean
  lisans: { musteri?: string; bitis?: string; no?: string } | null
}

/** Yönetim › Ek modüller içinde (gomulu) ya da tek başına sayfa olarak. */
export function ModulYonetimi({ gomulu = false }: { gomulu?: boolean }) {
  const { kullanici, bildir, hataBildir } = useDurum()
  const [v, setV] = useState<{ moduller: YonetimModul[]; hatalar: Record<string, string>; dizin: string } | null>(null)
  const [lisans, setLisans] = useState<Record<string, string>>({})
  const yukle = () => { api.get<typeof v>('/api/moduller/yonetim').then(setV).catch(hataBildir) }
  useEffect(yukle, [hataBildir])
  if (kullanici?.rol !== 'yonetici') return <div className={gomulu ? '' : 'sayfa'}><div className="kart">{cev('Bu sayfa yalnız yöneticiler içindir.')}</div></div>
  const ac = async (m: YonetimModul) => {
    try {
      await api.post(`/api/moduller/${m.ad}/ac`, { lisans: lisans[m.ad] ?? '' })
      bildir(cev('{0} açıldı.', m.baslik)); modulleriYenile(); setLisans({ ...lisans, [m.ad]: '' }); yukle()
    } catch (x) { hataBildir(x) }
  }
  const kapat = async (m: YonetimModul) => {
    if (!confirm(cev('{0} kapatılsın mı? Verisi silinmez.', m.baslik))) return
    try { await api.post(`/api/moduller/${m.ad}/kapat`); modulleriYenile(); yukle() } catch (x) { hataBildir(x) }
  }
  const ic = (
      <div className="kart">
        <h3>{cev('Ek modüller')}</h3>
        <p className="ipucu" style={{ marginTop: 0 }}>{cev('Ek modüller ayrı kurulur ve lisans anahtarıyla açılır. Kurulum klasörü:')} <code>{v?.dizin}</code></p>
        {v && !v.moduller.length && <p>{cev('Kurulu ek modül yok.')}</p>}
        {v?.moduller.map(m => (
          <div key={m.ad} className="kart" style={{ marginTop: 12 }}>
            <div className="kart-ust"><h3>{m.baslik} <small>{m.surum}</small></h3>
              <span className="durum">{m.calisiyor ? cev('Açık') : m.etkin ? cev('Lisans geçersiz') : cev('Kapalı')}</span></div>
            {m.aciklama && <p>{m.aciklama}</p>}
            {m.lisans && <p className="ipucu">{cev('Lisans:')} {m.lisans.musteri ?? '—'}{m.lisans.no ? ` · ${m.lisans.no}` : ''} {cev('· bitiş')} {m.lisans.bitis ?? cev('süresiz')}</p>}
            <div className="butonlar" style={{ justifyContent: 'flex-start' }}>
              {m.lisans_gerekli && <input style={{ flex: 1 }} placeholder={cev('Lisans anahtarı (LPL1…)')} value={lisans[m.ad] ?? ''}
                onChange={e => setLisans({ ...lisans, [m.ad]: e.target.value })} />}
              <button className="btn ana" onClick={() => ac(m)}>{m.calisiyor ? cev('Lisansı yenile') : cev('Aç')}</button>
              {m.etkin && <button className="btn kirmizi" onClick={() => kapat(m)}>{cev('Kapat')}</button>}
            </div>
          </div>
        ))}
        {v && Object.entries(v.hatalar).map(([yol, h]) => <p key={yol} className="ipucu" style={{ color: 'var(--kirmizi, #b91c1c)' }}>{yol}: {h}</p>)}
      </div>
  )
  return gomulu ? ic : <div className="sayfa">{ic}</div>
}

