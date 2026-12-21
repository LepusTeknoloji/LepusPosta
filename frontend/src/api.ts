// API istemcisi: her durum değiştiren istek X-LP başlığı taşır (CSRF), hatalar Türkçe mesajla fırlatılır.
import { cev, sunucu, YEREL } from './dil'

export class ApiHatasi extends Error {
  durum: number
  ham: string        // sunucunun gönderdiği (çevrilmemiş) ileti
  constructor(mesaj: string, durum: number, ham = mesaj) {
    super(mesaj)
    this.ham = ham
    this.durum = durum
  }
}

type Govde = Record<string, unknown> | FormData | undefined

async function istek<T>(yontem: string, yol: string, govde?: Govde): Promise<T> {
  const basliklar: Record<string, string> = { 'X-LP': '1' }
  let body: BodyInit | undefined
  if (govde instanceof FormData) body = govde
  else if (govde !== undefined) {
    basliklar['Content-Type'] = 'application/json'
    body = JSON.stringify(govde)
  }
  const r = await fetch(yol, { method: yontem, headers: basliklar, body, credentials: 'same-origin' })
  if (r.status === 401 && !yol.endsWith('/giris')) {
    window.dispatchEvent(new Event('lp-oturum-dustu'))
  }
  const metin = await r.text()
  let veri: unknown = null
  try { veri = metin ? JSON.parse(metin) : null } catch { veri = metin }
  if (!r.ok) {
    const hata = (veri && typeof veri === 'object' && 'hata' in veri) ? String((veri as { hata: unknown }).hata) : r.statusText
    throw new ApiHatasi(sunucu(hata) || cev('Hata {0}', r.status), r.status, hata)
  }
  return veri as T
}

export const api = {
  get: <T>(yol: string) => istek<T>('GET', yol),
  post: <T>(yol: string, govde?: Govde) => istek<T>('POST', yol, govde ?? {}),
  put: <T>(yol: string, govde?: Govde) => istek<T>('PUT', yol, govde ?? {}),
  patch: <T>(yol: string, govde?: Govde) => istek<T>('PATCH', yol, govde ?? {}),
  del: <T>(yol: string) => istek<T>('DELETE', yol),
}

/** Klasör listesi; sistem klasörlerinin adı seçili dilde. */
export const klasorleriAl = async (hid: number, tazele = false) =>
  (await api.get<Klasor[]>(`/api/hesaplar/${hid}/klasorler${tazele ? '?tazele=true' : ''}`))
    .map(k => k.tur || k.ad === 'INBOX' ? { ...k, etiket: sunucu(k.etiket) } : k)

export const q = (p: Record<string, string | number | boolean | undefined | null>) => {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v))
  const t = s.toString()
  return t ? '?' + t : ''
}

// ---- türler
export interface Kullanici { id: number; email: string; ad: string; unvan: string; telefon: string; imza: string; rol: 'yonetici' | 'kullanici'; firma: string; rehberde_goster: boolean; onay_epostasi?: boolean; dil: 'tr' | 'en' | null }
export interface Hesap { id: number; ad: string; email: string; kullanici: string; imap_host: string; imap_port: number; smtp_host: string; smtp_port: number; ad_denetimi: boolean; renk: string; birincil: boolean; sifre_var: boolean
  oto_sil_gun: number | null; oto_sil_kalici: boolean; oto_sil_son: string | null; oto_sil_son_sayi: number | null; oto_sil_hata: string | null
  spam_sil_gun: number | null; spam_sil_son: string | null; spam_sil_son_sayi: number | null; spam_sil_hata: string | null }
export interface Klasor { ad: string; gorunen: string; etiket: string; tur: string | null; d: string }
export interface Etiket { id: number; ad: string; renk: string; anahtar: string }
export interface MesajOzet { uid: number; kimden: string; kimden_adres?: string; kime: string; konu: string; tarih: string | null; okundu: boolean; yanitlandi: boolean; ekli: boolean; davet: boolean; etiketler: string[]; onizleme?: string }
export interface Liste { mesajlar: MesajOzet[]; toplam: number; sayfa: number; sayfa_sayisi: number }
export interface Ek { i: number; ad: string; tur: string; boyut: number }
export interface Davet { yontem: string; baslik: string; zaman: string; yer: string; duzenleyen: string; toplanti?: string }
export interface Mesaj { uid: number; klasor: string; kimden: string; kime: string; cc: string; konu: string; tarih: string | null; duz: string; html: string | null; ekler: Ek[]; davetler: Davet[]; etiketler: string[] }
export interface Kural { id: number; hesap_id: number; ad: string; alan: string; deger: string; eylem: string; hedef: string | null; okundu: boolean; aktif: boolean }
export interface Kisi { id: number; ad: string; email: string; telefon: string; firma: string; unvan: string; etiket: string; notlar: string }
export interface RehberKisi { id: number; ad: string; email: string; unvan: string; telefon: string; cevrimici: boolean }
export interface Oneri { grup: string; ad: string; email: string }

