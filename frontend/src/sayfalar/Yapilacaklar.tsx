// Yapılacaklar: görünümler (Bugün/Yaklaşan/Tümü/Tamamlanan) + listeler, hızlı ekleme, ayrıntı paneli.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, gunAdi, q, type Gorev, type GorevForm, type GorevOzet } from '../api'
import { Modal } from '../bilesenler'
import { useDurum } from '../durum'
import { GorevFormu } from '../gorevform'
import { cev, YEREL } from '../dil'

const GRUP: Record<string, string> = { Gecikmiş: cev('Gecikmiş'), Bugün: cev('Bugün'), Yaklaşan: cev('Yaklaşan'), Tarihsiz: cev('Tarihsiz'), 'Son tamamlananlar': cev('Son tamamlananlar') }
const GORUNUM: Record<string, [string, string]> = { bugun: ['☀', cev('Bugün')], yaklasan: ['📆', cev('Yaklaşan')], tumu: ['📋', cev('Tümü')], tamamlanan: ['✓', cev('Tamamlanan')] }
const RENKLER = ['#156f8a', '#16a34a', '#f59e0b', '#ef4444', '#8b5cf6', '#0ea5e9', '#d946ef', '#64748b']
const genis = () => window.innerWidth >= 1000

interface Cozum { baslik: string; tarih: string | null; saat: string | null; onemli: boolean }

