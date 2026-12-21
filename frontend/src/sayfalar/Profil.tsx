import { useEffect, useRef, useState } from 'react'
import { NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, basHarfler, type Hesap } from '../api'
import { useDurum } from '../durum'
import { KAYNAK_KODU, PoweredBy } from '../imza'
import { cev, dil, dilSec, sunucu } from '../dil'
import { DilSecici } from '../dilsecici'

export default function Profil() {
  const { bolum = '' } = useParams()
  const { kullanici } = useDurum()
  if (!kullanici) return null
  return (
    <div className="sayfa profil">
      <nav className="profil-menu">
        <div className="profil-kimlik"><div className="avatar">{basHarfler(kullanici.ad || kullanici.email)}</div>
          <div><b>{kullanici.ad}</b><small>{kullanici.email}</small></div></div>
        <NavLink to="/profil" end>{cev('Profilim')}</NavLink>
        <NavLink to="/profil/hesaplar">{cev('Posta hesaplarım')}</NavLink>
        <NavLink to="/profil/yapay-zeka">{cev('Yapay zekâ')}</NavLink>
        <NavLink to="/profil/gorunum">{cev('Görünüm')}</NavLink>
        <NavLink to="/profil/hakkinda">{cev('Hakkında')}</NavLink>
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
  const [f, setF] = useState({ ad: kullanici!.ad, unvan: kullanici!.unvan, telefon: kullanici!.telefon, imza: kullanici!.imza, rehberde_goster: kullanici!.rehberde_goster, dil: kullanici!.dil ?? dil })
  return (
    <form className="kart" onSubmit={async e => {
      e.preventDefault()
      try { await api.put('/api/profil', f); await yenile(); bildir(cev('Profil kaydedildi.')); dilSec(f.dil) } catch (x) { hataBildir(x) }
    }}>
      <h3>{cev('Profilim')}</h3>
      <div className="izgara">
        <div className="alan"><label>{cev('Ad soyad *')}</label><input value={f.ad} onChange={e => setF({ ...f, ad: e.target.value })} required /></div>
        <div className="alan"><label>{cev('E-posta')}</label><input value={kullanici!.email} disabled /></div>
        <div className="alan"><label>{cev('Unvan')}</label><input value={f.unvan} onChange={e => setF({ ...f, unvan: e.target.value })} /></div>
        <div className="alan"><label>{cev('Telefon')}</label><input value={f.telefon} onChange={e => setF({ ...f, telefon: e.target.value })} /></div>
        <div className="alan tam"><label>{cev('İmza')}</label><textarea style={{ minHeight: 90 }} value={f.imza} onChange={e => setF({ ...f, imza: e.target.value })} />
          <span className="ipucu">{cev('Yeni iletilerin ve yanıtların altına eklenir.')}</span></div>
        <div className="alan tam"><label className="onay"><input type="checkbox" checked={f.rehberde_goster} onChange={e => setF({ ...f, rehberde_goster: e.target.checked })} />
          {cev('Firma rehberinde görüneyim (@')}{kullanici!.email.split('@')[1]} {cev('adresli çalışanlar)')}</label></div>
        <div className="alan tam"><label>Dil / Language</label>
          <DilSecici secili={f.dil} sec={d => setF({ ...f, dil: d })} />
          <span className="ipucu">{cev('Yalnız sizin ekranlarınızı değiştirir; diğer kullanıcılar kendi dilini seçer. Yapay zekâ özetleri de bu dilde yazılır.')}</span></div>
      </div>
      <div className="butonlar"><button className="btn ana">{cev('Kaydet')}</button></div>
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
      && !confirm(cev('Her gece Gelen Kutusu\'nda {0} günden eski, klasöre taşınmamış ve etiketsiz postalar sunucudan KALICI olarak silinecek. Geri alınamaz. Açılsın mı?', f.oto_sil_gun))) return
    if (f.spam_sil_gun != null && (eski?.spam_sil_gun == null || eski.spam_sil_gun > f.spam_sil_gun)
      && !confirm(cev('Her gece İstenmeyen klasöründeki {0} postalar sunucudan KALICI olarak silinecek. Geri alınamaz. Açılsın mı?', f.spam_sil_gun === 0 ? cev('önceki günlerden kalan tüm') : cev('{0} günden eski', f.spam_sil_gun)))) return
    setBekle(true)
    try {
      const r = await (f.id ? api.put<{ baglanti_hatasi: string | null }>(`/api/hesaplar/${f.id}`, f) : api.post<{ id: number; baglanti_hatasi: string | null }>('/api/hesaplar', f))
      await yenile()
      if (r.baglanti_hatasi) hataBildir((cev('Kaydedildi ama bağlanılamadı:') + ' ') + sunucu(r.baglanti_hatasi))
      else {
        bildir(cev('Hesap kaydedildi, bağlantı başarılı.'))
        if (!f.id && 'id' in r) { hesapSec((r as { id: number }).id); git('/posta') ; return }
      }
      kapat()
    } catch (x) { hataBildir(x) } finally { setBekle(false) }
  }

  return (
    <>
      <div className="kart">
        <div className="kart-ust"><h3>{cev('Posta hesaplarım')}</h3>
          <button className="btn ana" onClick={() => setAra({ yeni: '1' })}>{cev('+ Hesap ekle')}</button></div>
        <p className="ipucu" style={{ marginTop: 0 }}>{cev('Hesaplar arasında sağ üstteki adınıza tıklayarak geçersiniz. Giriş yaptığınız adres birincil hesaptır.')}</p>
        {hesaplar.map((h: Hesap) => (
          <div key={h.id} className="satir">
            <span className="nokta" style={{ background: h.renk }} />
            <div className="ad">{h.ad || h.email} {h.birincil && <span className="durum">{cev('birincil')}</span>}
              {!h.sifre_var && <span className="durum yok">{cev('şifre yok')}</span>}
              <small>{h.email} · {h.imap_host}{okunmamis[h.id] != null && (' ' + cev('· {0} okunmamış', okunmamis[h.id]))}</small>
              {h.oto_sil_gun != null && <small className={h.oto_sil_hata ? 'hata-yazi' : ''}>
                🧹 {h.oto_sil_gun} {cev('günden eskiler her gece')} {h.oto_sil_kalici ? cev('siliniyor') : cev('çöpe taşınıyor')}
                {h.oto_sil_hata ? (' ' + cev('· son deneme başarısız: {0}', sunucu(h.oto_sil_hata)))
                  : h.oto_sil_son_sayi != null ? (' ' + cev('· son gece {0} posta', h.oto_sil_son_sayi)) : (' ' + cev('· ilk temizlik bu gece'))}</small>}
              {h.spam_sil_gun != null && <small className={h.spam_sil_hata ? 'hata-yazi' : ''}>
                {cev('🚫 İstenmeyen klasörü her gece')} {h.spam_sil_gun === 0 ? cev('boşaltılıyor') : cev('temizleniyor ({0} günden eskiler)', h.spam_sil_gun)}
                {h.spam_sil_hata ? (' ' + cev('· son deneme başarısız: {0}', sunucu(h.spam_sil_hata)))
                  : h.spam_sil_son_sayi != null ? (' ' + cev('· son gece {0} posta', h.spam_sil_son_sayi)) : (' ' + cev('· ilk temizlik bu gece'))}</small>}</div>
            <button className="btn kucuk" onClick={async () => {
              try { await api.post(`/api/hesaplar/${h.id}/dene`); bildir(cev('{0}: bağlantı başarılı.', h.email)) } catch (x) { hataBildir(x) }
            }}>{cev('Dene')}</button>
            <button className="btn kucuk" onClick={() => setAra({ duzenle: String(h.id) })}>{cev('Değiştir')}</button>
            {!h.birincil && <button className="btn kucuk kirmizi" onClick={async () => {
              if (!confirm(cev('{0} kaldırılsın mı? Kuralları da silinir; sunucudaki postalara dokunulmaz.', h.email))) return
              try { await api.del(`/api/hesaplar/${h.id}`); await yenile() } catch (x) { hataBildir(x) }
            }}>{cev('Kaldır')}</button>}
          </div>
        ))}
      </div>
      {f && (
        <form className="kart" onSubmit={kaydet} ref={formRef}>
          <h3>{f.id ? cev('Hesabı değiştir: {0}', f.email) : cev('Yeni posta hesabı')}</h3>
          <div className="izgara">
            <div className="alan"><label>{cev('E-posta *')}</label><input type="email" value={f.email} onChange={e => emailDegis(e.target.value)} required disabled={f.birincil} autoFocus={!f.id} /></div>
            <div className="alan"><label>{cev('Görünen ad')}</label><input value={f.ad} onChange={e => setF({ ...f, ad: e.target.value })} /></div>
            <div className="alan"><label>{cev('Kullanıcı adı')}</label><input value={f.kullanici} onChange={e => setF({ ...f, kullanici: e.target.value })} placeholder={cev('Genelde e-posta adresi')} /></div>
            <div className="alan"><label>{cev('Şifre')} {f.id ? '' : '*'}</label><input type="password" autoComplete="new-password" value={f.sifre} onChange={e => setF({ ...f, sifre: e.target.value })}
              required={!f.id} placeholder={f.id ? cev('Değişmeyecekse boş bırakın') : ''} /></div>
            <div className="alan"><label>{cev('IMAP sunucusu *')}</label><input value={f.imap_host} onChange={e => setF({ ...f, imap_host: e.target.value })} required /></div>
            <div className="alan"><label>{cev('IMAP kapı (SSL)')}</label><input type="number" value={f.imap_port} onChange={e => setF({ ...f, imap_port: Number(e.target.value) })} /></div>
            <div className="alan"><label>{cev('SMTP sunucusu *')}</label><input value={f.smtp_host} onChange={e => setF({ ...f, smtp_host: e.target.value })} required /></div>
            <div className="alan"><label>{cev('SMTP kapı')}</label><input type="number" value={f.smtp_port} onChange={e => setF({ ...f, smtp_port: Number(e.target.value) })} />
              <span className="ipucu">465 = SSL, 587 = STARTTLS</span></div>
            <div className="alan"><label>{cev('Renk')}</label><input type="color" value={f.renk} onChange={e => setF({ ...f, renk: e.target.value })} /></div>
            <div className="alan"><label className="onay"><input type="checkbox" checked={f.ad_denetimi} onChange={e => setF({ ...f, ad_denetimi: e.target.checked })} /> {cev('Sertifika adını denetle')}</label>
              <span className="ipucu">{cev('Sunucu sertifikası mail.alanadi adına değilse kapalı kalsın (zincir yine doğrulanır).')}</span></div>
          </div>
          <div className="oto-sil">
            <label className="onay"><input type="checkbox" checked={f.oto_sil_gun != null}
              onChange={e => setF({ ...f, oto_sil_gun: e.target.checked ? 30 : null })} /> <b>{cev('Eski postaları her gece otomatik sil')}</b></label>
            {f.oto_sil_gun != null && (
              <div className="oto-sil-satir">
                {cev('Gelen Kutusu\'nda')}
                <input type="number" min={7} max={3650} required value={f.oto_sil_gun || ''}
                  onChange={e => setF({ ...f, oto_sil_gun: e.target.value === '' ? 0 : Math.trunc(Number(e.target.value)) })} />
                {cev('günden eski postaları')}
                <select value={f.oto_sil_kalici ? 'kalici' : 'cop'} onChange={e => setF({ ...f, oto_sil_kalici: e.target.value === 'kalici' })}>
                  <option value="kalici">{cev('sunucudan kalıcı sil')}</option>
                  <option value="cop">{cev('çöp kutusuna taşı')}</option>
                </select>
              </div>)}
            {f.oto_sil_gun != null && (
              <div className="oto-sil-hazir">
                {[15, 30, 60, 90, 180].map(g => (
                  <button key={g} type="button" className={`btn kucuk ${f.oto_sil_gun === g ? 'secili' : ''}`}
                    onClick={() => setF({ ...f, oto_sil_gun: g })}>{g} {cev('gün')}</button>))}
              </div>)}
            <span className="ipucu">{cev('Gece 00:00\'da çalışır. Klasöre taşıdığınız, etiket ya da yıldız koyduğunuz postalara dokunulmaz.')}
              {f.oto_sil_gun != null && f.oto_sil_kalici && (' ' + cev('Kalıcı silme geri alınamaz.'))}</span>
          </div>
          <div className="oto-sil">
            <label className="onay"><b>{cev('İstenmeyen klasörünü her gece temizle')}</b></label>
            <div className="oto-sil-satir">
              <select value={f.spam_sil_gun == null ? '' : String(f.spam_sil_gun)}
                onChange={e => setF({ ...f, spam_sil_gun: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">{cev('Kapalı')}</option>
                <option value="0">{cev('Gün sonunda hepsini kalıcı sil')}</option>
                {[3, 7, 15, 30].map(g => <option key={g} value={g}>{cev('{0} günden eskileri kalıcı sil', g)}</option>)}
              </select>
            </div>
            <span className="ipucu">{cev('Gece 00:00\'da çalışır; yalnız İstenmeyen klasörüne dokunur. Yıldız ya da etiket koyduğunuz postalar kalır.')}
              {f.spam_sil_gun != null && (' ' + cev('Kalıcı silme geri alınamaz.'))}</span>
          </div>
          <div className="butonlar"><button type="button" className="btn" onClick={kapat}>{cev('Vazgeç')}</button>
            <button className="btn ana" disabled={bekle}>{bekle ? cev('Bağlanılıyor…') : cev('Kaydet ve dene')}</button></div>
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
  if (!d) return <div className="kart">{cev('Yükleniyor…')}</div>
  const sag = d.saglayicilar[f.saglayici]
  const modeller = Object.entries(sag?.modeller || {})
  const anahtarGerek = !d.bagli || d.saglayici !== f.saglayici
  return (
    <form className="kart" onSubmit={async e => {
      e.preventDefault()
      try { al(await api.put<AiDurum>('/api/profil/yapay-zeka', f)); bildir(cev('Yapay zekâ ayarları kaydedildi.')) } catch (x) { hataBildir(x) }
    }}>
      <h3>{cev('Yapay zekâ')}</h3>
      <p className="ipucu" style={{ marginTop: 0 }}>{cev('Özet, yanıt taslağı ve ajanlar sizin seçtiğiniz sağlayıcı ve kendi anahtarınızla çalışır; ücret doğrudan sağlayıcıya ödenir. Anahtar şifreli saklanır, yalnız son 4 hanesi gösterilir.')}</p>
      <div className="ai-durum">
        {d.bagli ? <>✅ <b>{d.saglayicilar[d.saglayici]?.ad}</b> {cev('bağlı · anahtar …')}{d.son4}</> : <>{cev('⚪ Bağlı değil')}</>}
        <span>{cev('Bu ay:')} {d.bu_ay_istek} {cev('istek · $')}{d.bu_ay_usd.toFixed(2)} / ${d.aylik_sinir.toFixed(0)}</span>
      </div>
      <div className="izgara">
        <div className="alan"><label>{cev('Sağlayıcı')}</label>
          <select value={f.saglayici} onChange={e => {
            const s = e.target.value
            setF({ ...f, saglayici: s, model: Object.keys(d.saglayicilar[s].modeller)[0] || '' })
          }}>{Object.entries(d.saglayicilar).map(([k, s]) => <option key={k} value={k}>{sunucu(s.ad)}</option>)}</select></div>
        <div className="alan"><label>{cev('Model')}</label>
          {modeller.length > 0 && !(f.model && !sag.modeller[f.model])
            ? <select value={f.model} onChange={e => setF({ ...f, model: e.target.value === '_' ? ' ' : e.target.value })}>
                {modeller.map(([k, a]) => <option key={k} value={k}>{sunucu(a)}</option>)}<option value="_">{cev('Başka model yaz…')}</option></select>
            : <input value={f.model.trim()} onChange={e => setF({ ...f, model: e.target.value })} placeholder={cev('ör. anthropic/claude-haiku-5-5')} required />}</div>
        <div className="alan tam"><label>{cev('API anahtarı')} {anahtarGerek && '*'}</label>
          <input type="password" autoComplete="off" value={f.anahtar} onChange={e => setF({ ...f, anahtar: e.target.value })} required={anahtarGerek}
            placeholder={anahtarGerek ? `${sag?.onek || ''}…` : cev('Kayıtlı (…{0}); değiştirmek için yeni anahtar girin', d.son4)} /></div>
        <div className="alan"><label>{cev('Aylık harcama sınırı ($)')}</label><input type="number" min={0} value={f.aylik_sinir} onChange={e => setF({ ...f, aylik_sinir: Number(e.target.value) })} /></div>
        <div className="alan"><label className="onay"><input type="checkbox" checked={f.maske} onChange={e => setF({ ...f, maske: e.target.checked })} /> {cev('Kişisel verileri maskele')}</label>
          <span className="ipucu">{cev('E-posta, telefon, IBAN, TCKN gönderilmeden önce gizlenir.')}</span></div>
      </div>
      <div className="butonlar">
        {d.bagli && <button type="button" className="btn kirmizi" style={{ marginRight: 'auto' }} onClick={async () => {
          if (!confirm(cev('Anahtar silinsin mi?'))) return
          try { al(await api.del<AiDurum>('/api/profil/yapay-zeka/anahtar')) } catch (x) { hataBildir(x) }
        }}>{cev('Anahtarı sil')}</button>}
        {d.bagli && <button type="button" className="btn" onClick={async () => {
          try { await api.post('/api/profil/yapay-zeka/dene'); bildir(cev('Bağlantı çalışıyor.')) } catch (x) { hataBildir(x) }
        }}>{cev('Bağlantıyı dene')}</button>}
        <button className="btn ana">{cev('Kaydet')}</button>
      </div>
      <h3 style={{ marginTop: 20 }}>{cev('Ajan bildirimleri')}</h3>
      <label className="onay"><input type="checkbox" checked={kullanici?.onay_epostasi ?? true} onChange={async e => {
        try { await api.put('/api/profil/onay-epostasi', { acik: e.target.checked }); await yenile() } catch (x) { hataBildir(x) }
      }} /> {cev('Ajan onayınızı beklediğinde ya da bana bildir dediğinde e-posta da gönder')}</label>
      <p className="ipucu">{cev('Uygulama içi bildirim (menüdeki “Ajanlar” rozeti) her zaman açıktır. E-posta, birincil hesabınızdan kendinize gönderilir.')}</p>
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
      <h3>{cev('Görünüm')}</h3>
      <div className="izgara">
        <div className="alan tam"><label>{cev('Okuma bölmesi')}</label>
          <label className="onay"><input type="radio" checked={duzen === 'sag'} onChange={() => setDuzen('sag')} /> {cev('Sağda (liste solda)')}</label>
          <label className="onay"><input type="radio" checked={duzen === 'alt'} onChange={() => setDuzen('alt')} /> {cev('Altta (liste üstte)')}</label>
          <span className="ipucu">{cev('Posta ekranındaki ◫ düğmesiyle de değiştirilir; aradaki çizgiyi sürükleyerek boyutlandırın.')}</span></div>
        <div className="alan tam"><label>{cev('Konu gruplaması')}</label>
          <label className="onay"><input type="radio" checked={konu === 'acik'} onChange={() => setKonu('acik')} /> {cev('Aynı konudaki iletileri tek satırda grupla')}</label>
          <label className="onay"><input type="radio" checked={konu === 'kapali'} onChange={() => setKonu('kapali')} /> {cev('Her ileti ayrı satır')}</label></div>
      </div>
      <div className="butonlar"><button className="btn ana" onClick={() => {
        localStorage.setItem('lp_duzen', duzen); localStorage.setItem('lp_konu', konu); bildir(cev('Görünüm kaydedildi.'))
      }}>{cev('Kaydet')}</button></div>
    </div>
  )
}

function Hakkinda() {
  const [surum, setSurum] = useState('')
  useEffect(() => { api.get<{ surum?: string }>('/api/durum').then(r => setSurum(r.surum ?? '')).catch(() => {}) }, [])
  return (
    <div className="kart">
      <h3>Lepus Posta {surum && <span className="ipucu">{surum}</span>}</h3>
      <p>{cev('Kendi sunucunuzda çalışan posta, takvim, yapılacaklar ve onaylı yapay zekâ ajanları.')}</p>
      <p className="ipucu">{cev('Lisans: GNU AGPL-3.0 ve NOTICE dosyasındaki ek şartlar (atıf). Kaynak kodu:')} <a href={KAYNAK_KODU} target="_blank" rel="noopener">{KAYNAK_KODU}</a></p>
      <PoweredBy />
    </div>
  )
}
