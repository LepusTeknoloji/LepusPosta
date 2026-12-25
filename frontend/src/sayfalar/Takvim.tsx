import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import timeGridPlugin from '@fullcalendar/timegrid'
import listPlugin from '@fullcalendar/list'
import interactionPlugin from '@fullcalendar/interaction'
import trLocale from '@fullcalendar/core/locales/tr'
import enLocale from '@fullcalendar/core/locales/en-gb'
import type { EventApi, EventSourceFuncArg, EventSourceInput } from '@fullcalendar/core'
import { api, q } from '../api'
import { Modal } from '../bilesenler'
import { useDurum } from '../durum'
import { GorevModal } from '../gorevform'
import { cev, dil, YEREL } from '../dil'

interface OlayForm { kayit?: number; baslik: string; tum_gun: boolean; baslangic: string; bitis: string; yer: string; aciklama: string; hesap: string; katilimcilar: string
  toplanti: string; ozel: boolean; sahip: string }
type Yetki = 'mesgul' | 'gor' | 'duzenle'
interface Verilen { kullanici_id: number; ad: string; email: string; yetki: Yetki }
interface Acilan { sahip_id: number; ad: string; email: string; yetki: Yetki; renk: string }
interface Paylasimlar { verdiklerim: Verilen[]; bana_acilan: Acilan[] }
const YETKI_YAZI: Record<Yetki, string> = { mesgul: cev('Yalnız meşgul saatleri'), gor: cev('Ayrıntılarıyla görür'), duzenle: cev('Görür ve düzenler') }
interface OlayOzellik { kayit: number; sahip: number; yetki: string; kaynak: string; yer: string; aciklama: string; duzenleyen: string
  katilimcilar: { email: string; ad: string; durum: string }[]; tekrar: boolean; hesap: number | null; toplanti: string; ozel: boolean; duzenlenebilir: boolean }
