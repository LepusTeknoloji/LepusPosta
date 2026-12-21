import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { api, basHarfler, kisiRengi, type Oneri } from './api'
import { useDurum } from './durum'
import { useModuller } from './moduller'
import { Simge } from './simge'
import { cev } from './dil'

// ---------------------------------------------------------------- dışarı tıklayınca kapat
export function useDisariTik(acik: boolean, kapat: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!acik) return
    const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) kapat() }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') kapat() }
    document.addEventListener('mousedown', f)
    document.addEventListener('keydown', k)
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k) }
  }, [acik, kapat])
  return ref
}

// ---------------------------------------------------------------- üst çubuk
export function UstCubuk({ menuDugmesi }: { menuDugmesi?: boolean }) {
  const { kullanici, hesap, onaySayi, gorevSayi } = useDurum()
  const [menu, setMenu] = useState(false)
  const ref = useDisariTik(menu, () => setMenu(false))
  const yer = useLocation()
  const moduller = useModuller()
  useEffect(() => setMenu(false), [yer.pathname, yer.search])
  if (!kullanici) return null
  return (
    <header className={`ust ${yer.pathname.startsWith('/posta') ? 'posta-ust' : ''}`}>
      {menuDugmesi && <button className="menu-btn" onClick={() => document.body.classList.toggle('cekmece')} aria-label={cev('Klasörler')}>☰</button>}
      <NavLink to="/posta" className="logo"><img src="/isaret.svg" alt="" /><span>Lepus<b>Posta</b></span></NavLink>
      <nav>
        <NavLink to="/posta" title={cev('Posta')}><Simge ad="zarf" /><span className="nav-yazi">{cev('Posta')}</span></NavLink>
        <NavLink to="/takvim" title={cev('Takvim')}><Simge ad="takvim" /><span className="nav-yazi">{cev('Takvim')}</span></NavLink>
        <NavLink to="/yapilacaklar" title={cev('Yapılacaklar')}><Simge ad="gorev" /><span className="nav-yazi">{cev('Yapılacaklar')}</span>
          {gorevSayi > 0 && <span className="nav-rozet" title={cev('Bugün ve gecikmiş görevler')}>{gorevSayi}</span>}</NavLink>
        <NavLink to="/adres-defteri" title={cev('Adres defteri')}><Simge ad="rehber" /><span className="nav-yazi">{cev('Adres defteri')}</span></NavLink>
        <NavLink to="/ajanlar" title={cev('Ajanlar')}><Simge ad="ajan" /><span className="nav-yazi">{cev('Ajanlar')}</span>
          {onaySayi > 0 && <span className="nav-rozet" title={cev('Onayınızı bekleyen işler')}>{onaySayi}</span>}</NavLink>
        {moduller.flatMap(m => m.menu.map(o => (
          <NavLink key={m.ad + o.yol} to={o.yol} title={o.baslik}><span aria-hidden="true">{o.simge ?? '◆'}</span><span className="nav-yazi">{o.baslik}</span></NavLink>
        )))}
        <NavLink to="/yaz" className="yaz-btn" title={cev('Yeni ileti')}><Simge ad="kalem" /><span className="nav-yazi">{cev('Yeni')}</span></NavLink>
      </nav>
      <div className="sag" ref={ref}>
        {hesap && (
          <button className="hesap-cip" style={{ ['--r' as string]: hesap.renk }} onClick={() => setMenu(m => !m)} title={cev('Posta hesabını değiştir')}>
            <span className="nokta" /><span className="ad">{hesap.email}</span>
          </button>
        )}
        <button className="avatar" onClick={() => setMenu(m => !m)} title={kullanici.email}>{basHarfler(kullanici.ad)}</button>
        {menu && <KullaniciMenusu kapat={() => setMenu(false)} />}
      </div>
    </header>
  )
}

