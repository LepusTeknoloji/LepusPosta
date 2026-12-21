// Arayüz dili. Seçim Profil'de ve giriş ekranında; tarayıcıda da saklanır ki ilk çizim doğru dilde gelsin.
// Metinler kodda Türkçe durur: cev('Kaydet'), cev('{0} ileti silindi', n). İngilizcesi sozluk.ts'te.
import { ARAYUZ, SUNUCU } from './sozluk'

export type Dil = 'tr' | 'en'
const ANAHTAR = 'lp_dil'

const ilkDil = (): Dil => {
  const s = localStorage.getItem(ANAHTAR)
  if (s === 'tr' || s === 'en') return s
  return navigator.language.toLowerCase().startsWith('tr') ? 'tr' : 'en'
}
export const dil: Dil = ilkDil()
export const YEREL = dil === 'en' ? 'en-GB' : 'tr-TR'
document.documentElement.lang = dil

/** Dili saklar ve sayfayı yeniden yükler (sabit listeler de yeni dille kurulsun diye). */
export function dilSec(d: Dil) {
  if (d === dil) return
  localStorage.setItem(ANAHTAR, d)
  if (localStorage.getItem(ANAHTAR) === d) location.reload()
}

type Deger = string | number | null | undefined
const doldur = (metin: string, d: Deger[]) => metin.replace(/\{(\d)\}/g, (_, i) => String(d[+i] ?? ''))

export const cev = (metin: string, ...d: Deger[]) => doldur(dil === 'en' ? ARAYUZ[metin] ?? metin : metin, d)

// Sunucu metinleri Türkçe gelir ("Klasör açılamadı: …"); kalıba uyanlar çevrilir, uymayan aynen kalır.
let kaliplar: { re: RegExp; sira: number[]; en: string }[] | null = null
export function sunucu(metin: string): string {
  if (dil !== 'en' || !metin) return metin
  const tam = SUNUCU[metin] ?? ARAYUZ[metin]
  if (tam) return tam
  kaliplar ??= Object.entries(SUNUCU).filter(([a]) => a.includes('{0}'))
    .sort(([a], [b]) => b.replace(/\{\d\}/g, '').length - a.replace(/\{\d\}/g, '').length)
    .map(([a, en]) => ({
      en, sira: [...a.matchAll(/\{(\d)\}/g)].map(m => +m[1]),
      re: new RegExp('^' + a.split(/\{\d\}/).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)') + '$'),
    }))
  for (const k of kaliplar) {
    const e = k.re.exec(metin)
    if (!e) continue
    const d: string[] = []
    k.sira.forEach((s, i) => { d[s] = sunucu(e[i + 1]) })
    return doldur(k.en, d)
  }
  return metin
}
