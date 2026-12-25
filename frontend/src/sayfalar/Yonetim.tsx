import { useCallback, useEffect, useState } from 'react'
import { NavLink, useParams } from 'react-router-dom'
import { api } from '../api'
import { Modal } from '../bilesenler'
import { useDurum } from '../durum'
import { cev, YEREL } from '../dil'
import { ModulYonetimi } from '../moduller'
import YzIstekleri from './YzIstekleri'

interface Alan { id: number; alan: string; imap_host: string; imap_port: number; smtp_host: string; smtp_port: number; ad_denetimi: boolean; kullanici: number }
interface Fcm { var: boolean; proje: string; hesap: string; telefon: number }
interface Uye { id: number; ad: string; email: string; rol: string; aktif: boolean; son_giris: string | null; son_etkinlik: string | null }
const BOS = { alan: '', imap_host: '', imap_port: 993, smtp_host: '', smtp_port: 465, ad_denetimi: false }
const tarih = (s: string | null) => s ? new Date(s).toLocaleString(YEREL, { dateStyle: 'short', timeStyle: 'short' }) : '—'

// Profil sayfası gibi: solda bölümler, sağda seçilen bölüm (sayfa alta doğru uzamaz)
export default function Yonetim() {
  const { bolum = '' } = useParams()
  const { kullanici, bildir, hataBildir } = useDurum()
  const [alanlar, setAlanlar] = useState<Alan[]>([])
  const [uyeler, setUyeler] = useState<Uye[]>([])
  const [f, setF] = useState<(typeof BOS & { id?: number }) | null>(null)
  const [fcm, setFcm] = useState<Fcm | null>(null)

  const yukle = useCallback(() => {
    api.get<Alan[]>('/api/yonetim/alan-adlari').then(setAlanlar).catch(hataBildir)
    api.get<Uye[]>('/api/yonetim/kullanicilar').then(setUyeler).catch(hataBildir)
    api.get<Fcm>('/api/yonetim/bildirim').then(setFcm).catch(hataBildir)
  }, [hataBildir])
  useEffect(yukle, [yukle])

  if (kullanici?.rol !== 'yonetici') return <div className="sayfa"><div className="kart">{cev('Bu sayfa yalnız yöneticiler içindir.')}</div></div>
  const degis = async (u: Uye, v: Partial<Uye>) => {
    try { await api.patch(`/api/yonetim/kullanicilar/${u.id}`, v); yukle() } catch (x) { hataBildir(x) }
  }

  return (
    <div className={`sayfa profil${bolum === 'yz-istekleri' ? ' genis' : ''}`}>
      <nav className="profil-menu">
        <div className="profil-kimlik"><div className="avatar">🛡</div>
          <div><b>{cev('Yönetim')}</b><small>{kullanici.firma}</small></div></div>
        <NavLink to="/yonetim" end>{cev('Alan adları')}</NavLink>
        <NavLink to="/yonetim/kullanicilar">{cev('Kullanıcılar')}</NavLink>
        <NavLink to="/yonetim/bildirim">{cev('Telefon bildirimleri')}</NavLink>
        <NavLink to="/yonetim/yz-istekleri">{cev('Yapay zekâ istekleri')}</NavLink>
        <NavLink to="/yonetim/moduller">{cev('Ek modüller')}</NavLink>
      </nav>
      <div className="profil-icerik">
      {bolum === '' && <div className="kart">
        <div className="kart-ust"><h3>{cev('Alan adları')}</h3><button className="btn ana" onClick={() => setF({ ...BOS })}>{cev('+ Alan adı')}</button></div>
        <p className="ipucu" style={{ marginTop: 0 }}>{cev('Yalnız bu alan adlarındaki adresler kendi posta şifreleriyle giriş yapabilir.')}</p>
        <div className="tablo-kap"><table className="tablo">
          <thead><tr><th>{cev('Alan adı')}</th><th>IMAP</th><th>SMTP</th><th>{cev('Kullanıcı')}</th><th /></tr></thead>
          <tbody>{alanlar.map(a => (
            <tr key={a.id}><td><b>@{a.alan}</b></td><td>{a.imap_host}:{a.imap_port}</td><td>{a.smtp_host}:{a.smtp_port}</td><td>{a.kullanici}</td>
              <td><button className="btn kucuk" onClick={() => setF({ ...a })}>{cev('Değiştir')}</button></td></tr>
          ))}</tbody>
        </table></div>
      </div>}

      {bolum === 'kullanicilar' && <div className="kart">
        <h3>{cev('Kullanıcılar')}</h3>
        <div className="tablo-kap"><table className="tablo">
          <thead><tr><th>{cev('Ad')}</th><th>{cev('E-posta')}</th><th>{cev('Rol')}</th><th>{cev('Son giriş')}</th><th>{cev('Son etkinlik')}</th><th>{cev('Durum')}</th></tr></thead>
          <tbody>{uyeler.map(u => (
            <tr key={u.id} style={u.aktif ? undefined : { opacity: .55 }}>
              <td>{u.ad}</td><td>{u.email}</td>
              <td><select value={u.rol} disabled={u.id === kullanici.id} onChange={e => degis(u, { rol: e.target.value })}>
                <option value="kullanici">{cev('Kullanıcı')}</option><option value="yonetici">{cev('Yönetici')}</option></select></td>
              <td>{tarih(u.son_giris)}</td><td>{tarih(u.son_etkinlik)}</td>
              <td>{u.id === kullanici.id ? <span className="durum">{cev('siz')}</span>
                : <button className={`btn kucuk ${u.aktif ? 'kirmizi' : ''}`} onClick={() => {
                  if (u.aktif && !confirm(cev('{0} kapatılsın mı? Açık oturumları da kapanır.', u.email))) return
                  degis(u, { aktif: !u.aktif })
                }}>{u.aktif ? cev('Kapat') : cev('Aç')}</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <p className="ipucu">{cev('Kullanıcılar ilk girişte kendiliğinden oluşur. Kapatılan kullanıcı giriş yapamaz ve rehberde görünmez.')}</p>
      </div>}

      {bolum === 'bildirim' && <div className="kart">
        <h3>{cev('Telefon bildirimleri')}</h3>
        <p className="ipucu" style={{ marginTop: 0 }}>{cev('Lepus Posta telefon uygulaması yeni postayı Firebase Cloud Messaging ile bildirir. Firebase konsolunda Proje ayarları › Hizmet hesapları › Yeni özel anahtar oluştur ile indirdiğiniz JSON dosyasını yükleyin.')}</p>
        {fcm?.var
          ? <p>{cev('Firebase projesi: {0}', fcm.proje)} · <span style={{ color: "var(--soluk)" }}>{fcm.hesap}</span><br />{cev('Bildirimi açık telefon: {0}', fcm.telefon)}</p>
          : <p style={{ color: "var(--soluk)" }}>{cev('Anahtar yüklenmedi; telefonlara bildirim gitmez.')}</p>}
        <div className="butonlar" style={{ justifyContent: 'flex-start' }}>
          <label className="btn ana">{fcm?.var ? cev('Anahtarı değiştir') : cev('Anahtar dosyası yükle')}
            <input type="file" accept=".json,application/json" hidden onChange={async e => {
              const dosya = e.target.files?.[0]
              e.target.value = ''
              if (!dosya) return
              try { await api.put('/api/yonetim/bildirim', { anahtar: await dosya.text() }); bildir(cev('Anahtar kaydedildi.')); yukle() } catch (x) { hataBildir(x) }
            }} /></label>
          {fcm?.var && <button className="btn" onClick={async () => {
            try { const r = await api.post<{ gonderilen: number }>('/api/yonetim/bildirim/dene'); bildir(cev('Deneme bildirimi gönderildi ({0} telefon).', r.gonderilen)) } catch (x) { hataBildir(x) }
          }}>{cev('Telefonuma deneme gönder')}</button>}
          {fcm?.var && <button className="btn kirmizi" onClick={async () => {
            if (!confirm(cev('Anahtar silinsin mi? Telefonlara bildirim gitmez.'))) return
            try { await api.del('/api/yonetim/bildirim'); yukle() } catch (x) { hataBildir(x) }
          }}>{cev('Sil')}</button>}
        </div>
      </div>}

      {bolum === 'yz-istekleri' && <YzIstekleri />}

      {bolum === 'moduller' && <ModulYonetimi gomulu />}
      </div>

      {f && (
        <Modal baslik={f.id ? cev('Alan adını değiştir') : cev('Yeni alan adı')} kapat={() => setF(null)}>
          <form onSubmit={async e => {
            e.preventDefault()
            try {
              if (f.id) await api.put(`/api/yonetim/alan-adlari/${f.id}`, f); else await api.post('/api/yonetim/alan-adlari', f)
              bildir(cev('Alan adı kaydedildi.')); setF(null); yukle()
            } catch (x) { hataBildir(x) }
          }}>
            <div className="izgara">
              <div className="alan tam"><label>{cev('Alan adı *')}</label><input value={f.alan} placeholder="ornek.com" required autoFocus onChange={e => {
                const v = e.target.value.trim().toLowerCase()
                setF({ ...f, alan: v, imap_host: f.imap_host && f.imap_host !== `mail.${f.alan}` ? f.imap_host : `mail.${v}`,
                  smtp_host: f.smtp_host && f.smtp_host !== `mail.${f.alan}` ? f.smtp_host : `mail.${v}` })
              }} /></div>
              <div className="alan"><label>{cev('IMAP sunucusu *')}</label><input value={f.imap_host} onChange={e => setF({ ...f, imap_host: e.target.value })} required /></div>
              <div className="alan"><label>{cev('IMAP kapı')}</label><input type="number" value={f.imap_port} onChange={e => setF({ ...f, imap_port: Number(e.target.value) })} /></div>
              <div className="alan"><label>{cev('SMTP sunucusu *')}</label><input value={f.smtp_host} onChange={e => setF({ ...f, smtp_host: e.target.value })} required /></div>
              <div className="alan"><label>{cev('SMTP kapı')}</label><input type="number" value={f.smtp_port} onChange={e => setF({ ...f, smtp_port: Number(e.target.value) })} /></div>
              <div className="alan tam"><label className="onay"><input type="checkbox" checked={f.ad_denetimi} onChange={e => setF({ ...f, ad_denetimi: e.target.checked })} /> {cev('Sertifika adını denetle')}</label></div>
            </div>
            <div className="butonlar"><button type="button" className="btn" onClick={() => setF(null)}>{cev('Vazgeç')}</button><button className="btn ana">{cev('Kaydet')}</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}