function KullaniciMenusu({ kapat }: { kapat: () => void }) {
  const { kullanici, hesaplar, hesap, hesapSec, okunmamis, cikis } = useDurum()
  const git = useNavigate()
  if (!kullanici) return null
  const sec = (id: number) => { hesapSec(id); kapat(); git('/posta') }
  const duzenle = (id: number) => { kapat(); git(`/profil/hesaplar?duzenle=${id}`) }
  return (
    <div className="kullanici-menu">
      <div className="km-ust">
        <div className="avatar b">{basHarfler(kullanici.ad)}</div>
        <div><b>{kullanici.ad}</b><small>{kullanici.email} · {kullanici.rol === 'yonetici' ? cev('Yönetici') : cev('Kullanıcı')}</small></div>
      </div>
      <div className="km-baslik">{cev('Posta hesaplarım')}</div>
      {hesaplar.map(h => (
        <div key={h.id} className="km-hesap-satir">
          <button className={`km-hesap ${hesap?.id === h.id ? 'aktif' : ''}`} style={{ ['--r' as string]: h.renk }}
            onClick={() => h.sifre_var ? sec(h.id) : duzenle(h.id)}>
            <span className="nokta" />
            <span className="ad">{h.email}{!h.sifre_var && <small>{cev('şifre girilmemiş')}</small>}</span>
            {okunmamis[h.id] ? <span className="sayi">{okunmamis[h.id]}</span> : okunmamis[h.id] === null ? <span className="sayi hata" title={cev('Bağlanamadı')}>!</span> : null}
          </button>
          <button className="km-duzenle" title={cev('Hesap ayarları')} aria-label={cev('{0} ayarları', h.email)} onClick={() => duzenle(h.id)}>⚙</button>
        </div>
      ))}
      <button className="km-hesap" style={{ color: 'var(--ana)' }} onClick={() => { kapat(); git('/profil/hesaplar?yeni=1') }}>
        <span style={{ width: 10, textAlign: 'center' }}>+</span><span className="ad">{cev('Posta hesabı ekle')}</span>
      </button>
      <button className="km-satir" onClick={() => git('/profil')}>{cev('👤 Profilim')}</button>
      <button className="km-satir" onClick={() => git('/yapilacaklar')}>{cev('✓ Yapılacaklar')}</button>
      <button className="km-satir" onClick={() => git('/ajanlar')}>{cev('🤖 Ajanlarım')}</button>
      <button className="km-satir" onClick={() => git('/kurallar')}>{cev('⚙ Kurallar')}</button>
      <button className="km-satir" onClick={() => git('/profil/yapay-zeka')}>{cev('✨ Yapay zekâ anahtarım')}</button>
      <button className="km-satir" onClick={() => git('/adres-defteri')}>{cev('📇 Adres defteri')}</button>
      {kullanici.rol === 'yonetici' && <button className="km-satir" onClick={() => git('/yonetim')}>{cev('🛡 Yönetim')}</button>}
      {kullanici.rol === 'yonetici' && <button className="km-satir" onClick={() => git('/yonetim/moduller')}>{cev('🧩 Ek modüller')}</button>}
      <button className="km-satir kirmizi" onClick={() => { kapat(); cikis() }}>{cev('⎋ Çıkış')}</button>
    </div>
  )
}

