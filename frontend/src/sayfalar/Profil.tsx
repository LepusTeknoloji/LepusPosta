import { useEffect, useRef, useState } from 'react'
import { NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, basHarfler, type Hesap } from '../api'
import { useDurum } from '../durum'
import { KAYNAK_KODU, PoweredBy } from '../imza'

export default function Profil() {
  const { bolum = '' } = useParams()
  const { kullanici } = useDurum()
  if (!kullanici) return null
  return (
    <div className="sayfa profil">
      <nav className="profil-menu">
        <div className="profil-kimlik"><div className="avatar">{basHarfler(kullanici.ad || kullanici.email)}</div>
          <div><b>{kullanici.ad}</b><small>{kullanici.email}</small></div></div>
        <NavLink to="/profil" end>Profilim</NavLink>
        <NavLink to="/profil/hesaplar">Posta hesaplarım</NavLink>
        <NavLink to="/profil/yapay-zeka">Yapay zekâ</NavLink>
        <NavLink to="/profil/gorunum">Görünüm</NavLink>
        <NavLink to="/profil/hakkinda">Hakkında</NavLink>
      </nav>
      <div className="profil-icerik">
        {bolum === '' && <ProfilBilgi />}
        {bolum === 'hesaplar' && <Hesaplar />}
        {bolum === 'yapay-zeka' && <YapayZeka />}
        {bolum === 'gorunum' && <Gorunum />}
        {bolum === 'hakkinda' && <Hakkinda />}
      </div>
    </div>
  )
}

function ProfilBilgi() {
  const { kullanici, yenile, bildir, hataBildir } = useDurum()
  const [f, setF] = useState({ ad: kullanici!.ad, unvan: kullanici!.unvan, telefon: kullanici!.telefon, imza: kullanici!.imza, rehberde_goster: kullanici!.rehberde_goster })
  return (
    <form className="kart" onSubmit={async e => {
      e.preventDefault()
      try { await api.put('/api/profil', f); await yenile(); bildir('Profil kaydedildi.') } catch (x) { hataBildir(x) }
    }}>
      <h3>Profilim</h3>
      <div className="izgara">
        <div className="alan"><label>Ad soyad *</label><input value={f.ad} onChange={e => setF({ ...f, ad: e.target.value })} required /></div>
        <div className="alan"><label>E-posta</label><input value={kullanici!.email} disabled /></div>
        <div className="alan"><label>Unvan</label><input value={f.unvan} onChange={e => setF({ ...f, unvan: e.target.value })} /></div>
        <div className="alan"><label>Telefon</label><input value={f.telefon} onChange={e => setF({ ...f, telefon: e.target.value })} /></div>
        <div className="alan tam"><label>İmza</label><textarea style={{ minHeight: 90 }} value={f.imza} onChange={e => setF({ ...f, imza: e.target.value })} />
          <span className="ipucu">Yeni iletilerin ve yanıtların altına eklenir.</span></div>
        <div className="alan tam"><label className="onay"><input type="checkbox" checked={f.rehberde_goster} onChange={e => setF({ ...f, rehberde_goster: e.target.checked })} />
          Firma rehberinde görüneyim (@{kullanici!.email.split('@')[1]} adresli çalışanlar)</label></div>
      </div>
      <div className="butonlar"><button className="btn ana">Kaydet</button></div>
    </form>
  )
}

const BOS_HESAP = { email: '', ad: '', kullanici: '', sifre: '', imap_host: '', imap_port: 993, smtp_host: '', smtp_port: 465, ad_denetimi: false, renk: '#156f8a', oto_sil_gun: null as number | null, oto_sil_kalici: true, spam_sil_gun: null as number | null }
type HesapForm = typeof BOS_HESAP & { id?: number; birincil?: boolean }