export const basHarfler = (ad: string) =>
  (ad || '?').replace(/[<>"]/g, '').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(s => s[0].toLocaleUpperCase('tr')).join('')

const RENKLER = ['#0ea5e9', '#f97316', '#8b5cf6', '#ef4444', '#16a34a', '#d946ef', '#f59e0b', '#156f8a']
export const kisiRengi = (s: string) => RENKLER[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % RENKLER.length]

export const boyut = (n: number) => {
  for (const b of ['B', 'KB', 'MB']) { if (n < 1024) return `${n.toFixed(0)} ${b}`; n /= 1024 }
  return `${n.toFixed(1)} GB`
}

export const kisaTarih = (s: string | null) => {
  if (!s) return ''
  const d = new Date(s), bugun = new Date()
  if (d.toDateString() === bugun.toDateString()) return d.toLocaleTimeString(YEREL, { hour: '2-digit', minute: '2-digit' })
  const dun = new Date(bugun.getTime() - 864e5)
  if (d.toDateString() === dun.toDateString()) return cev('Dün')
  if (d.getFullYear() === bugun.getFullYear()) return d.toLocaleDateString(YEREL, { day: 'numeric', month: 'short' })
  return d.toLocaleDateString(YEREL)
}

// ---- yapay zekâ ve ajanlar
export type Tetik = 'yeni_posta' | 'zamanli' | 'elle' | 'kural'
export interface AjanForm {
  ad: string; simge: string; talimat: string; ek_bilgi: string; hesap_id: number | null; klasor: string
  tetik: Tetik; suzgec_alan: '' | 'kimden' | 'konu'; suzgec_deger: string
  zaman_tur: 'her_gun' | 'hafta_ici' | 'haftalik' | 'dakika'; zaman_saat: string; zaman_gun: number; zaman_dakika: number
  tatil_atla: boolean; araclar: string[]; aktif: boolean
}
export interface Ajan extends AjanForm {
  id: number; son_calisma: string | null; sonraki: string | null; zaman_metni: string
  hesap?: string; bu_ay_usd?: number; bu_ay_calisma?: number; bekleyen?: number
  son?: { durum: string; posta_sayisi: number; ozet: string; hata: string | null; baslangic: string } | null
}
export interface AjanlarYanit {
  ajanlar: Ajan[]
  ozet: { etkin: number; bu_ay_calisma: number; bu_ay_usd: number; sinir: number; model: string; bagli: boolean; bekleyen: number }
  izinler: Record<string, { ad: string; risk: string }>
}
export interface Adim { tur: 'dusunce' | 'arac'; zaman: string; metin?: string; ad?: string; girdi?: string; sonuc?: string; hata?: boolean }
export interface CalismaSonucu { id: number | null; durum: string; ozet: string; hata: string | null; adimlar: Adim[]; tutar_usd: number; onay: number }
export interface Calisma { id: number; tetik: string; deneme: boolean; baslangic: string; bitis: string | null; durum: string; posta_sayisi: number; ozet: string; adimlar: Adim[]; tutar_usd: string; hata: string | null }
export interface Onay {
  id: number; ajan_id: number | null; ajan_ad: string | null; simge: string | null; tur: 'gonder' | 'takvim'; baslik: string
  veri: Record<string, any>; durum: string; olusturma: string; karar_zamani: string | null // eslint-disable-line @typescript-eslint/no-explicit-any
}
export interface Bildirim { id: number; baslik: string; metin: string; baglanti: string; okundu: boolean; olusturma: string }

export const usd = (n: number | string | undefined | null) => {
  const v = Number(n || 0)
  return v === 0 ? '$0' : v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`
}

// ---- yapılacaklar
export interface Gorev {
  id: number; baslik: string; notlar: string; liste_id: number | null; liste_ad?: string | null; liste_renk?: string | null
  tarih: string | null; saat: string | null; takvimde: boolean; onemli: boolean; hatirlatma_dk: number | null
  tamam: boolean; tamam_zamani: string | null
  posta_hesap_id: number | null; posta_klasor: string | null; posta_uid: number | null; posta_konu: string | null; posta_kimden: string | null
}
export interface GorevListe { id: number; ad: string; renk: string; sayi?: number }
export interface GorevOzet { bugun: number; yaklasan: number; tumu: number; geciken: number; listeler: GorevListe[]; bugun_tarih: string }
export type GorevForm = Pick<Gorev, 'baslik' | 'notlar' | 'liste_id' | 'tarih' | 'saat' | 'takvimde' | 'onemli' | 'hatirlatma_dk'>
  & Partial<Pick<Gorev, 'id' | 'tamam' | 'posta_hesap_id' | 'posta_klasor' | 'posta_uid' | 'posta_konu' | 'posta_kimden'>>

export const gunAdi = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso + 'T00:00:00'), b = new Date(); b.setHours(0, 0, 0, 0)
  const fark = Math.round((+d - +b) / 864e5)
  if (fark === 0) return cev('bugün')
  if (fark === 1) return cev('yarın')
  if (fark === -1) return cev('dün')
  if (fark > 1 && fark < 7) return d.toLocaleDateString(YEREL, { weekday: 'long' })
  return d.toLocaleDateString(YEREL, { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== b.getFullYear() ? { year: 'numeric' } : {}) })
}
