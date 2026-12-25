import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, type Etiket, type Hesap, type Kullanici } from './api'
import { dil, dilSec } from './dil'

type BildirimTur = 'tamam' | 'hata' | 'uyari'
interface Bildirim { id: number; tur: BildirimTur; metin: string }

interface Durum {
  kullanici: Kullanici | null
  hesaplar: Hesap[]
  hesap: Hesap | null                 // seçili posta hesabı
  hesapSec: (id: number) => void
  okunmamis: Record<string, number | null>
  okunmamisYenile: () => void
  okunmamisAzalt: (hid: number) => void
  etiketler: Etiket[]
  etiketleriYenile: () => Promise<void>
  yenile: () => Promise<void>
  cikis: () => Promise<void>
  bildir: (metin: string, tur?: BildirimTur) => void
  hataBildir: (e: unknown) => void
  yukleniyor: boolean
  onaySayi: number                    // ajanların onay bekleyen işleri
  bildirimSayi: number
  gorevSayi: number                   // bugün + gecikmiş açık görev
  onaySayiYenile: () => void
}

const Baglam = createContext<Durum | null>(null)
const HESAP_ANAHTARI = 'lp_hesap'

/** Telefon uygulamasının içinde açıksa (WebView) ona haber verir: çıkışta ve oturum düşünce native giriş ekranı açılır. */
function telefona(ileti: object) {
  const w = window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }
  w.ReactNativeWebView?.postMessage(JSON.stringify(ileti))
}

export function DurumSaglayici({ children }: { children: ReactNode }) {
  const [kullanici, setKullanici] = useState<Kullanici | null>(null)
  const [hesaplar, setHesaplar] = useState<Hesap[]>([])
  // ?h=<hesap>: telefon bildiriminden gelen bağlantı o hesabı seçer
  const [seciliId, setSeciliId] = useState<number | null>(() => {
    const h = Number(new URLSearchParams(location.search).get('h'))
    if (h) localStorage.setItem(HESAP_ANAHTARI, String(h))
    return h || Number(localStorage.getItem(HESAP_ANAHTARI)) || null
  })
  const [okunmamis, setOkunmamis] = useState<Record<string, number | null>>({})
  const [etiketler, setEtiketler] = useState<Etiket[]>([])
  const [bildirimler, setBildirimler] = useState<Bildirim[]>([])
  const [yukleniyor, setYukleniyor] = useState(true)
  const [sayilar, setSayilar] = useState({ bekleyen: 0, bildirim: 0, gorev: 0 })
  const onaySayiYenile = useCallback(() => {
    api.get<{ bekleyen: number; bildirim: number; gorev: number }>('/api/onaylar/sayi').then(setSayilar).catch(() => {})
  }, [])

  const bildir = useCallback((metin: string, tur: BildirimTur = 'tamam') => {
    const id = Date.now() + Math.random()
    setBildirimler(b => [...b, { id, tur, metin }])
    if (tur === 'tamam') setTimeout(() => setBildirimler(b => b.filter(x => x.id !== id)), 4500)
  }, [])
  const hataBildir = useCallback((e: unknown) => bildir(e instanceof Error ? e.message : String(e), 'hata'), [bildir])

  const yenile = useCallback(async () => {
    try {
      const r = await api.get<{ kullanici: Kullanici; hesaplar: Hesap[] }>('/api/ben')
      // Kullanıcının kayıtlı dili bu tarayıcıdakinden farklıysa ona geç; hiç seçmemişse tarayıcınınki kaydedilir.
      if (r.kullanici.dil) dilSec(r.kullanici.dil)
      else await api.put('/api/profil/dil', { dil }).then(() => { r.kullanici.dil = dil }).catch(() => {})
      setKullanici(r.kullanici)
      setHesaplar(r.hesaplar)
    } catch {
      setKullanici(null)
      setHesaplar([])
    } finally {
      setYukleniyor(false)
    }
  }, [])

  const etiketleriYenile = useCallback(async () => {
    setEtiketler(await api.get<Etiket[]>('/api/etiketler'))
  }, [])

  const okunmamisYenile = useCallback(() => {
    api.get<Record<string, number | null>>('/api/okunmamis').then(setOkunmamis).catch(() => {})
  }, [])

  const okunmamisAzalt = useCallback((hid: number) => {
    setOkunmamis(o => ({ ...o, [hid]: Math.max(0, (o[hid] ?? 1) - 1) }))
  }, [])

  useEffect(() => { yenile() }, [yenile])
  useEffect(() => {
    if (!kullanici) return
    etiketleriYenile().catch(() => {})
    okunmamisYenile()
    onaySayiYenile()
    const t = setInterval(okunmamisYenile, 120_000)
    const t2 = setInterval(onaySayiYenile, 60_000)
    return () => { clearInterval(t); clearInterval(t2) }
  }, [kullanici, etiketleriYenile, okunmamisYenile, onaySayiYenile])
  useEffect(() => {
    const dustu = () => { setKullanici(null); telefona({ tip: 'oturum', sonra: location.pathname + location.search }) }
    window.addEventListener('lp-oturum-dustu', dustu)
    return () => window.removeEventListener('lp-oturum-dustu', dustu)
  }, [])

  const hesap = useMemo(() => {
    const kullanilir = hesaplar.filter(h => h.sifre_var)
    return kullanilir.find(h => h.id === seciliId) ?? kullanilir[0] ?? null
  }, [hesaplar, seciliId])

  const hesapSec = useCallback((id: number) => {
    localStorage.setItem(HESAP_ANAHTARI, String(id))
    setSeciliId(id)
  }, [])

  const cikis = useCallback(async () => {
    await api.post('/api/cikis').catch(() => {})
    setKullanici(null)
    telefona({ tip: 'cikis' })
  }, [])

  const deger: Durum = { kullanici, hesaplar, hesap, hesapSec, okunmamis, okunmamisYenile, okunmamisAzalt, etiketler,
    etiketleriYenile, yenile, cikis, bildir, hataBildir, yukleniyor,
    onaySayi: sayilar.bekleyen, bildirimSayi: sayilar.bildirim, gorevSayi: sayilar.gorev, onaySayiYenile }

  return (
    <Baglam.Provider value={deger}>
      {children}
      <div className="bildirimler">
        {bildirimler.map(b => (
          <div key={b.id} className={`bildirim ${b.tur}`} onClick={() => setBildirimler(x => x.filter(y => y.id !== b.id))}>{b.metin}</div>
        ))}
      </div>
    </Baglam.Provider>
  )
}

export function useDurum() {
  const d = useContext(Baglam)
  if (!d) throw new Error('DurumSaglayici yok')
  return d
}
