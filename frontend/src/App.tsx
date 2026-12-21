import { useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api } from './api'
import { UstCubuk } from './bilesenler'
import { useDurum } from './durum'
import AdresDefteri from './sayfalar/AdresDefteri'
import Ajanlar, { AjanDuzenle, AjanGecmis, Onaylar } from './sayfalar/Ajanlar'
import Giris from './sayfalar/Giris'
import Kurulum from './sayfalar/Kurulum'
import Kurallar from './sayfalar/Kurallar'
import { ModulSayfasi, ModulYonetimi } from './moduller'
import Posta from './sayfalar/Posta'
import Profil from './sayfalar/Profil'
import Takvim from './sayfalar/Takvim'
import Yaz from './sayfalar/Yaz'
import Yonetim from './sayfalar/Yonetim'
import Yapilacaklar from './sayfalar/Yapilacaklar'

export default function App() {
  const { kullanici, yukleniyor } = useDurum()
  const yer = useLocation()
  const [kurulu, setKurulu] = useState<boolean | null>(null)
  useEffect(() => { api.get<{ kurulu: boolean }>('/api/kurulum').then(r => setKurulu(r.kurulu)).catch(() => setKurulu(true)) }, [])
  if (yukleniyor || kurulu === null) return <div className="acilis"><img src="/isaret.svg" alt="" /></div>
  if (!kurulu) return <Kurulum />
  if (!kullanici) return <Giris />
  return (
    <>
      <UstCubuk menuDugmesi={yer.pathname.startsWith('/posta')} />
      <main>
        <Routes>
          <Route path="/posta" element={<Posta />} />
          <Route path="/yaz" element={<Yaz />} />
          <Route path="/takvim" element={<Takvim />} />
          <Route path="/yapilacaklar" element={<Yapilacaklar />} />
          <Route path="/adres-defteri" element={<AdresDefteri />} />
          <Route path="/kurallar" element={<Kurallar />} />
          <Route path="/ajanlar" element={<Ajanlar />} />
          <Route path="/ajanlar/yeni" element={<AjanDuzenle key="yeni" />} />
          <Route path="/ajanlar/onaylar" element={<Onaylar />} />
          <Route path="/ajanlar/:id" element={<AjanGecmis />} />
          <Route path="/ajanlar/:id/duzenle" element={<AjanDuzenle key="duzenle" />} />
          <Route path="/profil" element={<Profil />} />
          <Route path="/profil/:bolum" element={<Profil />} />
          <Route path="/yonetim" element={<Yonetim />} />
          <Route path="/yonetim/moduller" element={<ModulYonetimi />} />
          <Route path="/m/:ad/*" element={<ModulSayfasi />} />
          <Route path="*" element={<Navigate to="/posta" replace />} />
        </Routes>
      </main>
    </>
  )
}