export default function Yapilacaklar() {
  const { hataBildir, onaySayiYenile } = useDurum()
  const [ara, setAra] = useSearchParams()
  const gorunum = ara.get('v') || (ara.get('l') ? 'tumu' : 'bugun')
  const liste = Number(ara.get('l')) || null
  const secId = Number(ara.get('g')) || null
  const [gorevler, setGorevler] = useState<Gorev[]>([])
  const [ozet, setOzet] = useState<GorevOzet | null>(null)
  const [metin, setMetin] = useState('')
  const [cozum, setCozum] = useState<Cozum | null>(null)
  const [takvime, setTakvime] = useState(false)
  const [yeniListe, setYeniListe] = useState(false)
  const [tek, setTek] = useState<Gorev | null>(null)      // ?g= ile açılan, listede olmayan görev

  const yukle = useCallback(() => {
    api.get<Gorev[]>(`/api/gorevler${q({ gorunum, liste })}`).then(setGorevler).catch(hataBildir)
    api.get<GorevOzet>('/api/gorevler/ozet').then(setOzet).catch(() => {})
    onaySayiYenile()
  }, [gorunum, liste, hataBildir, onaySayiYenile])
  useEffect(() => { yukle() }, [yukle])

  const secili = gorevler.find(g => g.id === secId) ?? (tek?.id === secId ? tek : null)
  useEffect(() => {
    if (secId && !gorevler.some(g => g.id === secId) && tek?.id !== secId) api.get<Gorev>(`/api/gorevler/${secId}`).then(setTek).catch(() => {})
  }, [secId, gorevler, tek])
  const sec = (id: number | null) => { const y = Object.fromEntries(ara.entries()); if (id) y.g = String(id); else delete y.g; setAra(y) }
  const gorunumSec = (v: string | null, l: number | null = null) => setAra(Object.fromEntries(Object.entries({ v: v ?? '', l: l ? String(l) : '' }).filter(([, x]) => x)))

  // Yazarken ne anlaşıldığını göster (sunucuda kural tabanlı, yapay zekâsız)
  useEffect(() => {
    if (!metin.trim()) { setCozum(null); return }
    const t = setTimeout(() => api.post<Cozum>('/api/gorevler/coz', { metin }).then(setCozum).catch(() => {}), 250)
    return () => clearTimeout(t)
  }, [metin])

  const ekle = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!metin.trim()) return
    try {
      const g = await api.post<Gorev>('/api/gorevler/hizli', { metin, liste_id: liste, takvimde: takvime,
        tarih: gorunum === 'bugun' ? ozet?.bugun_tarih : null })
      setMetin('')
      yukle()
      if (!g.tarih && gorunum === 'yaklasan') sec(g.id)
    } catch (x) { hataBildir(x) }
  }
  const tamamla = async (g: Gorev) => {
    setGorevler(l => l.map(x => x.id === g.id ? { ...x, tamam: !g.tamam } : x))
    try { await api.patch(`/api/gorevler/${g.id}/tamam`, { tamam: !g.tamam }); yukle() } catch (x) { hataBildir(x); yukle() }
  }
  const ertele = async (g: Gorev, gun: number) => {
    try { await api.post(`/api/gorevler/${g.id}/ertele`, { gun }); yukle() } catch (x) { hataBildir(x) }
  }

  const gruplar = useMemo(() => {
    const bugun = ozet?.bugun_tarih ?? new Date().toISOString().slice(0, 10)
    if (gorunum === 'tamamlanan') return [[cev('Tamamlanan'), gorevler]] as [string, Gorev[]][]
    const g: Record<string, Gorev[]> = { Gecikmiş: [], Bugün: [], Yaklaşan: [], Tarihsiz: [], 'Son tamamlananlar': [] }
    for (const x of gorevler) {
      if (x.tamam) (gorunum === 'bugun' ? g.Bugün : g['Son tamamlananlar']).push(x)
      else if (!x.tarih) g.Tarihsiz.push(x)
      else if (x.tarih < bugun) g.Gecikmiş.push(x)
      else if (x.tarih === bugun) g.Bugün.push(x)
      else g.Yaklaşan.push(x)
    }
    return Object.entries(g).filter(([, l]) => l.length)
  }, [gorevler, gorunum, ozet])

  const listeAd = liste ? ozet?.listeler.find(l => l.id === liste)?.ad : null
  const baslik = listeAd ?? GORUNUM[gorunum]?.[1] ?? cev('Görevler')
  const bugunYazi = new Date().toLocaleDateString(YEREL, { day: 'numeric', month: 'long', weekday: 'long' })
  const formIlk: GorevForm | null = useMemo(() => secili ? { ...secili } : null, [secili])
  const panel = formIlk && <GorevFormu ilk={formIlk} listeler={ozet?.listeler ?? []} kaydedildi={g => { if (!g) sec(null); setTek(null); yukle() }}
    kapat={genis() ? undefined : () => sec(null)} />

  return (
    <div className="yap-kab">
      <aside className="yan2">
        <h4>{cev('Yapılacaklar')}</h4>
        {Object.entries(GORUNUM).map(([k, [s, y]]) => (
          <a key={k} className={!liste && gorunum === k ? 's' : ''} onClick={() => gorunumSec(k === 'bugun' ? null : k)}>
            {s} {y}{ozet && k !== 'tamamlanan' && <span className={'n' + (k === 'bugun' && ozet.geciken ? ' kirmizi-yazi' : '')}>{ozet[k as 'bugun' | 'yaklasan' | 'tumu'] || ''}</span>}
          </a>
        ))}
        <h4>{cev('Listelerim')} <button className="mini" title={cev('Liste ekle')} onClick={() => setYeniListe(true)}>+</button></h4>
        {ozet?.listeler.map(l => (
          <a key={l.id} className={liste === l.id ? 's' : ''} onClick={() => gorunumSec(null, l.id)}>
            <span className="etiket-nokta" style={{ background: l.renk }} />{l.ad}<span className="n">{l.sayi || ''}</span>
          </a>
        ))}
        {ozet && !ozet.listeler.length && <span className="ipucu" style={{ padding: '4px 18px', display: 'block' }}>{cev('Henüz liste yok')}</span>}
        {liste && <button className="yan-dugme kirmizi" onClick={async () => {
          if (!confirm(cev('{0} listesi silinsin mi? İçindeki görevler silinmez, listesiz kalır.', listeAd))) return
          try { await api.del(`/api/gorev-listeleri/${liste}`); gorunumSec(null) ; yukle() } catch (x) { hataBildir(x) }
        }}>{cev('🗑 Bu listeyi sil')}</button>}
      </aside>

      <div className="yap-orta">
        <h2>{baslik}{gorunum === 'bugun' && !liste && <span className="ipucu"> · {bugunYazi}</span>}</h2>
        {gorunum !== 'tamamlanan' && <form className="hizli-ekle" onSubmit={ekle}>
          <span className="yuvarlak" />
          <input value={metin} onChange={e => setMetin(e.target.value)} maxLength={300}
            placeholder={cev('Yeni görev… (ör. “Ayşe Hanım\'ı ara yarın 10:00”, “fatura öde 28.12 !”)')} />
          <label className="cip3" title={cev('Tarihli görev takvimde de görünsün')}><input type="checkbox" checked={takvime} onChange={e => setTakvime(e.target.checked)} /> {cev('Takvime ekle')}</label>
          <button className="btn ana kucuk" disabled={!metin.trim()}>{cev('Ekle')}</button>
        </form>}
        {cozum && (cozum.tarih || cozum.saat || cozum.onemli) && <p className="cozum">
          “<b>{cozum.baslik}</b>” · 📅 {gunAdi(cozum.tarih)}{cozum.saat && ` ${cozum.saat}`}{cozum.onemli && (' ' + cev('· önemli'))}
          {takvime && ' · takvimde'}</p>}
        {gruplar.map(([ad, l]) => (
          <div key={ad} className="grup">
            <h3 className={ad === 'Gecikmiş' ? 'kirmizi-yazi' : ''}>{GRUP[ad] ?? ad} · {l.length}</h3>
            {l.map(g => (
              <div key={g.id} className={`gorev ${g.tamam ? 'bitti' : ''} ${g.id === secId ? 'secili' : ''}`} onClick={() => sec(g.id)}>
                <button className={'yuvarlak' + (g.tamam ? ' dolu' : '')} title={g.tamam ? cev('Geri al') : cev('Tamamlandı')}
                  onClick={e => { e.stopPropagation(); tamamla(g) }}>{g.tamam ? '✓' : ''}</button>
                <div className="ic"><b>{g.baslik}</b>
                  {(g.notlar || g.posta_konu) && <small>{g.posta_konu && `📧 ${g.posta_konu}${g.notlar ? ' · ' : ''}`}{g.notlar}</small>}</div>
                <span className={'tarih' + (!g.tamam && ad === 'Gecikmiş' ? ' gec' : '')}>
                  {g.onemli && <span className="on">{cev('önemli')}</span>}
                  {g.liste_ad && !liste && <span className="lst" style={{ ['--r' as string]: g.liste_renk ?? '#156f8a' }}>{g.liste_ad}</span>}
                  {g.takvimde && <span className="tk" title={cev('Takvimde')}>📅</span>}
                  {g.hatirlatma_dk !== null && <span title={cev('Hatırlatma var')}>⏰</span>}
                  {gunAdi(g.tarih)}{g.saat && ` ${g.saat}`}
                  {!g.tamam && ad === 'Gecikmiş' && <button className="mini2" title={cev('Bugüne al')} onClick={e => { e.stopPropagation(); ertele(g, 1) }}>{cev('→ yarın')}</button>}
                </span>
              </div>
            ))}
          </div>
        ))}
        {!gruplar.length && <p className="bos-yazi">{gorunum === 'bugun' ? cev('Bugün için görev yok. Yukarıdan ekleyin.') : cev('Görev yok.')}</p>}
      </div>

      {genis() && <div className="yap-sag">
        {panel ?? <div className="kart ipucu" style={{ margin: 0 }}>{cev('Ayrıntı için bir görev seçin. Gelen bir postadan görev oluşturmak için postayı açıp')} <b>{cev('✓ Görev')}</b> {cev('düğmesine basın.')}</div>}
      </div>}
      {!genis() && panel && <Modal baslik={cev('Görev')} kapat={() => sec(null)}>{panel}</Modal>}
      {yeniListe && <ListeModal kapat={() => setYeniListe(false)} tamam={id => { setYeniListe(false); yukle(); gorunumSec(null, id) }} />}
    </div>
  )
}

function ListeModal({ kapat, tamam }: { kapat: () => void; tamam: (id: number) => void }) {
  const { hataBildir } = useDurum()
  const [ad, setAd] = useState('')
  const [renk, setRenk] = useState(RENKLER[0])
  return (
    <Modal baslik={cev('Yeni liste')} kapat={kapat}>
      <form onSubmit={async e => {
        e.preventDefault()
        try { tamam((await api.post<{ id: number }>('/api/gorev-listeleri', { ad, renk })).id) } catch (x) { hataBildir(x) }
      }}>
        <div className="alan"><label>{cev('Ad')}</label><input value={ad} onChange={e => setAd(e.target.value)} maxLength={60} required autoFocus placeholder={cev('ör. İş, Kişisel, Web projesi')} /></div>
        <div className="renk-paleti" style={{ margin: '10px 0' }}>{RENKLER.map(r => <button type="button" key={r} className={r === renk ? 'secili' : ''} style={{ background: r }} onClick={() => setRenk(r)} />)}</div>
        <div className="butonlar"><button type="button" className="btn" onClick={kapat}>{cev('Vazgeç')}</button><button className="btn ana">{cev('Ekle')}</button></div>
      </form>
    </Modal>
  )
}

