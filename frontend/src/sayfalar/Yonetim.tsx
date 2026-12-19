import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { Modal } from '../bilesenler'
import { useDurum } from '../durum'

interface Alan { id: number; alan: string; imap_host: string; imap_port: number; smtp_host: string; smtp_port: number; ad_denetimi: boolean; kullanici: number }
interface Uye { id: number; ad: string; email: string; rol: string; aktif: boolean; son_giris: string | null; son_etkinlik: string | null }
const BOS = { alan: '', imap_host: '', imap_port: 993, smtp_host: '', smtp_port: 465, ad_denetimi: false }
const tarih = (s: string | null) => s ? new Date(s).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—'

export default function Yonetim() {
  const { kullanici, bildir, hataBildir } = useDurum()
  const [alanlar, setAlanlar] = useState<Alan[]>([])
  const [uyeler, setUyeler] = useState<Uye[]>([])
  const [f, setF] = useState<(typeof BOS & { id?: number }) | null>(null)

  const yukle = useCallback(() => {
    api.get<Alan[]>('/api/yonetim/alan-adlari').then(setAlanlar).catch(hataBildir)
    api.get<Uye[]>('/api/yonetim/kullanicilar').then(setUyeler).catch(hataBildir)
  }, [hataBildir])
  useEffect(yukle, [yukle])

  if (kullanici?.rol !== 'yonetici') return <div className="sayfa"><div className="kart">Bu sayfa yalnız yöneticiler içindir.</div></div>
  const degis = async (u: Uye, v: Partial<Uye>) => {
    try { await api.patch(`/api/yonetim/kullanicilar/${u.id}`, v); yukle() } catch (x) { hataBildir(x) }
  }

  return (
    <div className="sayfa">
      <div className="kart">
        <div className="kart-ust"><h3>Alan adları</h3><button className="btn ana" onClick={() => setF({ ...BOS })}>+ Alan adı</button></div>
        <p className="ipucu" style={{ marginTop: 0 }}>Yalnız bu alan adlarındaki adresler kendi posta şifreleriyle giriş yapabilir.</p>
        <div className="tablo-kap"><table className="tablo">
          <thead><tr><th>Alan adı</th><th>IMAP</th><th>SMTP</th><th>Kullanıcı</th><th /></tr></thead>
          <tbody>{alanlar.map(a => (
            <tr key={a.id}><td><b>@{a.alan}</b></td><td>{a.imap_host}:{a.imap_port}</td><td>{a.smtp_host}:{a.smtp_port}</td><td>{a.kullanici}</td>
              <td><button className="btn kucuk" onClick={() => setF({ ...a })}>Değiştir</button></td></tr>
          ))}</tbody>
        </table></div>
      </div>

      <div className="kart">
        <h3>Kullanıcılar</h3>
        <div className="tablo-kap"><table className="tablo">
          <thead><tr><th>Ad</th><th>E-posta</th><th>Rol</th><th>Son giriş</th><th>Son etkinlik</th><th>Durum</th></tr></thead>
          <tbody>{uyeler.map(u => (
            <tr key={u.id} style={u.aktif ? undefined : { opacity: .55 }}>
              <td>{u.ad}</td><td>{u.email}</td>
              <td><select value={u.rol} disabled={u.id === kullanici.id} onChange={e => degis(u, { rol: e.target.value })}>
                <option value="kullanici">Kullanıcı</option><option value="yonetici">Yönetici</option></select></td>
              <td>{tarih(u.son_giris)}</td><td>{tarih(u.son_etkinlik)}</td>
              <td>{u.id === kullanici.id ? <span className="durum">siz</span>
                : <button className={`btn kucuk ${u.aktif ? 'kirmizi' : ''}`} onClick={() => {
                  if (u.aktif && !confirm(`${u.email} kapatılsın mı? Açık oturumları da kapanır.`)) return
                  degis(u, { aktif: !u.aktif })
                }}>{u.aktif ? 'Kapat' : 'Aç'}</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <p className="ipucu">Kullanıcılar ilk girişte kendiliğinden oluşur. Kapatılan kullanıcı giriş yapamaz ve rehberde görünmez.</p>
      </div>

      {f && (
        <Modal baslik={f.id ? 'Alan adını değiştir' : 'Yeni alan adı'} kapat={() => setF(null)}>
          <form onSubmit={async e => {
            e.preventDefault()
            try {
              if (f.id) await api.put(`/api/yonetim/alan-adlari/${f.id}`, f); else await api.post('/api/yonetim/alan-adlari', f)
              bildir('Alan adı kaydedildi.'); setF(null); yukle()
            } catch (x) { hataBildir(x) }
          }}>
            <div className="izgara">
              <div className="alan tam"><label>Alan adı *</label><input value={f.alan} placeholder="ornek.com" required autoFocus onChange={e => {
                const v = e.target.value.trim().toLowerCase()
                setF({ ...f, alan: v, imap_host: f.imap_host && f.imap_host !== `mail.${f.alan}` ? f.imap_host : `mail.${v}`,
                  smtp_host: f.smtp_host && f.smtp_host !== `mail.${f.alan}` ? f.smtp_host : `mail.${v}` })
              }} /></div>
              <div className="alan"><label>IMAP sunucusu *</label><input value={f.imap_host} onChange={e => setF({ ...f, imap_host: e.target.value })} required /></div>
              <div className="alan"><label>IMAP kapı</label><input type="number" value={f.imap_port} onChange={e => setF({ ...f, imap_port: Number(e.target.value) })} /></div>
              <div className="alan"><label>SMTP sunucusu *</label><input value={f.smtp_host} onChange={e => setF({ ...f, smtp_host: e.target.value })} required /></div>
              <div className="alan"><label>SMTP kapı</label><input type="number" value={f.smtp_port} onChange={e => setF({ ...f, smtp_port: Number(e.target.value) })} /></div>
              <div className="alan tam"><label className="onay"><input type="checkbox" checked={f.ad_denetimi} onChange={e => setF({ ...f, ad_denetimi: e.target.checked })} /> Sertifika adını denetle</label></div>
            </div>
            <div className="butonlar"><button type="button" className="btn" onClick={() => setF(null)}>Vazgeç</button><button className="btn ana">Kaydet</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}