const gizliOku = () => { try { return new Set<number>(JSON.parse(localStorage.getItem('lp_takvim_gizli') || '[]')) } catch { return new Set<number>() } }
const dar = () => window.innerWidth < 640
const p2 = (n: number) => String(n).padStart(2, '0')
const yerel = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`

export default function Takvim() {
  const { hesaplar, hesap, bildir, hataBildir } = useDurum()
  const [ara] = useSearchParams()
  const takvim = useRef<FullCalendar>(null)
  const [tarama, setTarama] = useState('')
  const [form, setForm] = useState<OlayForm | null>(null)
  const [detay, setDetay] = useState<EventApi | null>(null)
  const [bekle, setBekle] = useState(false)
  const [gorevId, setGorevId] = useState<number | null>(null)
  const [gorevGoster, setGorevGoster] = useState(() => localStorage.getItem('lp_takvim_gorev') !== '0')
  const [paylasim, setPaylasim] = useState<Paylasimlar>({ verdiklerim: [], bana_acilan: [] })
  const [paylasimAc, setPaylasimAc] = useState(false)
  const [gizli, setGizli] = useState<Set<number>>(gizliOku)
  const [jitsi, setJitsi] = useState(false)
  const yenile = () => takvim.current?.getApi().refetchEvents()
  const paylasimYukle = useCallback(() => api.get<Paylasimlar>('/api/takvim/paylasimlar').then(setPaylasim).catch(hataBildir), [hataBildir])
  const goster = (sahip: number, acik: boolean) => {
    const g = new Set(gizli)
    if (acik) g.delete(sahip); else g.add(sahip)
    localStorage.setItem('lp_takvim_gizli', JSON.stringify([...g]))
    setGizli(g)
  }
  const duzenlenebilenler = paylasim.bana_acilan.filter(a => a.yetki === 'duzenle')

  const tara = () => {
    setTarama(cev('Postalar taranıyor…'))
    api.post<{ yeni: number; hatalar: string[] }>('/api/takvim/tara').then(r => {
      setTarama((r.yeni ? cev('{0} davet işlendi.', r.yeni) : cev('Yeni davet yok.')) + (r.hatalar.length ? ' ' + r.hatalar.join(' · ') : ''))
      yenile()
    }).catch(e => setTarama(e.message))
  }
  useEffect(() => {
    tara()
    paylasimYukle()
    api.get<{ jitsi: boolean }>('/api/takvim/ayar').then(r => setJitsi(r.jitsi)).catch(() => setJitsi(false))
    const davet = ara.get('davet')
    if (davet) yeniOlay(undefined, undefined, false, davet)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const yeniOlay = (bas?: string, son?: string, tum = false, katilimci = '') => {
    if (!bas) { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); bas = yerel(d); d.setHours(d.getHours() + 1); son = yerel(d) }
    let bitis = son || ''
    if (tum && son) { const s = new Date(son); s.setDate(s.getDate() - 1); bitis = yerel(s).slice(0, 10) }
    setForm({ baslik: '', tum_gun: tum, baslangic: tum ? bas.slice(0, 10) : bas.slice(0, 16), bitis: tum ? bitis : bitis.slice(0, 16),
      yer: '', aciklama: '', hesap: katilimci && hesap ? String(hesap.id) : '', katilimcilar: katilimci, toplanti: '', ozel: false, sahip: '' })
  }

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    const baskasi = !!form.sahip
    const v: Record<string, unknown> = { ...form, hesap: form.hesap && !baskasi ? Number(form.hesap) : null,
      katilimcilar: baskasi ? '' : form.katilimcilar, sahip: baskasi ? Number(form.sahip) : null }
    if (form.tum_gun && form.bitis) { const d = new Date(form.bitis); d.setDate(d.getDate() + 1); v.bitis = yerel(d).slice(0, 10) }
    setBekle(true)
    try {
      const r = await api.post<{ davet_gonderildi: boolean }>('/api/takvim/olaylar', v)
      setForm(null)
      bildir(r.davet_gonderildi ? cev('Kaydedildi, davetler gönderildi.') : cev('Kaydedildi.'))
    } catch (x) { hataBildir(x) } finally { setBekle(false); yenile() }
  }

  const sil = async (kayit: number, sahip?: string) => {
    if (!confirm(sahip ? cev('Bu etkinlik paylaşılan takvimden silinsin mi?') : cev('Bu etkinlik takviminizden kaldırılsın mı?'))) return
    try { await api.del(`/api/takvim/olaylar/${kayit}${q({ sahip })}`); setForm(null); setDetay(null); yenile() } catch (x) { hataBildir(x) }
  }

  const jitsiOdasi = async () => {
    if (!form) return
    try { const r = await api.post<{ adres: string }>('/api/takvim/jitsi'); setForm({ ...form, toplanti: r.adres }) } catch (x) { hataBildir(x) }
  }

  const tumGun = (t: boolean) => form && setForm({
    ...form, tum_gun: t,
    baslangic: t ? form.baslangic.slice(0, 10) : (form.baslangic.length === 10 ? form.baslangic + 'T09:00' : form.baslangic),
    bitis: form.bitis ? (t ? form.bitis.slice(0, 10) : (form.bitis.length === 10 ? form.bitis + 'T10:00' : form.bitis)) : '',
  })

  // Kendi takvimim + açık tuttuğum paylaşılan takvimler; her biri ayrı kaynak (gizleyince yalnız o yenilenir)
  const kaynaklar = useMemo<EventSourceInput[]>(() => {
    const kaynak = (sahip?: number) => ({
      id: sahip ? `t${sahip}` : 'ben',
      events: (bilgi: EventSourceFuncArg, ok: (e: never[]) => void, hata: (e: Error) => void) => {
        api.get<never[]>(`/api/takvim/olaylar${q({ start: bilgi.startStr, end: bilgi.endStr, sahip,
          gorevler: sahip || gorevGoster ? undefined : 'false' })}`).then(ok).catch(hata)
      },
    })
    return [kaynak(), ...paylasim.bana_acilan.filter(a => !gizli.has(a.sahip_id)).map(a => kaynak(a.sahip_id))]
  }, [gorevGoster, paylasim.bana_acilan, gizli])

  const p = detay?.extendedProps as undefined | OlayOzellik
  const sahipBilgi = p && paylasim.bana_acilan.find(a => a.sahip_id === p.sahip)
  const durumYazi: Record<string, string> = { ACCEPTED: '✓', DECLINED: '✕', TENTATIVE: '?', 'NEEDS-ACTION': '…' }

  return (
    <div className="takvim-sayfa">
      <div className="takvim-ust">
        <div className="lejant">
          {hesaplar.filter(h => h.sifre_var).map(h => <span key={h.id} style={{ ['--r' as string]: h.renk }}>{h.email}</span>)}
          <span style={{ ['--r' as string]: '#64748b' }}>{cev('Kişisel')}</span>
          {paylasim.bana_acilan.map(a => (
            <label key={a.sahip_id} className="paylasilan" style={{ ['--r' as string]: a.renk }} title={`${a.email} · ${YETKI_YAZI[a.yetki]}`}>
              <input type="checkbox" checked={!gizli.has(a.sahip_id)} onChange={e => goster(a.sahip_id, e.target.checked)} /> {a.ad || a.email}
            </label>
          ))}
          <span className="ipucu" style={{ ['--r' as string]: 'transparent' }}>{tarama}</span>
        </div>
        <label className="onay" title={cev('“Takvimde göster” işaretli görevler')}><input type="checkbox" checked={gorevGoster} onChange={e => {
          localStorage.setItem('lp_takvim_gorev', e.target.checked ? '1' : '0'); setGorevGoster(e.target.checked)
        }} /> {cev('Görevler')}</label>
        <button className="btn" onClick={tara}>{cev('↻ Postadan davetleri al')}</button>
        <button className="btn" onClick={() => setPaylasimAc(true)} title={cev('Takviminizi ekip arkadaşlarınıza açın')}>{cev('👥 Paylaş')}</button>
        <button className="btn ana" onClick={() => yeniOlay()}>{cev('+ Etkinlik')}</button>
      </div>
      <div className="takvim-kap">
        <FullCalendar ref={takvim} plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]} locale={dil === 'tr' ? trLocale : enLocale}
          height="100%" firstDay={1} nowIndicator navLinks selectable selectMirror longPressDelay={400}
          initialView={dar() ? 'listWeek' : 'dayGridMonth'}
          headerToolbar={dar()
            ? { left: 'prev,next today', center: 'title', right: 'listWeek,timeGridDay,dayGridMonth' }
            : { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay,listMonth' }}
          buttonText={{ listWeek: cev('Ajanda'), listMonth: cev('Ajanda') }}
          eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
          eventSources={kaynaklar}
          select={s => yeniOlay(s.startStr, s.endStr, s.allDay)}
          eventClick={i => i.event.extendedProps.kaynak === 'gorev' ? setGorevId(i.event.extendedProps.gorev) : setDetay(i.event)} />
      </div>

      {gorevId && <GorevModal gorevId={gorevId} kapat={() => setGorevId(null)} degisti={yenile} />}
      {detay && p && (
        <Modal baslik={detay.title} kapat={() => setDetay(null)}>
          <div style={{ lineHeight: 1.8 }}>
            <div>🕑 {detay.start?.toLocaleString(YEREL, { dateStyle: 'medium', timeStyle: detay.allDay ? undefined : 'short' })}
              {detay.end && ' – ' + detay.end.toLocaleString(YEREL, { dateStyle: 'medium', timeStyle: detay.allDay ? undefined : 'short' })}
              {p.tekrar && (' ' + cev('· tekrarlı'))}</div>
            {sahipBilgi && <div>🗓 {cev('{0} takvimi', sahipBilgi.ad || sahipBilgi.email)}</div>}
            {p.yer && <div>📍 {p.yer}</div>}
            {p.toplanti && <div>📹 <a href={p.toplanti} target="_blank" rel="noopener noreferrer">{cev('Görüşmeye katıl')}</a></div>}
            {p.ozel && !sahipBilgi && <div className="ipucu">{cev('🔒 Özel: paylaştığınız kişiler yalnız “meşgul” görür')}</div>}
            {p.duzenleyen && <div>{cev('👤 Düzenleyen:')} {p.duzenleyen}</div>}
            {p.katilimcilar.length > 0 && <div>👥 {p.katilimcilar.map(k => `${k.ad || k.email} ${durumYazi[k.durum] || ''}`).join(', ')}</div>}
            {p.aciklama && <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{p.aciklama}</div>}
            {p.yetki !== 'mesgul' && <div className="ipucu" style={{ marginTop: 8 }}>{p.kaynak === 'posta' ? cev('Postadaki davetten alındı') : cev('LepusPosta’da oluşturuldu')}</div>}
          </div>
          <div className="butonlar">
            {(!sahipBilgi || p.duzenlenebilir) && <button className="btn kirmizi" style={{ marginRight: 'auto' }}
              onClick={() => sil(p.kayit, sahipBilgi ? String(p.sahip) : undefined)}>{sahipBilgi ? cev('Sil') : cev('Takvimden kaldır')}</button>}
            <button className="btn" onClick={() => setDetay(null)}>{cev('Kapat')}</button>
            {p.duzenlenebilir && (
              <button className="btn ana" onClick={() => {
                const tum = detay.allDay
                const bas = detay.startStr, son = detay.endStr
                let bitis = son
                if (tum && son) { const s = new Date(son); s.setDate(s.getDate() - 1); bitis = yerel(s).slice(0, 10) }
                setForm({ kayit: p.kayit, baslik: detay.title, tum_gun: tum, baslangic: tum ? bas.slice(0, 10) : bas.slice(0, 16),
                  bitis: tum ? bitis : (son || '').slice(0, 16), yer: p.yer, aciklama: p.aciklama, hesap: p.hesap ? String(p.hesap) : '',
                  katilimcilar: p.katilimcilar.map(k => k.email).join(', '), toplanti: p.toplanti, ozel: p.ozel,
                  sahip: sahipBilgi ? String(p.sahip) : '' })
                setDetay(null)
              }}>{cev('Düzenle')}</button>
            )}
          </div>
        </Modal>
      )}

      {form && (
        <Modal baslik={form.kayit ? cev('Etkinliği düzenle') : cev('Yeni etkinlik')} kapat={() => setForm(null)}>
          <form onSubmit={kaydet}>
            <div className="izgara">
              <div className="alan tam"><label>{cev('Başlık *')}</label><input value={form.baslik} onChange={e => setForm({ ...form, baslik: e.target.value })} required autoFocus /></div>
              <div className="alan tam"><label className="onay"><input type="checkbox" checked={form.tum_gun} onChange={e => tumGun(e.target.checked)} /> {cev('Tüm gün')}</label></div>
              <div className="alan"><label>{cev('Başlangıç *')}</label><input type={form.tum_gun ? 'date' : 'datetime-local'} value={form.baslangic} onChange={e => setForm({ ...form, baslangic: e.target.value })} required /></div>
              <div className="alan"><label>{cev('Bitiş')}</label><input type={form.tum_gun ? 'date' : 'datetime-local'} value={form.bitis} onChange={e => setForm({ ...form, bitis: e.target.value })} /></div>
              <div className="alan tam"><label>{cev('Yer')}</label><input value={form.yer} onChange={e => setForm({ ...form, yer: e.target.value })} /></div>
              <div className="alan tam"><label>{cev('Görüntülü görüşme')}</label>
                <div className="satir-giris">
                  <input type="url" value={form.toplanti} onChange={e => setForm({ ...form, toplanti: e.target.value })} placeholder="https://… (Jitsi, Meet, Teams, Zoom)" pattern="https?://.+" />
                  {jitsi && <button type="button" className="btn" onClick={jitsiOdasi}>{cev('Jitsi odası')}</button>}
                </div>
                <span className="ipucu">{cev('Davette ve takvimde “Görüşmeye katıl” bağlantısı olarak görünür.')}</span></div>
              <div className="alan tam"><label>{cev('Açıklama')}</label><textarea style={{ minHeight: 80 }} value={form.aciklama} onChange={e => setForm({ ...form, aciklama: e.target.value })} /></div>
              {(duzenlenebilenler.length > 0 || form.sahip) && <div className="alan tam"><label>{cev('Takvim')}</label>
                <select value={form.sahip} disabled={!!form.kayit} onChange={e => setForm({ ...form, sahip: e.target.value })}>
                  <option value="">{cev('Benim takvimim')}</option>
                  {duzenlenebilenler.map(a => <option key={a.sahip_id} value={a.sahip_id}>{a.ad || a.email}</option>)}
                </select>
                {form.sahip && <span className="ipucu">{cev('Başkasının takvimine eklenen etkinlik için davet gönderilmez.')}</span>}</div>}
              <div className="alan tam"><label className="onay"><input type="checkbox" checked={form.ozel} onChange={e => setForm({ ...form, ozel: e.target.checked })} /> {cev('Özel (takvimi paylaştığınız kişiler yalnız “meşgul” görür)')}</label></div>
              {!form.sahip && <><div className="alan tam"><label>{cev('Hesap')}</label>
                <select value={form.hesap} onChange={e => setForm({ ...form, hesap: e.target.value })}>
                  <option value="">{cev('Kişisel (davet gönderilmez)')}</option>
                  {hesaplar.filter(h => h.sifre_var).map(h => <option key={h.id} value={h.id}>{h.email}</option>)}
                </select></div>
              <div className="alan tam"><label>{cev('Davet edilecekler')}</label>
                <input value={form.katilimcilar} onChange={e => setForm({ ...form, katilimcilar: e.target.value })} placeholder="ad@ornek.com, ikinci@ornek.com" />
                <span className="ipucu">{cev('Doluysa seçilen hesaptan e-posta daveti (.ics) gönderilir.')}</span></div></>}
            </div>
            <div className="butonlar">
              {form.kayit && <button type="button" className="btn kirmizi" style={{ marginRight: 'auto' }} onClick={() => sil(form.kayit!, form.sahip || undefined)}>{cev('Sil')}</button>}
              <button type="button" className="btn" onClick={() => setForm(null)}>{cev('Vazgeç')}</button>
              <button className="btn ana" disabled={bekle}>{bekle ? cev('Kaydediliyor…') : cev('Kaydet')}</button>
            </div>
          </form>
        </Modal>
      )}

      {paylasimAc && <PaylasimModal paylasim={paylasim} kapat={() => setPaylasimAc(false)} degisti={() => { paylasimYukle(); yenile() }} />}
    </div>
  )
}

function PaylasimModal({ paylasim, kapat, degisti }: { paylasim: Paylasimlar; kapat: () => void; degisti: () => void }) {
  const { kullanici, bildir, hataBildir } = useDurum()
  const [email, setEmail] = useState('')
  const [yetki, setYetki] = useState<Yetki>('gor')
  const [oneriler, setOneriler] = useState<{ ad: string; email: string }[]>([])
  useEffect(() => {
    const t = setTimeout(() => api.get<{ ad: string; email: string }[]>('/api/kisiler/rehber' + q({ q: email }))
      .then(r => setOneriler(r.filter(x => x.email !== kullanici?.email))).catch(() => setOneriler([])), 200)
    return () => clearTimeout(t)
  }, [email, kullanici?.email])

  const paylas = async (adres: string, y: Yetki) => {
    try { await api.put('/api/takvim/paylasimlar', { email: adres, yetki: y }); setEmail(''); degisti(); bildir(cev('Takvim paylaşıldı.')) } catch (x) { hataBildir(x) }
  }
  const kaldir = async (yol: string, soru: string) => {
    if (!confirm(soru)) return
    try { await api.del(yol); degisti() } catch (x) { hataBildir(x) }
  }

  return (
    <Modal baslik={cev('Takvim paylaşımı')} kapat={kapat}>
      <form className="paylasim-ekle" onSubmit={e => { e.preventDefault(); paylas(email, yetki) }}>
        <input type="email" list="takvim-rehber" value={email} onChange={e => setEmail(e.target.value)} placeholder={cev('ekip arkadaşının adresi')} required autoFocus />
        <datalist id="takvim-rehber">{oneriler.map(o => <option key={o.email} value={o.email}>{o.ad}</option>)}</datalist>
        <select value={yetki} onChange={e => setYetki(e.target.value as Yetki)}>
          {(Object.keys(YETKI_YAZI) as Yetki[]).map(y => <option key={y} value={y}>{YETKI_YAZI[y]}</option>)}
        </select>
        <button className="btn ana">{cev('Paylaş')}</button>
      </form>
      <p className="ipucu">{cev('Yalnız firmanızdaki LepusPosta kullanıcılarıyla paylaşılır. “Özel” işaretli etkinlikler herkese “meşgul” görünür.')}</p>

      <h4>{cev('Takvimimi görenler')}</h4>
      {paylasim.verdiklerim.length === 0 && <p className="ipucu">{cev('Takviminizi henüz kimseyle paylaşmadınız.')}</p>}
      {paylasim.verdiklerim.map(v => (
        <div key={v.kullanici_id} className="paylasim-satir">
          <span className="ad">{v.ad || v.email}<small>{v.email}</small></span>
          <select value={v.yetki} onChange={e => paylas(v.email, e.target.value as Yetki)}>
            {(Object.keys(YETKI_YAZI) as Yetki[]).map(y => <option key={y} value={y}>{YETKI_YAZI[y]}</option>)}
          </select>
          <button className="btn kucuk kirmizi" onClick={() => kaldir(`/api/takvim/paylasimlar/${v.kullanici_id}`, cev('{0} artık takviminizi görmesin mi?', v.email))}>{cev('Kaldır')}</button>
        </div>
      ))}

      <h4>{cev('Bana açılan takvimler')}</h4>
      {paylasim.bana_acilan.length === 0 && <p className="ipucu">{cev('Henüz kimse takvimini sizinle paylaşmadı.')}</p>}
      {paylasim.bana_acilan.map(a => (
        <div key={a.sahip_id} className="paylasim-satir" style={{ ['--r' as string]: a.renk }}>
          <span className="ad renkli">{a.ad || a.email}<small>{YETKI_YAZI[a.yetki]}</small></span>
          <button className="btn kucuk" onClick={() => kaldir(`/api/takvim/bana-acilan/${a.sahip_id}`, cev('{0} takvimi listenizden çıkarılsın mı? Yeniden görmek için tekrar paylaşması gerekir.', a.email))}>{cev('Listeden çıkar')}</button>
        </div>
      ))}
      <div className="butonlar"><button className="btn" onClick={kapat}>{cev('Kapat')}</button></div>
    </Modal>
  )
}
