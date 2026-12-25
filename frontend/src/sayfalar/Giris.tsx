import { useState } from 'react'
import { api } from '../api'
import { useDurum } from '../durum'
import { PoweredBy } from '../imza'
import { cev, dil, dilSec } from '../dil'
import { DilSecici } from '../dilsecici'

export default function Giris() {
  const { yenile } = useDurum()
  const [email, setEmail] = useState(() => localStorage.getItem('lp_eposta') || '')
  const [sifre, setSifre] = useState('')
  const [hatirla, setHatirla] = useState(() => localStorage.getItem('lp_hatirla') !== '0')
  const [hata, setHata] = useState('')
  const [bekle, setBekle] = useState(false)

  const gonder = async (e: React.FormEvent) => {
    e.preventDefault()
    setHata('')
    setBekle(true)
    try {
      await api.post('/api/giris', { email, sifre, hatirla })
      localStorage.setItem('lp_hatirla', hatirla ? '1' : '0')
      if (hatirla) localStorage.setItem('lp_eposta', email.trim())
      else localStorage.removeItem('lp_eposta')
      await yenile()
    } catch (x) {
      setHata(x instanceof Error ? x.message : String(x))
    } finally {
      setBekle(false)
    }
  }

  return (
    <div className="giris-zemin">
      <form className="giris-kart" onSubmit={gonder}>
        <div className="logo"><img src="/isaret.svg" alt="" />Lepus<span style={{ color: 'var(--lepus-yesil)' }}>Posta</span></div>
        <p className="ipucu" style={{ margin: '0 0 18px' }}>{cev('Firmanızın e-posta adresi ve e-posta şifrenizle girin.')}</p>
        <div className="alan"><label>{cev('E-posta adresi')}</label>
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" autoFocus={!email} required /></div>
        <div className="alan" style={{ marginTop: 12 }}><label>{cev('E-posta şifresi')}</label>
          <input type="password" value={sifre} onChange={e => setSifre(e.target.value)} autoComplete="current-password" autoFocus={!!email} required /></div>
        <label className="onay" style={{ marginTop: 12 }}><input type="checkbox" checked={hatirla} onChange={e => setHatirla(e.target.checked)} /> {cev('Beni hatırla')}</label>
        <p className="ipucu" style={{ margin: '4px 0 0 24px' }}>{hatirla
          ? cev('Bu cihazda açık kalırsınız; kullandıkça 30 gün uzar. E-posta adresiniz hatırlanır.')
          : cev('Ortak bilgisayar: oturum tarayıcı kapanınca ya da en geç 12 saatte kapanır.')}</p>
        {hata && <div className="hata-kutu" style={{ margin: '12px 0 0' }}>{hata}</div>}
        <button className="btn ana" disabled={bekle} style={{ width: '100%', justifyContent: 'center', padding: 10, marginTop: 16 }}>
          {bekle ? cev('Doğrulanıyor…') : cev('Giriş')}
        </button>
        <p className="ipucu" style={{ margin: '14px 0 0' }}>{cev('Şifreniz posta sunucusunda doğrulanır; LepusPosta ayrı bir şifre istemez.')}</p>
        <div style={{ textAlign: 'center', marginTop: 14 }}><DilSecici secili={dil} sec={dilSec} /></div>
        <PoweredBy />
      </form>
    </div>
  )
}