function Hesaplar() {
  const { hesaplar, okunmamis, yenile, hesapSec, bildir, hataBildir } = useDurum()
  const [ara, setAra] = useSearchParams()
  const git = useNavigate()
  const [f, setF] = useState<HesapForm | null>(null)
  const [bekle, setBekle] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const d = Number(ara.get('duzenle'))
    if (ara.get('yeni')) setF({ ...BOS_HESAP })
    else if (d) { const h = hesaplar.find(x => x.id === d); if (h) setF({ ...BOS_HESAP, ...h, sifre: '' }) }
  }, [ara, hesaplar])
  const kapat = () => { setF(null); setAra({}) }
  // Form listenin altında açılır; uzun listede ya da telefonda görünmeyebilir, o yüzden forma kaydır.
  const acikId = f ? (f.id ?? 'yeni') : null
  useEffect(() => {
    if (acikId != null) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [acikId])

  const emailDegis = (email: string) => {
    if (!f) return
    const alan = email.split('@')[1] || ''
    const eskiAlan = f.email.split('@')[1] || ''
    const n = { ...f, email }
    if (!f.kullanici || f.kullanici === f.email) n.kullanici = email
    if (alan && (!f.imap_host || f.imap_host === `mail.${eskiAlan}`)) n.imap_host = `mail.${alan}`
    if (alan && (!f.smtp_host || f.smtp_host === `mail.${eskiAlan}`)) n.smtp_host = `mail.${alan}`
    setF(n)
  }

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!f) return
    const eski = hesaplar.find(h => h.id === f.id)
    if (f.oto_sil_gun != null && f.oto_sil_kalici && (eski?.oto_sil_gun == null || !eski.oto_sil_kalici || eski.oto_sil_gun > f.oto_sil_gun)
      && !confirm(`Her gece Gelen Kutusu'nda ${f.oto_sil_gun} günden eski, klasöre taşınmamış ve etiketsiz postalar sunucudan KALICI olarak silinecek. Geri alınamaz. Açılsın mı?`)) return
    if (f.spam_sil_gun != null && (eski?.spam_sil_gun == null || eski.spam_sil_gun > f.spam_sil_gun)
      && !confirm(`Her gece İstenmeyen klasöründeki ${f.spam_sil_gun === 0 ? 'önceki günlerden kalan tüm' : `${f.spam_sil_gun} günden eski`} postalar sunucudan KALICI olarak silinecek. Geri alınamaz. Açılsın mı?`)) return
    setBekle(true)
    try {
      const r = await (f.id ? api.put<{ baglanti_hatasi: string | null }>(`/api/hesaplar/${f.id}`, f) : api.post<{ id: number; baglanti_hatasi: string | null }>('/api/hesaplar', f))
      await yenile()
      if (r.baglanti_hatasi) hataBildir('Kaydedildi ama bağlanılamadı: ' + r.baglanti_hatasi)
      else {
        bildir('Hesap kaydedildi, bağlantı başarılı.')
        if (!f.id && 'id' in r) { hesapSec((r as { id: number }).id); git('/posta') ; return }
      }
      kapat()
    } catch (x) { hataBildir(x) } finally { setBekle(false) }
  }

  return (
    <>
      <div className="kart">
        <div className="kart-ust"><h3>Posta hesaplarım</h3>
          <button className="btn ana" onClick={() => setAra({ yeni: '1' })}>+ Hesap ekle</button></div>
        <p className="ipucu" style={{ marginTop: 0 }}>Hesaplar arasında sağ üstteki adınıza tıklayarak geçersiniz. Giriş yaptığınız adres birincil hesaptır.</p>
        {hesaplar.map((h: Hesap) => (
          <div key={h.id} className="satir">
            <span className="nokta" style={{ background: h.renk }} />
            <div className="ad">{h.ad || h.email} {h.birincil && <span className="durum">birincil</span>}
              {!h.sifre_var && <span className="durum yok">şifre yok</span>}
              <small>{h.email} · {h.imap_host}{okunmamis[h.id] != null && ` · ${okunmamis[h.id]} okunmamış`}</small>
              {h.oto_sil_gun != null && <small className={h.oto_sil_hata ? 'hata-yazi' : ''}>
                🧹 {h.oto_sil_gun} günden eskiler her gece {h.oto_sil_kalici ? 'siliniyor' : 'çöpe taşınıyor'}
                {h.oto_sil_hata ? ` · son deneme başarısız: ${h.oto_sil_hata}`
                  : h.oto_sil_son_sayi != null ? ` · son gece ${h.oto_sil_son_sayi} posta` : ' · ilk temizlik bu gece'}</small>}
              {h.spam_sil_gun != null && <small className={h.spam_sil_hata ? 'hata-yazi' : ''}>
                🚫 İstenmeyen klasörü her gece {h.spam_sil_gun === 0 ? 'boşaltılıyor' : `temizleniyor (${h.spam_sil_gun} günden eskiler)`}
                {h.spam_sil_hata ? ` · son deneme başarısız: ${h.spam_sil_hata}`
                  : h.spam_sil_son_sayi != null ? ` · son gece ${h.spam_sil_son_sayi} posta` : ' · ilk temizlik bu gece'}</small>}</div>
            <button className="btn kucuk" onClick={async () => {
              try { await api.post(`/api/hesaplar/${h.id}/dene`); bildir(`${h.email}: bağlantı başarılı.`) } catch (x) { hataBildir(x) }
            }}>Dene</button>
            <button className="btn kucuk" onClick={() => setAra({ duzenle: String(h.id) })}>Değiştir</button>
            {!h.birincil && <button className="btn kucuk kirmizi" onClick={async () => {
              if (!confirm(`${h.email} kaldırılsın mı? Kuralları da silinir; sunucudaki postalara dokunulmaz.`)) return
              try { await api.del(`/api/hesaplar/${h.id}`); await yenile() } catch (x) { hataBildir(x) }
            }}>Kaldır</button>}
          </div>
        ))}
      </div>
      {f && (
        <form className="kart" onSubmit={kaydet} ref={formRef}>
          <h3>{f.id ? `Hesabı değiştir: ${f.email}` : 'Yeni posta hesabı'}</h3>
          <div className="izgara">
            <div className="alan"><label>E-posta *</label><input type="email" value={f.email} onChange={e => emailDegis(e.target.value)} required disabled={f.birincil} autoFocus={!f.id} /></div>
            <div className="alan"><label>Görünen ad</label><input value={f.ad} onChange={e => setF({ ...f, ad: e.target.value })} /></div>
            <div className="alan"><label>Kullanıcı adı</label><input value={f.kullanici} onChange={e => setF({ ...f, kullanici: e.target.value })} placeholder="Genelde e-posta adresi" /></div>
            <div className="alan"><label>Şifre {f.id ? '' : '*'}</label><input type="password" autoComplete="new-password" value={f.sifre} onChange={e => setF({ ...f, sifre: e.target.value })}
              required={!f.id} placeholder={f.id ? 'Değişmeyecekse boş bırakın' : ''} /></div>
            <div className="alan"><label>IMAP sunucusu *</label><input value={f.imap_host} onChange={e => setF({ ...f, imap_host: e.target.value })} required /></div>
            <div className="alan"><label>IMAP kapı (SSL)</label><input type="number" value={f.imap_port} onChange={e => setF({ ...f, imap_port: Number(e.target.value) })} /></div>
            <div className="alan"><label>SMTP sunucusu *</label><input value={f.smtp_host} onChange={e => setF({ ...f, smtp_host: e.target.value })} required /></div>
            <div className="alan"><label>SMTP kapı</label><input type="number" value={f.smtp_port} onChange={e => setF({ ...f, smtp_port: Number(e.target.value) })} />
              <span className="ipucu">465 = SSL, 587 = STARTTLS</span></div>
            <div className="alan"><label>Renk</label><input type="color" value={f.renk} onChange={e => setF({ ...f, renk: e.target.value })} /></div>
            <div className="alan"><label className="onay"><input type="checkbox" checked={f.ad_denetimi} onChange={e => setF({ ...f, ad_denetimi: e.target.checked })} /> Sertifika adını denetle</label>
              <span className="ipucu">Sunucu sertifikası mail.alanadi adına değilse kapalı kalsın (zincir yine doğrulanır).</span></div>
          </div>
          <div className="oto-sil">
            <label className="onay"><input type="checkbox" checked={f.oto_sil_gun != null}
              onChange={e => setF({ ...f, oto_sil_gun: e.target.checked ? 30 : null })} /> <b>Eski postaları her gece otomatik sil</b></label>
            {f.oto_sil_gun != null && (
              <div className="oto-sil-satir">
                Gelen Kutusu'nda
                <input type="number" min={7} max={3650} required value={f.oto_sil_gun || ''}
                  onChange={e => setF({ ...f, oto_sil_gun: e.target.value === '' ? 0 : Math.trunc(Number(e.target.value)) })} />
                günden eski postaları
                <select value={f.oto_sil_kalici ? 'kalici' : 'cop'} onChange={e => setF({ ...f, oto_sil_kalici: e.target.value === 'kalici' })}>
                  <option value="kalici">sunucudan kalıcı sil</option>
                  <option value="cop">çöp kutusuna taşı</option>
                </select>
              </div>)}
            {f.oto_sil_gun != null && (
              <div className="oto-sil-hazir">
                {[15, 30, 60, 90, 180].map(g => (
                  <button key={g} type="button" className={`btn kucuk ${f.oto_sil_gun === g ? 'secili' : ''}`}
                    onClick={() => setF({ ...f, oto_sil_gun: g })}>{g} gün</button>))}
              </div>)}
            <span className="ipucu">Gece 00:00'da çalışır. Klasöre taşıdığınız, etiket ya da yıldız koyduğunuz postalara dokunulmaz.
              {f.oto_sil_gun != null && f.oto_sil_kalici && ' Kalıcı silme geri alınamaz.'}</span>
          </div>
          <div className="oto-sil">
            <label className="onay"><b>İstenmeyen klasörünü her gece temizle</b></label>
            <div className="oto-sil-satir">
              <select value={f.spam_sil_gun == null ? '' : String(f.spam_sil_gun)}
                onChange={e => setF({ ...f, spam_sil_gun: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">Kapalı</option>
                <option value="0">Gün sonunda hepsini kalıcı sil</option>
                {[3, 7, 15, 30].map(g => <option key={g} value={g}>{g} günden eskileri kalıcı sil</option>)}
              </select>
            </div>
            <span className="ipucu">Gece 00:00'da çalışır; yalnız İstenmeyen klasörüne dokunur. Yıldız ya da etiket koyduğunuz postalar kalır.
              {f.spam_sil_gun != null && ' Kalıcı silme geri alınamaz.'}</span>
          </div>
          <div className="butonlar"><button type="button" className="btn" onClick={kapat}>Vazgeç</button>
            <button className="btn ana" disabled={bekle}>{bekle ? 'Bağlanılıyor…' : 'Kaydet ve dene'}</button></div>
        </form>
      )}
    </>
  )
}

interface Saglayici { ad: string; onek: string; modeller: Record<string, string> }
interface AiDurum { bagli: boolean; son4: string; baglanti: string | null; saglayici: string; model: string; aylik_sinir: number; maske: boolean; bu_ay_usd: number; bu_ay_istek: number; saglayicilar: Record<string, Saglayici> }

function YapayZeka() {
  const { bildir, hataBildir, kullanici, yenile } = useDurum()
  const [d, setD] = useState<AiDurum | null>(null)
  const [f, setF] = useState({ saglayici: 'anthropic', model: '', anahtar: '', aylik_sinir: 10, maske: true })
  const al = (v: AiDurum) => { setD(v); setF({ saglayici: v.saglayici, model: v.model, anahtar: '', aylik_sinir: v.aylik_sinir, maske: v.maske }) }
  useEffect(() => { api.get<AiDurum>('/api/profil/yapay-zeka').then(al).catch(hataBildir) }, [hataBildir])
  if (!d) return <div className="kart">Yükleniyor…</div>
  const sag = d.saglayicilar[f.saglayici]
  const modeller = Object.entries(sag?.modeller || {})
  const anahtarGerek = !d.bagli || d.saglayici !== f.saglayici
  return (
    <form className="kart" onSubmit={async e => {
      e.preventDefault()
      try { al(await api.put<AiDurum>('/api/profil/yapay-zeka', f)); bildir('Yapay zekâ ayarları kaydedildi.') } catch (x) { hataBildir(x) }
    }}>
      <h3>Yapay zekâ</h3>
      <p className="ipucu" style={{ marginTop: 0 }}>Özet, yanıt taslağı ve ajanlar sizin seçtiğiniz sağlayıcı ve kendi anahtarınızla çalışır; ücret doğrudan sağlayıcıya ödenir.
        Anahtar şifreli saklanır, yalnız son 4 hanesi gösterilir.</p>
      <div className="ai-durum">
        {d.bagli ? <>✅ <b>{d.saglayicilar[d.saglayici]?.ad}</b> bağlı · anahtar …{d.son4}</> : <>⚪ Bağlı değil</>}
        <span>Bu ay: {d.bu_ay_istek} istek · ${d.bu_ay_usd.toFixed(2)} / ${d.aylik_sinir.toFixed(0)}</span>
      </div>
      <div className="izgara">
        <div className="alan"><label>Sağlayıcı</label>
          <select value={f.saglayici} onChange={e => {
            const s = e.target.value
            setF({ ...f, saglayici: s, model: Object.keys(d.saglayicilar[s].modeller)[0] || '' })
          }}>{Object.entries(d.saglayicilar).map(([k, s]) => <option key={k} value={k}>{s.ad}</option>)}</select></div>
        <div className="alan"><label>Model</label>
          {modeller.length > 0 && !(f.model && !sag.modeller[f.model])
            ? <select value={f.model} onChange={e => setF({ ...f, model: e.target.value === '_' ? ' ' : e.target.value })}>
                {modeller.map(([k, a]) => <option key={k} value={k}>{a}</option>)}<option value="_">Başka model yaz…</option></select>
            : <input value={f.model.trim()} onChange={e => setF({ ...f, model: e.target.value })} placeholder="ör. anthropic/claude-haiku-5-5" required />}</div>
        <div className="alan tam"><label>API anahtarı {anahtarGerek && '*'}</label>
          <input type="password" autoComplete="off" value={f.anahtar} onChange={e => setF({ ...f, anahtar: e.target.value })} required={anahtarGerek}
            placeholder={anahtarGerek ? `${sag?.onek || ''}…` : `Kayıtlı (…${d.son4}); değiştirmek için yeni anahtar girin`} /></div>
        <div className="alan"><label>Aylık harcama sınırı ($)</label><input type="number" min={0} value={f.aylik_sinir} onChange={e => setF({ ...f, aylik_sinir: Number(e.target.value) })} /></div>
        <div className="alan"><label className="onay"><input type="checkbox" checked={f.maske} onChange={e => setF({ ...f, maske: e.target.checked })} /> Kişisel verileri maskele</label>
          <span className="ipucu">E-posta, telefon, IBAN, TCKN gönderilmeden önce gizlenir.</span></div>
      </div>
      <div className="butonlar">
        {d.bagli && <button type="button" className="btn kirmizi" style={{ marginRight: 'auto' }} onClick={async () => {
          if (!confirm('Anahtar silinsin mi?')) return
          try { al(await api.del<AiDurum>('/api/profil/yapay-zeka/anahtar')) } catch (x) { hataBildir(x) }
        }}>Anahtarı sil</button>}
        {d.bagli && <button type="button" className="btn" onClick={async () => {
          try { await api.post('/api/profil/yapay-zeka/dene'); bildir('Bağlantı çalışıyor.') } catch (x) { hataBildir(x) }
        }}>Bağlantıyı dene</button>}
        <button className="btn ana">Kaydet</button>
      </div>
      <h3 style={{ marginTop: 20 }}>Ajan bildirimleri</h3>
      <label className="onay"><input type="checkbox" checked={kullanici?.onay_epostasi ?? true} onChange={async e => {
        try { await api.put('/api/profil/onay-epostasi', { acik: e.target.checked }); await yenile() } catch (x) { hataBildir(x) }
      }} /> Ajan onayınızı beklediğinde ya da bana bildir dediğinde e-posta da gönder</label>
      <p className="ipucu">Uygulama içi bildirim (menüdeki “Ajanlar” rozeti) her zaman açıktır. E-posta, birincil hesabınızdan kendinize gönderilir.</p>
    </form>
  )
}

export type KonuGrup = 'acik' | 'kapali'
export const konuGrubuOku = (): KonuGrup => (localStorage.getItem('lp_konu') as KonuGrup) || 'kapali'

function Gorunum() {
  const { bildir } = useDurum()
  const [duzen, setDuzen] = useState(localStorage.getItem('lp_duzen') || 'sag')
  const [konu, setKonu] = useState<KonuGrup>(konuGrubuOku())
  return (
    <div className="kart">
      <h3>Görünüm</h3>
      <div className="izgara">
        <div className="alan tam"><label>Okuma bölmesi</label>
          <label className="onay"><input type="radio" checked={duzen === 'sag'} onChange={() => setDuzen('sag')} /> Sağda (liste solda)</label>
          <label className="onay"><input type="radio" checked={duzen === 'alt'} onChange={() => setDuzen('alt')} /> Altta (liste üstte)</label>
          <span className="ipucu">Posta ekranındaki ◫ düğmesiyle de değiştirilir; aradaki çizgiyi sürükleyerek boyutlandırın.</span></div>
        <div className="alan tam"><label>Konu gruplaması</label>
          <label className="onay"><input type="radio" checked={konu === 'acik'} onChange={() => setKonu('acik')} /> Aynı konudaki iletileri tek satırda grupla</label>
          <label className="onay"><input type="radio" checked={konu === 'kapali'} onChange={() => setKonu('kapali')} /> Her ileti ayrı satır</label></div>
      </div>
      <div className="butonlar"><button className="btn ana" onClick={() => {
        localStorage.setItem('lp_duzen', duzen); localStorage.setItem('lp_konu', konu); bildir('Görünüm kaydedildi.')
      }}>Kaydet</button></div>
    </div>
  )
}

function Hakkinda() {
  const [surum, setSurum] = useState('')
  useEffect(() => { api.get<{ surum?: string }>('/api/durum').then(r => setSurum(r.surum ?? '')).catch(() => {}) }, [])
  return (
    <div className="kart">
      <h3>Lepus Posta {surum && <span className="ipucu">{surum}</span>}</h3>
      <p>Kendi sunucunuzda çalışan posta, takvim, yapılacaklar ve onaylı yapay zekâ ajanları.</p>
      <p className="ipucu">Lisans: GNU AGPL-3.0 ve NOTICE dosyasındaki ek şartlar (atıf). Kaynak kodu: <a href={KAYNAK_KODU} target="_blank" rel="noopener">{KAYNAK_KODU}</a></p>
      <PoweredBy />
    </div>
  )
}
