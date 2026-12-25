import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, klasorleriAl, basHarfler, boyut, kisaTarih, kisiRengi, q, type Klasor, type Kural, type Liste, type Mesaj, type MesajOzet } from '../api'
import { Modal, useDisariTik } from '../bilesenler'
import { useDurum } from '../durum'
import { YzMenusu, type YzSonuc } from '../yzmenu'
import { GorevModal } from '../gorevform'
import { Simge, type SimgeAd } from '../simge'
import { cev, YEREL } from '../dil'

type Duzen = 'sag' | 'alt'

export default function Posta() {
  const { hesap, etiketler, okunmamis, okunmamisAzalt, okunmamisYenile, bildir, hataBildir, etiketleriYenile } = useDurum()
  const [ara, setAra] = useSearchParams()
  const git = useNavigate()
  const klasor = ara.get('k') || 'INBOX'
  const sayfa = Number(ara.get('s') || 1)
  const arama = ara.get('q') || ''
  const etiket = ara.get('e') || ''
  const uid = ara.get('uid')

  const [klasorler, setKlasorler] = useState<Klasor[]>([])
  const [liste, setListe] = useState<Liste | null>(null)
  const [mesaj, setMesaj] = useState<Mesaj | null>(null)
  const [hata, setHata] = useState('')
  const [yukleniyor, setYukleniyor] = useState(false)
  const [aramaYazi, setAramaYazi] = useState(arama)
  const [duzen, setDuzen] = useState<Duzen>(() => (localStorage.getItem('lp_duzen') as Duzen) || 'sag')
  const [konuGrup, setKonuGrup] = useState(() => localStorage.getItem('lp_konu') === 'acik')
  const [acikGruplar, setAcikGruplar] = useState<Set<string>>(new Set())
  const [modalda, setModalda] = useState(false)
  const [klasorModal, setKlasorModal] = useState(false)
  const [etiketModal, setEtiketModal] = useState(false)
  const [kuralOner, setKuralOner] = useState<KuralOneri | null>(null)
  const [secim, setSecim] = useState<Set<number>>(new Set())
  const [sonSecilen, setSonSecilen] = useState<number | null>(null)
  const [aracMenu, setAracMenu] = useState<'' | 'sec' | 'tasi' | 'etiket'>('')
  const aracRef = useDisariTik(!!aracMenu, () => setAracMenu(''))
  const kap = useRef<HTMLDivElement>(null)
  const listeRef = useRef<Liste | null>(null)
  useEffect(() => { listeRef.current = liste }, [liste])

  const git2 = useCallback((p: Record<string, string | number | undefined | null>, koru = true) => {
    const yeni: Record<string, string> = koru ? Object.fromEntries(ara.entries()) : {}
    for (const [k, v] of Object.entries(p)) { if (v === undefined || v === null || v === '') delete yeni[k]; else yeni[k] = String(v) }
    setAra(yeni)
  }, [ara, setAra])

  // hesap değişince klasörler
  const klasorleriYukle = useCallback((tazele = false) => {
    if (!hesap) return
    klasorleriAl(hesap.id, tazele).then(setKlasorler)
      .catch(e => { setKlasorler([]); setHata(e.message) })
  }, [hesap])
  useEffect(() => { klasorleriYukle() }, [klasorleriYukle])

  // hesap değişince ilk klasöre dön
  const oncekiHesap = useRef(hesap?.id)
  useEffect(() => {
    if (oncekiHesap.current !== undefined && oncekiHesap.current !== hesap?.id) setAra({})
    oncekiHesap.current = hesap?.id
  }, [hesap?.id, setAra])

  const listeyiYukle = useCallback(() => {
    if (!hesap) return
    setYukleniyor(true)
    setHata('')
    api.get<Liste>(`/api/hesaplar/${hesap.id}/mesajlar${q({ k: klasor, s: sayfa, q: arama, e: etiket })}`)
      .then(setListe).catch(e => { setListe(null); setHata(e.message) }).finally(() => setYukleniyor(false))
  }, [hesap, klasor, sayfa, arama, etiket])
  useEffect(() => { listeyiYukle() }, [listeyiYukle])
  useEffect(() => setAramaYazi(arama), [arama])
  useEffect(() => { setSecim(new Set()); setSonSecilen(null) }, [hesap?.id, klasor, sayfa, arama, etiket])

  useEffect(() => {
    if (!hesap || !uid) { setMesaj(null); setModalda(false); return }
    let iptal = false
    api.get<Mesaj>(`/api/hesaplar/${hesap.id}/mesajlar/${uid}${q({ k: klasor })}`).then(m => {
      if (iptal) return
      setMesaj(m)
      const x = listeRef.current?.mesajlar.find(y => String(y.uid) === uid)
      if (x && !x.okundu && klasor === 'INBOX') okunmamisAzalt(hesap.id)
      setListe(l => l && { ...l, mesajlar: l.mesajlar.map(y => String(y.uid) === uid ? { ...y, okundu: true } : y) })
    }).catch(e => { if (!iptal) { setMesaj(null); hataBildir(e) } })
    return () => { iptal = true }
  }, [hesap, uid, klasor, okunmamisAzalt, hataBildir])

  useEffect(() => { document.body.classList.remove('cekmece') }, [klasor, etiket, hesap?.id])

  // ---- ayırıcı: sağda → genişlik, altta → yükseklik
  const [olcu, setOlcu] = useState(() => ({ gen: Number(localStorage.getItem('lp_liste_gen')) || 0, yuk: Number(localStorage.getItem('lp_liste_yuk')) || 0 }))
  const surukle = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = kap.current, ay = e.currentTarget
    if (!el) return
    e.preventDefault()
    ay.setPointerCapture(e.pointerId)
    ay.classList.add('aktif')
    document.body.classList.add('suruklen')
    const r = el.getBoundingClientRect(), yan = (el.querySelector('.yan') as HTMLElement).getBoundingClientRect().width
    let son: number | null = null
    const tasi = (ev: PointerEvent) => {
      if (duzen === 'alt') { son = Math.round(Math.min(Math.max(ev.clientY - r.top, 100), r.height - 140)); el.style.setProperty('--liste-yuk', son + 'px') }
      else { son = Math.round(Math.min(Math.max(ev.clientX - r.left - yan, 260), r.width - yan - 320)); el.style.setProperty('--liste-gen', son + 'px') }
    }
    const birak = () => {
      ay.removeEventListener('pointermove', tasi); ay.removeEventListener('pointerup', birak); ay.removeEventListener('pointercancel', birak)
      ay.classList.remove('aktif'); document.body.classList.remove('suruklen')
      if (son !== null) {
        const a = duzen === 'alt' ? 'yuk' : 'gen'
        localStorage.setItem(`lp_liste_${a}`, String(son))
        setOlcu(o => ({ ...o, [a]: son! }))
      }
    }
    ay.addEventListener('pointermove', tasi); ay.addEventListener('pointerup', birak); ay.addEventListener('pointercancel', birak)
  }
  const olcuSifirla = () => {
    const a = duzen === 'alt' ? 'yuk' : 'gen'
    localStorage.removeItem(`lp_liste_${a}`)
    setOlcu(o => ({ ...o, [a]: 0 }))
    kap.current?.style.removeProperty(duzen === 'alt' ? '--liste-yuk' : '--liste-gen')
  }
  const duzenDegistir = () => {
    const d: Duzen = duzen === 'sag' ? 'alt' : 'sag'
    localStorage.setItem('lp_duzen', d)
    setDuzen(d)
  }

  // ---- işlemler
  const islem = async (govde: Record<string, unknown>, sonra?: () => void) => {
    if (!hesap || !uid) return
    try {
      const r = await api.post<{ yazi?: string }>(`/api/hesaplar/${hesap.id}/mesajlar/${uid}/islem`, { klasor, ...govde })
      if (r.yazi) bildir(cev('Davet yanıtlandı: {0}', r.yazi))
      sonra?.()
    } catch (e) { hataBildir(e) }
  }
  const listeden = (mesajSil: boolean) => {
    if (mesajSil) setListe(l => l && { ...l, mesajlar: l.mesajlar.filter(y => String(y.uid) !== uid), toplam: l.toplam - 1 })
    git2({ uid: null })
  }
  const etiketDegis = (eid: number, ekle: boolean) => islem({ islem: ekle ? 'etiket_ekle' : 'etiket_cikar', etiket: eid }, () => {
    const anahtar = `lepus_e${eid}`
    const yeni = (x: string[]) => ekle ? [...new Set([...x, anahtar])] : x.filter(a => a !== anahtar)
    setMesaj(m => m && { ...m, etiketler: yeni(m.etiketler) })
    setListe(l => l && { ...l, mesajlar: l.mesajlar.map(y => String(y.uid) === uid ? { ...y, etiketler: yeni(y.etiketler) } : y) })
  })

  const toplu = async (islemAd: string, uidler: number[], ek: Record<string, unknown> = {}, mesajYazi = '') => {
    if (!hesap || !uidler.length) return
    setAracMenu('')
    try {
      await api.post(`/api/hesaplar/${hesap.id}/toplu`, { klasor, uidler, islem: islemAd, ...ek })
      const kume = new Set(uidler)
      const gider = ['sil', 'arsiv', 'spam', 'tasi'].includes(islemAd)
      setListe(l => {
        if (!l) return l
        if (gider) return { ...l, mesajlar: l.mesajlar.filter(m => !kume.has(m.uid)), toplam: l.toplam - uidler.length }
        return { ...l, mesajlar: l.mesajlar.map(m => !kume.has(m.uid) ? m
          : islemAd === 'okundu' || islemAd === 'okunmadi' ? { ...m, okundu: islemAd === 'okundu' }
          : islemAd === 'etiket_ekle' ? { ...m, etiketler: [...new Set([...m.etiketler, `lepus_e${ek.etiket}`])] } : m) }
      })
      if (gider && uid && kume.has(Number(uid))) git2({ uid: null })
      setSecim(new Set())
      okunmamisYenile()
      if (mesajYazi) bildir(mesajYazi)
      return true
    } catch (e) { hataBildir(e); return false }
  }

  // Taşımadan sonra: postalar tek gönderendense "bundan sonra hep buraya gitsin mi" diye sorar.
  const kuralSor = async (adresler: Set<string>, hedef: KuralHedefi) => {
    const kaynak = klasorler.find(k => k.ad === klasor)?.tur
    const [adres] = adresler
    if (!hesap || adresler.size !== 1 || !adres || adres === hesap.email.toLowerCase()) return
    if (hedef.ad === 'INBOX' || hedef.tur === 'cop' || kaynak === 'gonderilen' || kaynak === 'taslak') return
    try {
      const kurallar = await api.get<Kural[]>(`/api/hesaplar/${hesap.id}/kurallar`)
      // Sunucu taşıyan kurallardan ilk eşleşeni uygular: o zaten buraya taşıyorsa sormaya gerek yok
      const eski = kurallar.find(k => k.aktif && k.alan === 'kimden' && ['tasi', 'spam', 'sil'].includes(k.eylem) && adres.includes(k.deger.toLowerCase()))
      if (eski && (hedef.tur === 'spam' ? eski.eylem === 'spam' : eski.eylem === 'tasi' && eski.hedef === hedef.ad)) return
      setKuralOner({ adres, hedef, eski })
    } catch (e) { hataBildir(e) }
  }
  const gonderenler = (uidler: number[]) =>
    new Set((liste?.mesajlar ?? []).filter(m => uidler.includes(m.uid)).map(m => (m.kimden_adres || '').toLowerCase()))
  const tasi = async (uidler: number[], hedef: Klasor) => {
    const adresler = gonderenler(uidler)
    if (await toplu('tasi', uidler, { hedef: hedef.ad }, uidler.length > 1 ? cev('{0} posta taşındı: {1}', uidler.length, hedef.etiket) : cev('Taşındı: {0}', hedef.etiket))) kuralSor(adresler, hedef)
  }

  // İstenmeyen olarak işaretle: klasör yoksa sunucu oluşturur.
  const istenmeyen = async (uidler: number[], adres = '') => {
    const adresler = gonderenler(uidler)
    if (adres) adresler.add(adres)
    adresler.delete('')
    const klasorYoktu = !klasorler.some(x => x.tur === 'spam')
    if (!await toplu('spam', uidler, {}, uidler.length > 1 ? cev('{0} posta İstenmeyen klasörüne taşındı.', uidler.length) : cev('İstenmeyen klasörüne taşındı.'))) return
    if (klasorYoktu) klasorleriYukle(true)
    kuralSor(adresler, { ad: '', etiket: cev('İstenmeyen'), tur: 'spam' })
  }
  const istenmeyenDegil = (uidler: number[]) =>
    toplu('tasi', uidler, { hedef: 'INBOX' }, uidler.length > 1 ? cev('{0} posta Gelen Kutusu\'na taşındı.', uidler.length) : cev('Gelen Kutusu\'na taşındı.'))

  const etiketHarita = Object.fromEntries(etiketler.map(e => [e.anahtar, e]))
  const seciliK = klasorler.find(k => k.ad === klasor)
  let baslik = seciliK?.etiket || klasor
  if (etiket && etiketHarita[etiket]) baslik += ' · ' + etiketHarita[etiket].ad

  if (!hesap) return <div className="sayfa"><div className="kart">{cev('Posta hesabı yok ya da şifresi girilmemiş.')} <a href="/profil/hesaplar">{cev('Posta hesaplarım')}</a></div></div>

  const stil = { ...(olcu.gen ? { '--liste-gen': olcu.gen + 'px' } : {}), ...(olcu.yuk ? { '--liste-yuk': olcu.yuk + 'px' } : {}) } as React.CSSProperties

  return (
    <div ref={kap} className={`posta ${duzen} ${uid ? 'mesaj-acik' : ''}`} style={stil}>
      <aside className="yan">
        <button className="hesap-baslik" style={{ ['--r' as string]: hesap.renk }} title={cev('Hesabı sağ üstteki simgeden değiştirin')}
          onClick={() => (document.querySelector('.ust .avatar') as HTMLElement)?.click()}>
          <span className="nokta" /><span className="ad">{hesap.email}</span>▾
        </button>
        <h4>{cev('Klasörler')} <button className="mini" onClick={() => setKlasorModal(true)} title={cev('Klasör oluştur')}>+</button></h4>
        {klasorler.map(k => (
          <a key={k.ad} className={k.ad === klasor && !etiket ? 'secili' : ''} onClick={() => git2({ k: k.ad }, false)}>
            {k.etiket}{k.ad === 'INBOX' && okunmamis[hesap.id] ? <span className="sayi">{okunmamis[hesap.id]}</span> : null}
          </a>
        ))}
        <h4>{cev('Etiketler')} <button className="mini" onClick={() => setEtiketModal(true)} title={cev('Etiket oluştur')}>+</button></h4>
        {etiketler.length === 0 && <span className="ipucu" style={{ padding: '4px 26px', display: 'block' }}>{cev('Henüz etiket yok')}</span>}
        {etiketler.map(e => (
          <a key={e.id} className={etiket === e.anahtar ? 'secili' : ''} onClick={() => git2({ k: klasor, e: e.anahtar }, false)}>
            <span className="etiket-nokta" style={{ background: e.renk }} />{e.ad}
          </a>
        ))}
        <h4 />
        <a onClick={() => git('/kurallar')}>{cev('⚙ Kurallar')}</a>
        <a onClick={() => { klasorleriYukle(true); listeyiYukle(); okunmamisYenile() }}>{cev('↻ Yenile')}</a>
        {seciliK && !seciliK.tur && (
          <button className="yan-dugme kirmizi" onClick={async () => {
            if (!confirm(cev('{0} klasörü silinsin mi? Klasör boş olmalı.', baslik))) return
            try { await api.del(`/api/hesaplar/${hesap.id}/klasorler${q({ k: klasor })}`); bildir(cev('Klasör silindi.')); git2({}, false); klasorleriYukle(true) }
            catch (e) { hataBildir(e) }
          }}>{cev('🗑 Bu klasörü sil')}</button>
        )}
      </aside>

      <section className={`liste ${duzen === 'sag' ? 'dar' : ''}`}>
        {(() => {
          const gorunen = liste?.mesajlar ?? []
          const n = secim.size
          const secili = [...secim]
          const arsivVar = klasorler.some(x => x.tur === 'arsiv') && seciliK?.tur !== 'arsiv'
          const spamda = seciliK?.tur === 'spam'
          const dugme = (ad: SimgeAd, baslik: string, f: () => void) => <button className="ac-btn" title={baslik} onClick={f}><Simge ad={ad} /></button>
          const ilk = liste ? (liste.sayfa - 1) * 50 + 1 : 0
          return (
            <div className="arac-satir" ref={aracRef}>
              <div className="acilir">
                <button className="ac-btn sec-btn" title={cev('Seç')} onClick={() => setAracMenu(m => m === 'sec' ? '' : 'sec')}>
                  <span className={'kutu' + (n ? ' dolu' : '')}>{n ? (n === gorunen.length ? '✓' : '–') : ''}</span><span className="ok">▾</span>
                </button>
                {aracMenu === 'sec' && <div className="acilir-menu">
                  <button onClick={() => { setSecim(new Set(gorunen.map(m => m.uid))); setAracMenu('') }}>{cev('Tümü')}</button>
                  <button onClick={() => { setSecim(new Set()); setAracMenu('') }}>{cev('Hiçbiri')}</button>
                  <button onClick={() => { setSecim(new Set(gorunen.filter(m => m.okundu).map(m => m.uid))); setAracMenu('') }}>{cev('Okunmuşlar')}</button>
                  <button onClick={() => { setSecim(new Set(gorunen.filter(m => !m.okundu).map(m => m.uid))); setAracMenu('') }}>{cev('Okunmamışlar')}</button>
                </div>}
              </div>
              <span className="ac-ay" />
              {n > 0 ? <>
                <span className="secili-sayi">{n} {cev('seçili')}</span>
                {dugme('sil', seciliK?.tur === 'cop' ? cev('Kalıcı sil') : cev('Sil'), () => {
                  if (seciliK?.tur === 'cop' && !confirm(cev('{0} posta kalıcı olarak silinsin mi?', n))) return
                  toplu('sil', secili, {}, cev('{0} posta silindi.', n))
                })}
                {arsivVar && dugme('arsiv', cev('Arşivle'), () => toplu('arsiv', secili, {}, cev('{0} posta arşivlendi.', n)))}
                {dugme('zarfacik', cev('Okundu işaretle'), () => toplu('okundu', secili))}
                {dugme('zarf', cev('Okunmadı işaretle'), () => toplu('okunmadi', secili))}
                <div className="acilir">
                  {dugme('klasor', cev('Taşı'), () => setAracMenu(m => m === 'tasi' ? '' : 'tasi'))}
                  {aracMenu === 'tasi' && <div className="acilir-menu">
                    {klasorler.filter(x => x.ad !== klasor).map(x => <button key={x.ad} onClick={() => tasi(secili, x)}>{x.etiket}</button>)}
                  </div>}
                </div>
                <div className="acilir">
                  {dugme('etiket', cev('Etiket ekle'), () => setAracMenu(m => m === 'etiket' ? '' : 'etiket'))}
                  {aracMenu === 'etiket' && <div className="acilir-menu">
                    {etiketler.map(e => <button key={e.id} onClick={() => toplu('etiket_ekle', secili, { etiket: e.id }, cev('Etiket eklendi: {0}', e.ad))}><span className="etiket-nokta" style={{ background: e.renk }} />{e.ad}</button>)}
                    <button onClick={() => { setAracMenu(''); setEtiketModal(true) }}>{cev('+ Yeni etiket')}</button>
                  </div>}
                </div>
                {spamda ? dugme('zarf', cev('İstenmeyen değil (Gelen Kutusu\'na taşı)'), () => istenmeyenDegil(secili))
                  : dugme('spam', cev('İstenmeyen olarak işaretle'), () => istenmeyen(secili))}
              </> : dugme('yenile', cev('Yenile'), () => { listeyiYukle(); okunmamisYenile() })}
              <span className="ac-bos" />
              <form className="ac-ara" onSubmit={e => { e.preventDefault(); git2({ q: aramaYazi.trim(), s: null, uid: null }) }}>
                <input type="search" value={aramaYazi} onChange={e => setAramaYazi(e.target.value)} placeholder={cev('Ara: {0}', baslik)} />
              </form>
              <button className={`btn kucuk ${konuGrup ? 'aktif' : ''}`} title={cev('Aynı konudaki iletileri grupla')} onClick={() => {
                localStorage.setItem('lp_konu', konuGrup ? 'kapali' : 'acik'); setKonuGrup(!konuGrup)
              }}>{cev('☰ Konu')}</button>
              <button className="btn kucuk duzen-btn" onClick={duzenDegistir} title={cev('Okuma bölmesi: sağda / altta')}>{duzen === 'alt' ? cev('⬒ Altta') : cev('◨ Sağda')}</button>
              {liste && <span className="ac-sayfa">
                <span className="ac-sayfa-yazi">{yukleniyor ? '…' : liste.toplam ? `${ilk}–${ilk + gorunen.length - 1} / ${liste.toplam}` : '0'}</span>
                <button className="ac-btn kucuk-ok" disabled={liste.sayfa <= 1} title={cev('Daha yeni')} onClick={() => git2({ s: liste.sayfa - 1, uid: null })}>‹</button>
                <button className="ac-btn kucuk-ok" disabled={liste.sayfa >= liste.sayfa_sayisi} title={cev('Daha eski')} onClick={() => git2({ s: liste.sayfa + 1, uid: null })}>›</button>
              </span>}
            </div>
          )
        })()}
        {hata && <div className="hata-kutu">{hata}</div>}
        <div className="mesajlar">
          {liste && konuGruplari(liste.mesajlar, konuGrup).map(g => {
            const acik = acikGruplar.has(g.anahtar) || g.iletiler.some(m => String(m.uid) === uid && m !== g.iletiler[0])
            const satir = (m: MesajOzet, alt = false, sayi = 0) => {
              const kim = (seciliK?.tur === 'gonderilen' || seciliK?.tur === 'taslak') ? m.kime : m.kimden
              const isaretli = secim.has(m.uid)
              const sec = (e: React.MouseEvent) => {
                e.stopPropagation()
                const uidler = (sayi > 1 && !acik ? g.iletiler : [m]).map(x => x.uid)
                setSecim(x => {
                  const y = new Set(x)
                  if (e.shiftKey && sonSecilen !== null && liste) {
                    const sira = liste.mesajlar.map(x => x.uid)
                    const [a, b] = [sira.indexOf(sonSecilen), sira.indexOf(m.uid)].sort((p, r) => p - r)
                    if (a >= 0) sira.slice(a, b + 1).forEach(u => y.add(u))
                  } else uidler.forEach(u => isaretli ? y.delete(u) : y.add(u))
                  return y
                })
                setSonSecilen(m.uid)
              }
              return (
                <div key={m.uid} className={`ls ${m.okundu ? '' : 'yeni'} ${String(m.uid) === uid ? 'acik' : ''} ${isaretli ? 'isaretli' : ''} ${alt ? 'konu-alt' : ''}`}
                  onClick={() => git2({ uid: m.uid })}>
                  <span className={'kutu' + (isaretli ? ' dolu' : '')} onClick={sec} role="checkbox" aria-checked={isaretli}>{isaretli ? '✓' : ''}</span>
                  <span className="av" style={{ background: kisiRengi(kim) }}>{basHarfler(kim)}</span>
                  <span className="kim">
                    {sayi > 1 && <button className="konu-say" title={acik ? cev('Daralt') : cev('Konudaki iletileri göster')} onClick={e => {
                      e.stopPropagation()
                      setAcikGruplar(x => { const y = new Set(x); if (acik) y.delete(g.anahtar); else y.add(g.anahtar); return y })
                    }}>{acik ? '▾' : '▸'} {sayi}</button>}
                    {kim}
                  </span>
                  <span className="ko">
                    {m.etiketler.filter(a => etiketHarita[a]).map(a => <span key={a} className="etiket" style={{ ['--r' as string]: etiketHarita[a].renk }}>{etiketHarita[a].ad}</span>)}
                    <b>{m.konu}</b>{m.onizleme && <i> — {m.onizleme}</i>}
                  </span>
                  <span className="sag">
                    {m.yanitlandi && <span title={cev('Yanıtlandı')}><Simge ad="yanitla" boy={14} /></span>}
                    {m.davet && <span title={cev('Takvim daveti')}><Simge ad="takvim" boy={14} /></span>}
                    {m.ekli && <span title={cev('Ekli')}><Simge ad="ek" boy={14} /></span>}
                    <span className="tr">{kisaTarih(m.tarih)}</span>
                  </span>
                  <span className="hizli" onClick={e => e.stopPropagation()}>
                    {klasorler.some(x => x.tur === 'arsiv') && seciliK?.tur !== 'arsiv' &&
                      <button title={cev('Arşivle')} onClick={() => toplu('arsiv', [m.uid], {}, cev('Arşivlendi.'))}><Simge ad="arsiv" /></button>}
                    {seciliK?.tur !== 'spam' && seciliK?.tur !== 'gonderilen' && seciliK?.tur !== 'taslak' &&
                      <button title={cev('İstenmeyen olarak işaretle')} onClick={() => istenmeyen([m.uid])}><Simge ad="spam" /></button>}
                    <button title={cev('Sil')} onClick={() => {
                      if (seciliK?.tur === 'cop' && !confirm(cev('Posta kalıcı olarak silinsin mi?'))) return
                      toplu('sil', [m.uid], {}, cev('Silindi.'))
                    }}><Simge ad="sil" /></button>
                    <button title={m.okundu ? cev('Okunmadı işaretle') : cev('Okundu işaretle')} onClick={() => toplu(m.okundu ? 'okunmadi' : 'okundu', [m.uid])}>
                      <Simge ad={m.okundu ? 'zarf' : 'zarfacik'} /></button>
                  </span>
                </div>
              )
            }
            const bas = { ...g.iletiler[0], okundu: g.iletiler.every(m => m.okundu), ekli: g.iletiler.some(m => m.ekli) }
            return [satir(bas, false, g.iletiler.length), ...(acik ? g.iletiler.slice(1).map(m => satir(m, true)) : [])]
          })}
          {liste && liste.mesajlar.length === 0 && <p className="bos-yazi">{arama || etiket ? cev('Sonuç yok.') : cev('Bu klasör boş.')}</p>}
        </div>
      </section>

      <div className="ayirici" onPointerDown={surukle} onDoubleClick={olcuSifirla} title={cev('Sürükleyerek boyutlandırın · çift tık: varsayılan')} />

      {modalda && <div className="perde" onClick={() => setModalda(false)} />}
      <section className={`okuma ${modalda ? 'modalda' : ''}`}>
        {mesaj ? (
          <MesajGorunumu mesaj={mesaj} hid={hesap.id} klasor={klasor} klasorler={klasorler} geri={() => git2({ uid: null })}
            modalAc={() => setModalda(true)} modalKapat={() => setModalda(false)} etiketDegis={etiketDegis}
            islem={islem} listeden={listeden} yeniEtiket={() => setEtiketModal(true)}
            istenmeyen={() => { setModalda(false); istenmeyen([mesaj.uid], adresAl(mesaj.kimden)) }}
            istenmeyenDegil={() => { setModalda(false); istenmeyenDegil([mesaj.uid]) }}
            tasindi={hedef => kuralSor(new Set([adresAl(mesaj.kimden)]), hedef)} />
        ) : uid ? <div className="bos">{cev('Yükleniyor…')}</div> : <div className="bos">{cev('Okumak için bir mesaj seçin')}</div>}
      </section>

      {klasorModal && <KlasorModal hid={hesap.id} klasorler={klasorler} kapat={() => setKlasorModal(false)}
        tamam={ad => { setKlasorModal(false); klasorleriYukle(true); git2({ k: ad }, false) }} />}
      {etiketModal && <EtiketModal kapat={() => setEtiketModal(false)} yenile={etiketleriYenile} />}
      {kuralOner && <KuralOneriModal hid={hesap.id} {...kuralOner} kapat={() => setKuralOner(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------- mesaj
interface MesajProps {
  mesaj: Mesaj; hid: number; klasor: string; klasorler: Klasor[]
  geri: () => void; modalAc: () => void; modalKapat: () => void
  etiketDegis: (eid: number, ekle: boolean) => void
  islem: (g: Record<string, unknown>, sonra?: () => void) => Promise<void>
  listeden: (sil: boolean) => void
  yeniEtiket: () => void
  istenmeyen: () => void
  istenmeyenDegil: () => void
  tasindi: (hedef: Klasor) => void
}

function MesajGorunumu({ mesaj, hid, klasor, klasorler, geri, modalAc, modalKapat, etiketDegis, islem, listeden, yeniEtiket, istenmeyen, istenmeyenDegil, tasindi }: MesajProps) {
  const { etiketler, bildir } = useDurum()
  const git = useNavigate()
  const [menu, setMenu] = useState<'' | 'tasi' | 'etiket'>('')
  const ref = useDisariTik(!!menu, () => setMenu(''))
  const harita = Object.fromEntries(etiketler.map(e => [e.anahtar, e]))
  const yaz = (mod: string) => git(`/yaz${q({ h: hid, k: klasor, uid: mesaj.uid, mod })}`)
  const iframe = useRef<HTMLIFrameElement>(null)
  const [yz, setYz] = useState<YzSonuc | null>(null)
  const [gorevAc, setGorevAc] = useState(false)
  useEffect(() => setYz(null), [mesaj.uid, klasor])

  return (
    <>
      <div className="okuma-ust">
        <button className="btn kucuk geri" onClick={geri} style={{ marginBottom: 10 }}>{cev('‹ Geri')}</button>
        <h2>{mesaj.konu}</h2>
        {mesaj.etiketler.length > 0 && (
          <div className="etiketler">
            {mesaj.etiketler.filter(a => harita[a]).map(a => (
              <button key={a} className="etiket" style={{ ['--r' as string]: harita[a].renk }} title={cev('Etiketi kaldır')}
                onClick={() => etiketDegis(harita[a].id, false)}>{harita[a].ad} ✕</button>
            ))}
          </div>
        )}
        <div className="bilgi">
          <div><b>{cev('Kimden:')}</b> {mesaj.kimden}</div>
          <div><b>{cev('Kime:')}</b> {mesaj.kime}</div>
          {mesaj.cc && <div><b>{cev('Bilgi:')}</b> {mesaj.cc}</div>}
          {mesaj.tarih && <div><b>{cev('Tarih:')}</b> {new Date(mesaj.tarih).toLocaleString(YEREL)}</div>}
        </div>
        <div className="araclar" ref={ref}>
          <button className="btn modal-kapat" onClick={modalKapat} title={cev('Kapat (Esc)')}>{cev('✕ Kapat')}</button>
          {klasorler.find(x => x.ad === klasor)?.tur === 'taslak'
            ? <button className="btn ana" onClick={() => git(`/yaz${q({ h: hid, k: klasor, taslak: mesaj.uid })}`)}>{cev('✎ Düzenle')}</button>
            : <>
              <button className="btn ana" onClick={() => yaz('yanitla')}>{cev('↩ Yanıtla')}</button>
              <button className="btn" onClick={() => yaz('tumu')}>{cev('↩↩ Tümü')}</button>
              <button className="btn" onClick={() => yaz('ilet')}>{cev('↪ İlet')}</button>
            </>}
          <YzMenusu mesaj={mesaj} hid={hid} klasor={klasor} sonuc={setYz} />
          <button className="btn" title={cev('Bu postadan görev oluştur')} onClick={() => setGorevAc(true)}>{cev('✓ Görev')}</button>
          <div className="acilir">
            <button className="btn" onClick={() => setMenu(m => m === 'tasi' ? '' : 'tasi')}>{cev('📁 Taşı')}</button>
            {menu === 'tasi' && (
              <div className="acilir-menu">
                {klasorler.filter(k => k.ad !== klasor).map(k => (
                  <button key={k.ad} onClick={() => islem({ islem: 'tasi', hedef: k.ad }, () => { setMenu(''); modalKapat(); bildir(cev('Taşındı: {0}', k.etiket)); listeden(true); tasindi(k) })}>{k.etiket}</button>
                ))}
              </div>
            )}
          </div>
          <div className="acilir">
            <button className="btn" onClick={() => setMenu(m => m === 'etiket' ? '' : 'etiket')}>{cev('🏷 Etiket')}</button>
            {menu === 'etiket' && (
              <div className="acilir-menu">
                {etiketler.filter(e => !mesaj.etiketler.includes(e.anahtar)).map(e => (
                  <button key={e.id} onClick={() => { setMenu(''); etiketDegis(e.id, true) }}><span className="etiket-nokta" style={{ background: e.renk }} />{e.ad}</button>
                ))}
                <button onClick={() => { setMenu(''); yeniEtiket() }}>{cev('+ Yeni etiket')}</button>
              </div>
            )}
          </div>
          <button className="btn modal-ac" onClick={modalAc} title={cev('Büyük pencerede aç')}>⤢</button>
          <button className="btn" title={cev('Okunmadı yap')} onClick={() => islem({ islem: 'okunmadi' }, () => { bildir(cev('Okunmadı işaretlendi.')); listeden(false) })}>●</button>
          {klasorler.find(x => x.ad === klasor)?.tur === 'spam'
            ? <button className="btn" title={cev('Gelen Kutusu\'na taşı')} onClick={istenmeyenDegil}>{cev('✓ İstenmeyen değil')}</button>
            : <button className="btn" title={cev('İstenmeyen klasörüne taşı')} onClick={istenmeyen}>{cev('🚫 İstenmeyen')}</button>}
          <button className="btn kirmizi" onClick={() => confirm(cev('Mesaj çöpe taşınsın mı?')) && islem({ islem: 'sil' }, () => { modalKapat(); bildir(cev('Çöpe taşındı.')); listeden(true) })}>{cev('Sil')}</button>
        </div>
      </div>
      {gorevAc && <GorevModal kapat={() => setGorevAc(false)} degisti={() => bildir(cev('Yapılacaklara eklendi.'))} ilk={{
        baslik: mesaj.konu.replace(/^((re|fwd?|ynt|ilt)\s*:\s*)+/i, ''), posta_hesap_id: hid, posta_klasor: klasor, posta_uid: mesaj.uid,
        posta_konu: mesaj.konu, posta_kimden: mesaj.kimden.replace(/\s*<[^>]*>/, '') || mesaj.kimden,
        tarih: new Date().toLocaleDateString('sv-SE') }} />}
      {yz && <div className={'yz-sonuc' + (yz.hata ? ' hata' : '')}><b>{yz.baslik}</b><button className="mini" onClick={() => setYz(null)} title={cev('Kapat')}>✕</button><div>{yz.metin}</div></div>}
      {mesaj.davetler.map((d, i) => (
        <div key={i} className="davet">
          <b>📅 {d.yontem === 'CANCEL' && (cev('İPTAL:') + ' ')}{d.baslik}</b>
          <div>{d.zaman}{d.yer && ` · ${d.yer}`}</div>
          {d.duzenleyen && <div className="ipucu">{cev('Düzenleyen:')} {d.duzenleyen}</div>}
          {d.toplanti && <div>📹 <a href={d.toplanti} target="_blank" rel="noopener noreferrer">{cev('Görüşmeye katıl')}</a></div>}
          <div className="araclar">
            {d.yontem === 'REQUEST' && <>
              <button className="btn ana kucuk" onClick={() => islem({ islem: 'ACCEPTED' })}>{cev('✓ Katılıyorum')}</button>
              <button className="btn kucuk" onClick={() => islem({ islem: 'TENTATIVE' })}>{cev('? Belki')}</button>
              <button className="btn kucuk kirmizi" onClick={() => islem({ islem: 'DECLINED' })}>{cev('✕ Katılmıyorum')}</button>
            </>}
            <button className="btn kucuk" onClick={() => git('/takvim')}>{cev('Takvimde gör')}</button>
          </div>
        </div>
      ))}
      {mesaj.ekler.length > 0 && (
        <div className="ekler">
          {mesaj.ekler.map(e => (
            <a key={e.i} className="ek" href={`/api/hesaplar/${hid}/mesajlar/${mesaj.uid}/ekler/${e.i}${q({ k: klasor })}`}>
              📎 {e.ad} <span className="ipucu">{boyut(e.boyut)}</span></a>
          ))}
        </div>
      )}
      <div className="govde">
        {mesaj.html
          ? <iframe ref={iframe} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={mesaj.html} title={cev('İleti')}
              onLoad={() => { try { const f = iframe.current!; f.style.height = (f.contentDocument!.body.scrollHeight + 30) + 'px' } catch { /* boyut alınamadı */ } }} />
          : <pre>{mesaj.duz}</pre>}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- klasör + etiket modalları
const adresAl = (kimden: string) => (kimden.match(/<([^>]+@[^>]+)>/)?.[1] ?? (kimden.includes('@') ? kimden.trim() : '')).toLowerCase()
// Herkesin kullandığı servisler: alan adının tümünü İstenmeyen'e atmak önerilmez
const GENEL_ALANLAR = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'outlook.com', 'live.com', 'yahoo.com', 'yandex.com',
  'yandex.com.tr', 'icloud.com', 'me.com', 'aol.com', 'msn.com', 'proton.me', 'protonmail.com', 'mail.ru'])

type KuralHedefi = Pick<Klasor, 'ad' | 'etiket' | 'tur'>
interface KuralOneri { adres: string; hedef: KuralHedefi; eski?: Kural }

function KuralOneriModal({ hid, adres, hedef, eski, kapat }: KuralOneri & { hid: number; kapat: () => void }) {
  const { bildir, hataBildir } = useDurum()
  const [bekle, setBekle] = useState(false)
  const alan = adres.split('@')[1] || ''
  const kaydet = async (deger: string) => {
    setBekle(true)
    const v = { hesap_id: hid, ad: cev('Kimden "{0}" → {1}', deger, hedef.etiket), alan: 'kimden', deger, aktif: true, okundu: eski?.okundu ?? false,
      ...(hedef.tur === 'spam' ? { eylem: 'spam' } : { eylem: 'tasi', hedef: hedef.ad }) }
    try {
      await (eski ? api.put(`/api/kurallar/${eski.id}`, v) : api.post('/api/kurallar', v))
      bildir(eski ? cev('Kural değiştirildi: {0} → {1}', deger, hedef.etiket) : cev('Kural eklendi: {0} → {1}', deger, hedef.etiket))
      kapat()
    } catch (x) { hataBildir(x) } finally { setBekle(false) }
  }
  return (
    <Modal baslik={cev('Bu gönderen hep “{0}” klasörüne gitsin mi?', hedef.etiket)} kapat={kapat}>
      <p>{eski
        ? cev('Bu gönderen için zaten bir kural var: {0}. Değiştirirseniz “{1}” ile eşleşen yeni postalar bundan sonra “{2}” klasörüne gider.', eski.ad, eski.deger, hedef.etiket)
        : cev('Evet derseniz kural eklenir: bundan sonra Gelen Kutusu\'na düşen postalar kendiliğinden “{0}” klasörüne taşınır. Kuralları Kurallar sayfasından değiştirebilirsiniz.', hedef.etiket)}</p>
      <div className="butonlar" style={{ flexWrap: 'wrap' }}>
        <button className="btn" onClick={kapat}>{cev('Hayır')}</button>
        {eski ? <button className="btn ana" disabled={bekle} onClick={() => kaydet(eski.deger)}>{cev('Evet, kuralı değiştir')}</button> : <>
          <button className="btn ana" disabled={bekle} onClick={() => kaydet(adres)}>{cev('Evet, yalnız {0}', adres)}</button>
          {alan && !GENEL_ALANLAR.has(alan) && <button className="btn ana" disabled={bekle} onClick={() => kaydet('@' + alan)}>{cev('Evet, @{0} adreslerinin tümü', alan)}</button>}
        </>}
      </div>
    </Modal>
  )
}

function KlasorModal({ hid, klasorler, kapat, tamam }: { hid: number; klasorler: Klasor[]; kapat: () => void; tamam: (ad: string) => void }) {
  const { hataBildir, bildir } = useDurum()
  const [ad, setAd] = useState('')
  const [ust, setUst] = useState('')
  return (
    <Modal baslik={cev('Yeni klasör')} kapat={kapat}>
      <form onSubmit={async e => {
        e.preventDefault()
        try { const r = await api.post<{ ad: string }>(`/api/hesaplar/${hid}/klasorler`, { ad, ust }); bildir(cev('Klasör oluşturuldu.')); tamam(r.ad) }
        catch (x) { hataBildir(x) }
      }}>
        <div className="alan"><label>{cev('Klasör adı')}</label><input value={ad} onChange={e => setAd(e.target.value)} required maxLength={60} autoFocus /></div>
        <div className="alan" style={{ marginTop: 10 }}><label>{cev('Üst klasör')}</label>
          <select value={ust} onChange={e => setUst(e.target.value)}>
            <option value="">{cev('(Ana düzey)')}</option>
            {klasorler.filter(k => k.tur !== 'cop').map(k => <option key={k.ad} value={k.ad}>{k.etiket}</option>)}
          </select></div>
        <div className="butonlar"><button type="button" className="btn" onClick={kapat}>{cev('Vazgeç')}</button><button className="btn ana">{cev('Oluştur')}</button></div>
      </form>
    </Modal>
  )
}

export function EtiketModal({ kapat, yenile }: { kapat: () => void; yenile: () => Promise<void> }) {
  const { etiketler, hataBildir } = useDurum()
  const [ad, setAd] = useState('')
  const [renk, setRenk] = useState('#f59e0b')
  return (
    <Modal baslik={cev('Etiketler')} kapat={kapat}>
      <form style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }} onSubmit={async e => {
        e.preventDefault()
        try { await api.post('/api/etiketler', { ad, renk }); setAd(''); await yenile() } catch (x) { hataBildir(x) }
      }}>
        <div className="alan" style={{ flex: 1 }}><label>{cev('Yeni etiket')}</label><input value={ad} onChange={e => setAd(e.target.value)} required maxLength={40} placeholder={cev('ör. Acil, Müşteri, Fatura')} autoFocus /></div>
        <div className="alan"><label>{cev('Renk')}</label><input type="color" value={renk} onChange={e => setRenk(e.target.value)} style={{ width: 50, height: 38, padding: 2 }} /></div>
        <button className="btn ana">{cev('Ekle')}</button>
      </form>
      {etiketler.map(e => (
        <div key={e.id} className="satir">
          <span className="etiket" style={{ ['--r' as string]: e.renk }}>{e.ad}</span><span style={{ flex: 1 }} />
          <button className="btn kucuk kirmizi" onClick={async () => {
            if (!confirm(cev('{0} etiketi silinsin mi?', e.ad))) return
            try { await api.del(`/api/etiketler/${e.id}`); await yenile() } catch (x) { hataBildir(x) }
          }}>{cev('Sil')}</button>
        </div>
      ))}
      <p className="ipucu">{cev('Etiketler posta sunucusunda iletinin üzerinde saklanır; tüm posta hesaplarınızda kullanılabilir.')}</p>
      <div className="butonlar"><button className="btn" onClick={kapat}>{cev('Kapat')}</button></div>
    </Modal>
  )
}

// Konu gruplaması: Re:/Fw:/YNT:/İLT: önekleri atılmış konuya göre, sayfadaki iletiler birleştirilir.
const ONEK = /^\s*((re|fw|fwd|ynt|yan|ilt|i̇lt|cevap|aw|wg|tr)\s*(\[\d+\])?\s*:\s*)+/i
export const konuAnahtari = (k: string) => k.replace(ONEK, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr')
function konuGruplari(mesajlar: MesajOzet[], acik: boolean) {
  if (!acik) return mesajlar.map(m => ({ anahtar: 'u' + m.uid, iletiler: [m] }))
  const gruplar = new Map<string, MesajOzet[]>()
  for (const m of mesajlar) {
    const a = konuAnahtari(m.konu || '') || 'u' + m.uid
    gruplar.set(a, [...(gruplar.get(a) || []), m])
  }
  return [...gruplar].map(([anahtar, iletiler]) => ({ anahtar, iletiler }))
}