// ---------------------------------------------------------------- modal
export function Modal({ baslik, kapat, children, genis }: { baslik: string; kapat: () => void; children: ReactNode; genis?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') kapat() }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [kapat])
  return (
    <div className="modal-arka" onMouseDown={e => { if (e.target === e.currentTarget) kapat() }}>
      <div className="modal" style={genis ? { width: 'min(760px,100%)' } : undefined}>
        <h3>{baslik}</h3>
        {children}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- alıcı alanı
export function adresBol(metin: string): string[] {
  // "Ad Soyad <a@b.com>, c@d.com" → ayrı adresler (tırnak içindeki virgüller korunur)
  const sonuc: string[] = []
  let parca = '', tirnak = false, acili = 0
  for (const c of metin) {
    if (c === '"') tirnak = !tirnak
    if (c === '<') acili++
    if (c === '>') acili = Math.max(0, acili - 1)
    if ((c === ',' || c === ';') && !tirnak && !acili) { if (parca.trim()) sonuc.push(parca.trim()); parca = '' } else parca += c
  }
  if (parca.trim()) sonuc.push(parca.trim())
  return sonuc
}

const cipAdi = (a: string) => (a.match(/^"?([^"<]+?)"?\s*</)?.[1] ?? a).trim()

export function AliciAlani({ deger, degis, otomatikOdak }: { deger: string; degis: (v: string) => void; otomatikOdak?: boolean }) {
  const [yazi, setYazi] = useState('')
  const [oneriler, setOneriler] = useState<Oneri[]>([])
  const [secili, setSecili] = useState(0)
  const adresler = adresBol(deger)
  const ref = useDisariTik(oneriler.length > 0, () => setOneriler([]))

  useEffect(() => {
    const t = yazi.trim()
    if (!t) { setOneriler([]); return }
    const z = setTimeout(() => {
      api.get<Oneri[]>(`/api/kisiler/oneri?q=${encodeURIComponent(t)}`).then(o => { setOneriler(o); setSecili(0) }).catch(() => {})
    }, 150)
    return () => clearTimeout(z)
  }, [yazi])

  const ekle = (a: string) => {
    a = a.trim()
    if (!a) return
    degis([...adresler, a].join(', '))
    setYazi('')
    setOneriler([])
  }
  const ekleOneri = (o: Oneri) => ekle(o.ad ? `${o.ad.replace(/[",<>]/g, '')} <${o.email}>` : o.email)
  const tus = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (oneriler.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setSecili(s => (s + (e.key === 'ArrowDown' ? 1 : -1) + oneriler.length) % oneriler.length)
    } else if (e.key === 'Enter' || e.key === ',' || e.key === ';' || e.key === 'Tab') {
      if (oneriler.length && e.key !== ',' && e.key !== ';') { e.preventDefault(); ekleOneri(oneriler[secili]) }
      else if (yazi.trim()) { if (e.key !== 'Tab') e.preventDefault(); ekle(yazi) }
    } else if (e.key === 'Backspace' && !yazi && adresler.length) {
      degis(adresler.slice(0, -1).join(', '))
    }
  }

  let grup = ''
  return (
    <div className="alici-kutu" ref={ref}>
      {adresler.map((a, i) => (
        <span key={i} className="cip" title={a}>
          <span className="avatar c" style={{ ['--r' as string]: kisiRengi(a) }}>{basHarfler(cipAdi(a))}</span>
          {cipAdi(a)}
          <button type="button" onClick={() => degis(adresler.filter((_, j) => j !== i).join(', '))} aria-label={cev('Kaldır')}>✕</button>
        </span>
      ))}
      <input value={yazi} autoFocus={otomatikOdak} onChange={e => setYazi(e.target.value)} onKeyDown={tus}
        onBlur={() => setTimeout(() => { if (yazi.includes('@')) ekle(yazi) }, 150)}
        placeholder={adresler.length ? '' : cev('Ad ya da e-posta yazın')} />
      {oneriler.length > 0 && (
        <div className="oneri">
          {oneriler.map((o, i) => {
            const baslik = o.grup !== grup ? (grup = o.grup) : null
            return (
              <div key={o.email}>
                {baslik && <div className="grup">{baslik}</div>}
                <button type="button" className={`km-hesap ${i === secili ? 'sec' : ''}`} onMouseDown={e => { e.preventDefault(); ekleOneri(o) }}>
                  <span className="avatar k" style={{ ['--r' as string]: kisiRengi(o.email) }}>{basHarfler(o.ad || o.email)}</span>
                  <span className="ad">{o.ad || o.email}<small>{o.email}</small></span>
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
