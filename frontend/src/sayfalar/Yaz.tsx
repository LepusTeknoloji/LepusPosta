import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, boyut, q, type Ek } from '../api'
import { AliciAlani } from '../bilesenler'
import { useDurum } from '../durum'
import { YZ_TASLAK } from '../yzmenu'
import { htmlMetin, metinHtml, ZenginEditor } from '../editor'
import { cev } from '../dil'

export interface YazForm {
  hesap_id: number; kime: string; cc: string; bcc: string; konu: string; govde: string; html: string
  in_reply_to: string; references: string; kaynak_k: string; kaynak_uid: number | null; mod: string; ileti_ekleri: Ek[]
  taslak_k?: string; taslak_uid?: number | null; onay_id?: number | null
}

const imzaHtml = (imza: string) => imza ? `<p></p><p>-- <br>${metinHtml(imza).replace(/<\/p><p>/g, '<br>').replace(/^<p>|<\/p>$/g, '')}</p>` : ''

export default function Yaz() {
  const { hesaplar, hesap, kullanici, bildir, hataBildir } = useDurum()
  const [ara] = useSearchParams()
  const git = useNavigate()
  const mod = ara.get('mod') || ''
  const uid = ara.get('uid')
  const taslakUid = ara.get('taslak')
  const onayId = ara.get('onay')
  const k = ara.get('k') || 'INBOX'
  const hid = Number(ara.get('h')) || hesap?.id || 0
  const [f, setF] = useState<YazForm | null>(null)
  const [ccAcik, setCcAcik] = useState(false)
  const [duz, setDuz] = useState(() => localStorage.getItem('lp_duz_metin') === '1')
  const [ekler, setEkler] = useState<File[]>([])
  const [secilenEkler, setSecilenEkler] = useState<number[]>([])
  const [bekle, setBekle] = useState<'' | 'gonder' | 'taslak'>('')

  useEffect(() => {
    const al = (v: YazForm) => {
      // ✨ menüsünden gelen yapay zekâ taslağı yanıtın başına
      let yzHtml = ''
      try {
        const t = JSON.parse(sessionStorage.getItem(YZ_TASLAK) || 'null')
        if (t && mod && t.hid === hid && String(t.uid) === uid) yzHtml = t.html
      } catch { /* yok say */ }
      sessionStorage.removeItem(YZ_TASLAK)
      if (yzHtml) { v = { ...v, html: yzHtml + (v.html ?? metinHtml(v.govde || '')) }; setDuz(false) }
      setF({ ...v, bcc: v.bcc ?? '', html: v.html ?? metinHtml(v.govde || '') })
      setCcAcik(!!(v.cc || v.bcc))
      setSecilenEkler((v.ileti_ekleri || []).map(e => e.i))
    }
    const hata = (e: unknown) => { hataBildir(e); git(-1) }
    if (onayId) {
      api.get<YazForm>(`/api/onaylar/${onayId}/yaz`).then(al).catch(hata)
    } else if (taslakUid && hid) {
      api.get<YazForm>(`/api/hesaplar/${hid}/mesajlar/${taslakUid}/taslak${q({ k })}`).then(al).catch(hata)
    } else if (mod && uid && hid) {
      api.get<YazForm>(`/api/hesaplar/${hid}/mesajlar/${uid}/yanit${q({ mod, k })}`).then(al).catch(hata)
    } else {
      const imza = kullanici?.imza || ''
      al({ hesap_id: hid, kime: ara.get('kime') || '', cc: '', bcc: '', konu: ara.get('konu') || '',
        govde: imza ? `\n\n-- \n${imza}` : '', html: imzaHtml(imza), in_reply_to: '', references: '',
        kaynak_k: k, kaynak_uid: null, mod: '', ileti_ekleri: [] })
    }
  }, [mod, uid, hid, k, taslakUid, onayId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!f) return <div className="sayfa"><div className="kart">{cev('Hazırlanıyor…')}</div></div>
  const deg = (p: Partial<YazForm>) => setF({ ...f, ...p })

  const duzGecis = (d: boolean) => {
    if (d && f.html && !confirm(cev('Düz metne geçince biçimler (renk, tablo, resim) kaybolur. Devam edilsin mi?'))) return
    deg(d ? { govde: htmlMetin(f.html) } : { html: metinHtml(f.govde) })
    setDuz(d)
    localStorage.setItem('lp_duz_metin', d ? '1' : '0')
  }

  const formVerisi = () => {
    const fd = new FormData()
    for (const a of ['hesap_id', 'kime', 'cc', 'bcc', 'konu', 'in_reply_to', 'references', 'kaynak_k', 'mod'] as const) fd.append(a, String(f[a] ?? ''))
    if (duz) fd.append('govde', f.govde)
    else { fd.append('html', f.html); fd.append('govde', '') }
    if (f.kaynak_uid) fd.append('kaynak_uid', String(f.kaynak_uid))
    if (f.mod === 'ilet') secilenEkler.forEach(i => fd.append('ileti_ek', String(i)))
    if (f.taslak_uid && f.taslak_k) {
      fd.append('taslak_uid', String(f.taslak_uid)); fd.append('taslak_k', f.taslak_k)
      secilenEkler.forEach(i => fd.append('taslak_ek', String(i)))
    }
    if (f.onay_id) fd.append('onay_id', String(f.onay_id))
    ekler.forEach(d => fd.append('ekler', d))
    return fd
  }
  const geriDon = () => git(f.onay_id ? '/ajanlar/onaylar' : f.kaynak_uid ? `/posta${q({ k: f.kaynak_k, uid: f.kaynak_uid })}` : '/posta')

  const gonder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!f.kime.trim()) { hataBildir(cev('Alıcı girin.')); return }
    if (!f.konu.trim() && !confirm(cev('Konu boş. Yine de gönderilsin mi?'))) return
    setBekle('gonder')
    try {
      const r = await api.post<{ gonderilenlere_kopya: boolean }>('/api/gonder', formVerisi())
      bildir(cev('Gönderildi.') + (r.gonderilenlere_kopya ? '' : (' ' + cev('(Gönderilenler klasörüne kopyalanamadı.)'))))
      geriDon()
    } catch (x) { hataBildir(x) } finally { setBekle('') }
  }
  const taslak = async () => {
    setBekle('taslak')
    try { await api.post('/api/taslak', formVerisi()); bildir(cev('Taslaklar klasörüne kaydedildi.')); geriDon() }
    catch (x) { hataBildir(x) } finally { setBekle('') }
  }

  const baslik = f.onay_id ? cev('Ajanın taslağını düzenle') : f.taslak_uid ? cev('Taslak')
    : ({ yanitla: cev('Yanıtla'), tumu: cev('Tümünü yanıtla'), ilet: cev('İlet') } as Record<string, string>)[f.mod] || cev('Yeni ileti')
  const ekBaslik = f.mod === 'ilet' ? cev('İletilen mesajın ekleri') : cev('Ekler')
  return (
    <div className="sayfa yaz">
      <form className="kart" onSubmit={gonder}>
        <h3>{baslik}</h3>
        <div className="izgara">
          <div className="alan tam"><label>{cev('Kimden')}</label>
            <select value={f.hesap_id} onChange={e => deg({ hesap_id: Number(e.target.value) })} disabled={!!(f.kaynak_uid || f.taslak_uid)}>
              {hesaplar.filter(h => h.sifre_var).map(h => <option key={h.id} value={h.id}>{h.ad} {`<${h.email}>`}</option>)}
            </select></div>
          <div className="alan tam"><label style={{ display: 'flex' }}>{cev('Kime *')}
            {!ccAcik && <a style={{ marginLeft: 'auto', cursor: 'pointer' }} onClick={() => setCcAcik(true)}>{cev('Bilgi / Gizli')}</a>}</label>
            <AliciAlani deger={f.kime} degis={v => deg({ kime: v })} otomatikOdak={!f.kime} /></div>
          {ccAcik && <>
            <div className="alan"><label>{cev('Bilgi (Cc)')}</label><AliciAlani deger={f.cc} degis={v => deg({ cc: v })} /></div>
            <div className="alan"><label>{cev('Gizli (Bcc)')}</label><AliciAlani deger={f.bcc} degis={v => deg({ bcc: v })} /></div>
          </>}
          <div className="alan tam"><label>{cev('Konu')}</label><input value={f.konu} onChange={e => deg({ konu: e.target.value })} /></div>
          <div className="alan tam">
            <label style={{ display: 'flex', alignItems: 'center' }}>{cev('İleti')}
              <span className="onay" style={{ marginLeft: 'auto', fontWeight: 400 }}>
                <input type="checkbox" checked={duz} onChange={e => duzGecis(e.target.checked)} /> {cev('Düz metin')}</span></label>
            {duz
              ? <textarea value={f.govde} onChange={e => deg({ govde: e.target.value })} autoFocus={!!f.kime} style={{ minHeight: 300 }} />
              : <ZenginEditor deger={f.html} degis={html => deg({ html })} hata={hataBildir} odak={!!f.kime} />}
          </div>
          {f.ileti_ekleri.length > 0 && (
            <div className="alan tam"><label>{ekBaslik}</label>
              {f.ileti_ekleri.map(e => (
                <label key={e.i} className="onay"><input type="checkbox" checked={secilenEkler.includes(e.i)}
                  onChange={x => setSecilenEkler(s => x.target.checked ? [...s, e.i] : s.filter(i => i !== e.i))} /> {e.ad} <span className="ipucu">{boyut(e.boyut)}</span></label>
              ))}
            </div>
          )}
          <div className="alan tam"><label>{cev('Dosya ekle')}</label>
            <input type="file" multiple onChange={e => { setEkler([...ekler, ...Array.from(e.target.files || [])]); e.target.value = '' }} />
            {ekler.map((d, i) => (
              <span key={i} className="cip" style={{ alignSelf: 'flex-start' }}>📎 {d.name} <span className="ipucu">{boyut(d.size)}</span>
                <button type="button" onClick={() => setEkler(ekler.filter((_, j) => j !== i))}>✕</button></span>
            ))}
          </div>
        </div>
        <div className="butonlar">
          <button type="button" className="btn" style={{ marginRight: 'auto' }} onClick={taslak} disabled={!!bekle}>
            {bekle === 'taslak' ? cev('Kaydediliyor…') : cev('Taslak kaydet')}</button>
          <button type="button" className="btn" onClick={() => git(-1)}>{cev('Vazgeç')}</button>
          <button className="btn ana" disabled={!!bekle}>{bekle === 'gonder' ? cev('Gönderiliyor…') : cev('Gönder ➤')}</button>
        </div>
      </form>
    </div>
  )
}
