import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import timeGridPlugin from '@fullcalendar/timegrid'
import listPlugin from '@fullcalendar/list'
import interactionPlugin from '@fullcalendar/interaction'
import trLocale from '@fullcalendar/core/locales/tr'
import type { EventApi, EventSourceFuncArg } from '@fullcalendar/core'
import { api, q } from '../api'
import { Modal } from '../bilesenler'
import { useDurum } from '../durum'
import { GorevModal } from '../gorevform'

interface OlayForm { kayit?: number; baslik: string; tum_gun: boolean; baslangic: string; bitis: string; yer: string; aciklama: string; hesap: string; katilimcilar: string }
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
  const yenile = () => takvim.current?.getApi().refetchEvents()

  const tara = () => {
    setTarama('Postalar taranıyor…')
    api.post<{ yeni: number; hatalar: string[] }>('/api/takvim/tara').then(r => {
      setTarama((r.yeni ? `${r.yeni} davet işlendi.` : 'Yeni davet yok.') + (r.hatalar.length ? ' ' + r.hatalar.join(' · ') : ''))
      yenile()
    }).catch(e => setTarama(e.message))
  }
  useEffect(() => {
    tara()
    const davet = ara.get('davet')
    if (davet) yeniOlay(undefined, undefined, false, davet)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const yeniOlay = (bas?: string, son?: string, tum = false, katilimci = '') => {
    if (!bas) { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); bas = yerel(d); d.setHours(d.getHours() + 1); son = yerel(d) }
    let bitis = son || ''
    if (tum && son) { const s = new Date(son); s.setDate(s.getDate() - 1); bitis = yerel(s).slice(0, 10) }
    setForm({ baslik: '', tum_gun: tum, baslangic: tum ? bas.slice(0, 10) : bas.slice(0, 16), bitis: tum ? bitis : bitis.slice(0, 16),
      yer: '', aciklama: '', hesap: katilimci && hesap ? String(hesap.id) : '', katilimcilar: katilimci })
  }

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    const v: Record<string, unknown> = { ...form, hesap: form.hesap ? Number(form.hesap) : null }
    if (form.tum_gun && form.bitis) { const d = new Date(form.bitis); d.setDate(d.getDate() + 1); v.bitis = yerel(d).slice(0, 10) }
    setBekle(true)
    try {
      const r = await api.post<{ davet_gonderildi: boolean }>('/api/takvim/olaylar', v)
      setForm(null)
      bildir(r.davet_gonderildi ? 'Kaydedildi, davetler gönderildi.' : 'Kaydedildi.')
    } catch (x) { hataBildir(x) } finally { setBekle(false); yenile() }
  }

  const sil = async (kayit: number) => {
    if (!confirm('Bu etkinlik takviminizden kaldırılsın mı?')) return
    try { await api.del(`/api/takvim/olaylar/${kayit}`); setForm(null); setDetay(null); yenile() } catch (x) { hataBildir(x) }
  }

  const tumGun = (t: boolean) => form && setForm({
    ...form, tum_gun: t,
    baslangic: t ? form.baslangic.slice(0, 10) : (form.baslangic.length === 10 ? form.baslangic + 'T09:00' : form.baslangic),
    bitis: form.bitis ? (t ? form.bitis.slice(0, 10) : (form.bitis.length === 10 ? form.bitis + 'T10:00' : form.bitis)) : '',
  })

  const olaylar = (bilgi: EventSourceFuncArg, ok: (e: never[]) => void, hata: (e: Error) => void) => {
    api.get<never[]>(`/api/takvim/olaylar${q({ start: bilgi.startStr, end: bilgi.endStr, gorevler: gorevGoster ? undefined : 'false' })}`).then(ok).catch(hata)
  }

  const p = detay?.extendedProps as undefined | { kayit: number; kaynak: string; yer: string; aciklama: string; duzenleyen: string; katilimcilar: { email: string; ad: string; durum: string }[]; tekrar: boolean; hesap: number | null }
  const durumYazi: Record<string, string> = { ACCEPTED: '✓', DECLINED: '✕', TENTATIVE: '?', 'NEEDS-ACTION': '…' }

  return (
    <div className="takvim-sayfa">
      <div className="takvim-ust">
        <div className="lejant">
          {hesaplar.filter(h => h.sifre_var).map(h => <span key={h.id} style={{ ['--r' as string]: h.renk }}>{h.email}</span>)}
          <span style={{ ['--r' as string]: '#64748b' }}>Kişisel</span>
          <span className="ipucu" style={{ ['--r' as string]: 'transparent' }}>{tarama}</span>
        </div>
        <label className="onay" title="“Takvimde göster” işaretli görevler"><input type="checkbox" checked={gorevGoster} onChange={e => {
          localStorage.setItem('lp_takvim_gorev', e.target.checked ? '1' : '0'); setGorevGoster(e.target.checked)
        }} /> Görevler</label>
        <button className="btn" onClick={tara}>↻ Postadan davetleri al</button>
        <button className="btn ana" onClick={() => yeniOlay()}>+ Etkinlik</button>
      </div>
      <div className="takvim-kap">
        <FullCalendar ref={takvim} plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]} locale={trLocale}
          height="100%" firstDay={1} nowIndicator navLinks selectable selectMirror longPressDelay={400}
          initialView={dar() ? 'listWeek' : 'dayGridMonth'}
          headerToolbar={dar()
            ? { left: 'prev,next today', center: 'title', right: 'listWeek,timeGridDay,dayGridMonth' }
            : { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay,listMonth' }}
          buttonText={{ listWeek: 'Ajanda', listMonth: 'Ajanda' }}
          eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
          events={olaylar}
          select={s => yeniOlay(s.startStr, s.endStr, s.allDay)}
          eventClick={i => i.event.extendedProps.kaynak === 'gorev' ? setGorevId(i.event.extendedProps.gorev) : setDetay(i.event)} />
      </div>

      {gorevId && <GorevModal gorevId={gorevId} kapat={() => setGorevId(null)} degisti={yenile} />}
      {detay && p && (
        <Modal baslik={detay.title} kapat={() => setDetay(null)}>
          <div style={{ lineHeight: 1.8 }}>
            <div>🕑 {detay.start?.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: detay.allDay ? undefined : 'short' })}
              {detay.end && ' – ' + detay.end.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: detay.allDay ? undefined : 'short' })}
              {p.tekrar && ' · tekrarlı'}</div>
            {p.yer && <div>📍 {p.yer}</div>}
            {p.duzenleyen && <div>👤 Düzenleyen: {p.duzenleyen}</div>}
            {p.katilimcilar.length > 0 && <div>👥 {p.katilimcilar.map(k => `${k.ad || k.email} ${durumYazi[k.durum] || ''}`).join(', ')}</div>}
            {p.aciklama && <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{p.aciklama}</div>}
            <div className="ipucu" style={{ marginTop: 8 }}>{p.kaynak === 'posta' ? 'Postadaki davetten alındı' : 'LepusPosta’da oluşturuldu'}</div>
          </div>
          <div className="butonlar">
            <button className="btn kirmizi" style={{ marginRight: 'auto' }} onClick={() => sil(p.kayit)}>Takvimden kaldır</button>
            <button className="btn" onClick={() => setDetay(null)}>Kapat</button>
            {p.kaynak === 'yerel' && !p.tekrar && (
              <button className="btn ana" onClick={() => {
                const tum = detay.allDay
                const bas = detay.startStr, son = detay.endStr
                let bitis = son
                if (tum && son) { const s = new Date(son); s.setDate(s.getDate() - 1); bitis = yerel(s).slice(0, 10) }
                setForm({ kayit: p.kayit, baslik: detay.title, tum_gun: tum, baslangic: tum ? bas.slice(0, 10) : bas.slice(0, 16),
                  bitis: tum ? bitis : (son || '').slice(0, 16), yer: p.yer, aciklama: p.aciklama, hesap: p.hesap ? String(p.hesap) : '',
                  katilimcilar: p.katilimcilar.map(k => k.email).join(', ') })
                setDetay(null)
              }}>Düzenle</button>
            )}
          </div>
        </Modal>
      )}

      {form && (
        <Modal baslik={form.kayit ? 'Etkinliği düzenle' : 'Yeni etkinlik'} kapat={() => setForm(null)}>
          <form onSubmit={kaydet}>
            <div className="izgara">
              <div className="alan tam"><label>Başlık *</label><input value={form.baslik} onChange={e => setForm({ ...form, baslik: e.target.value })} required autoFocus /></div>
              <div className="alan tam"><label className="onay"><input type="checkbox" checked={form.tum_gun} onChange={e => tumGun(e.target.checked)} /> Tüm gün</label></div>
              <div className="alan"><label>Başlangıç *</label><input type={form.tum_gun ? 'date' : 'datetime-local'} value={form.baslangic} onChange={e => setForm({ ...form, baslangic: e.target.value })} required /></div>
              <div className="alan"><label>Bitiş</label><input type={form.tum_gun ? 'date' : 'datetime-local'} value={form.bitis} onChange={e => setForm({ ...form, bitis: e.target.value })} /></div>
              <div className="alan tam"><label>Yer</label><input value={form.yer} onChange={e => setForm({ ...form, yer: e.target.value })} /></div>
              <div className="alan tam"><label>Açıklama</label><textarea style={{ minHeight: 80 }} value={form.aciklama} onChange={e => setForm({ ...form, aciklama: e.target.value })} /></div>
              <div className="alan tam"><label>Hesap</label>
                <select value={form.hesap} onChange={e => setForm({ ...form, hesap: e.target.value })}>
                  <option value="">Kişisel (davet gönderilmez)</option>
                  {hesaplar.filter(h => h.sifre_var).map(h => <option key={h.id} value={h.id}>{h.email}</option>)}
                </select></div>
              <div className="alan tam"><label>Davet edilecekler</label>
                <input value={form.katilimcilar} onChange={e => setForm({ ...form, katilimcilar: e.target.value })} placeholder="ad@ornek.com, ikinci@ornek.com" />
                <span className="ipucu">Doluysa seçilen hesaptan e-posta daveti (.ics) gönderilir.</span></div>
            </div>
            <div className="butonlar">
              {form.kayit && <button type="button" className="btn kirmizi" style={{ marginRight: 'auto' }} onClick={() => sil(form.kayit!)}>Sil</button>}
              <button type="button" className="btn" onClick={() => setForm(null)}>Vazgeç</button>
              <button className="btn ana" disabled={bekle}>{bekle ? 'Kaydediliyor…' : 'Kaydet'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
