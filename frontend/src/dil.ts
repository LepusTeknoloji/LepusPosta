// Arayüz dili. Seçim Profil'de; tarayıcıda da saklanır ki giriş ekranı ve ilk çizim doğru dilde gelsin.
export type Dil = 'tr' | 'en'
const ANAHTAR = 'lp_dil'

export const dil: Dil = localStorage.getItem(ANAHTAR) === 'en' ? 'en' : 'tr'
