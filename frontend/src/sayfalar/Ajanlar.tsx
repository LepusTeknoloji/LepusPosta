// Ajanlar: liste, oluştur/düzenle (4 sekme + öneri + deneme), geçmiş ve onaylar.
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, klasorleriAl, kisaTarih, usd, type Adim, type Ajan, type AjanForm, type AjanlarYanit, type Calisma, type CalismaSonucu, type Klasor, type Onay } from '../api'
import { useDurum } from '../durum'
import { cev, sunucu, YEREL } from '../dil'

const GUNLER = [cev('Pazartesi'), cev('Salı'), cev('Çarşamba'), cev('Perşembe'), cev('Cuma'), cev('Cumartesi'), cev('Pazar')]
const TETIK_YAZI: Record<string, string> = { yeni_posta: cev('Yeni posta geldiğinde'), zamanli: cev('Zamanlı'), elle: cev('Yalnız elle'), kural: cev('Bir kural gönderdiğinde') }
const DURUM_YAZI: Record<string, string> = { tamam: cev('tamam'), hata: cev('hata'), atlandi: cev('atlandı'), calisiyor: cev('çalışıyor') }

const BOS: AjanForm = {
  ad: '', simge: '✨', talimat: '', ek_bilgi: '', hesap_id: null, klasor: 'INBOX', tetik: 'yeni_posta',
  suzgec_alan: '', suzgec_deger: '', zaman_tur: 'hafta_ici', zaman_saat: '08:30', zaman_gun: 1, zaman_dakika: 60,
  tatil_atla: true, araclar: ['oku'], aktif: true,
}

export const SABLONLAR: { kod: string; ad: string; simge: string; aciklama: string; form: Partial<AjanForm> }[] = [
  { kod: 'ozet', ad: cev('Günlük özet'), simge: '☀', aciklama: cev('Her sabah okunmamışları önem sırasıyla özetleyip size gönderir.'),
    form: { tetik: 'zamanli', zaman_tur: 'hafta_ici', zaman_saat: '08:30', araclar: ['oku', 'bildir'],
      talimat: cev('Gelen Kutusundaki okunmamış postaları oku. Önemli olanları (müşteri, ödeme, toplantı, acil) başa al, her birini tek cümleyle özetle. Bülten ve reklamları yalnızca say. Özeti bana posta olarak gönder.') } },
  { kod: 'fatura', ad: cev('Fatura / makbuz'), simge: '🧾', aciklama: cev('Faturaları tanır, etiketler, tutarı ve son ödeme tarihini not eder.'),
    form: { tetik: 'yeni_posta', suzgec_alan: 'konu', suzgec_deger: cev('fatura, makbuz, ekstre, ödeme'), araclar: ['oku', 'etiket', 'bildir'],
      talimat: cev('Gelen postanın bir fatura ya da makbuz olup olmadığına bak. Öyleyse "Fatura" etiketi ekle ve bana tutarı, firmayı ve son ödeme tarihini tek satırla bildir. Değilse hiçbir şey yapma.') } },
  { kod: 'toplanti', ad: cev('Toplantı yakalayıcı'), simge: '📅', aciklama: cev('"Salı 14:00\'te görüşelim" gibi postalardan etkinlik önerir.'),
    form: { tetik: 'yeni_posta', araclar: ['oku', 'takvim'],
      talimat: cev('Postada belirli bir gün ve saatte toplantı, görüşme ya da randevu öneriliyor veya kesinleşiyorsa takvime etkinlik öner (onayıma sunulur). Tarih belirsizse bir şey yapma.') } },
  { kod: 'yanit', ad: cev('Yanıt taslağı'), simge: '✍', aciklama: cev('Belirli kişilere/klasöre gelenlere taslak hazırlar; siz onaylayınca gider.'),
    form: { tetik: 'yeni_posta', araclar: ['oku', 'taslak', 'gonder', 'bildir'],
      talimat: cev('Müşterilerden gelen her yeni postayı oku. Soru soruluyorsa kibar, kısa bir yanıt hazırla ve onayıma sun. Fiyat ya da tarih uydurma; bilmediğin konuda "en kısa sürede dönüş yapacağız" de. Şikâyet varsa ayrıca bana bildir. Reklam ve bültenleri atla.') } },
  { kod: 'acil', ad: cev('Acil uyarı'), simge: '⚠', aciklama: cev('Önemli/acil postayı fark edip sizi bildirimle uyarır.'),
    form: { tetik: 'yeni_posta', araclar: ['oku', 'bildir', 'etiket'],
      talimat: cev('Gelen posta acil bir durum, kesinti, hukuki bildirim, ödeme gecikmesi ya da üst yönetimden bir istek içeriyorsa "Acil" etiketi ekle ve bana e-postayla bildir. Diğer postalarda hiçbir şey yapma.') } },
  { kod: 'bos', ad: cev('Boş ajan'), simge: '✨', aciklama: cev('Ne yapacağını kendi cümlelerinizle yazın.'), form: {} },
]

function zamanYazi(s: string | null) {
  if (!s) return '—'
  const d = new Date(s), bugun = new Date(), dun = new Date(Date.now() - 864e5)
  const saat = d.toLocaleTimeString(YEREL, { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === bugun.toDateString()) return cev('bugün {0}', saat)
  if (d.toDateString() === dun.toDateString()) return cev('dün {0}', saat)
  return `${kisaTarih(s)} ${saat}`
}

function Anahtar({ acik, degis, baslik }: { acik: boolean; degis: (v: boolean) => void; baslik?: string }) {
  return <button type="button" className={'anahtar' + (acik ? ' acik' : '')} title={baslik ?? (acik ? cev('Durdur') : cev('Başlat'))}
    onClick={e => { e.stopPropagation(); degis(!acik) }}><span /></button>
}

// ===================================================================== liste
export default function Ajanlar() {
  const { hataBildir, bildir } = useDurum()
  const git = useNavigate()
  const [v, setV] = useState<AjanlarYanit | null>(null)
  const yukle = useCallback(() => { api.get<AjanlarYanit>('/api/ajanlar').then(setV).catch(hataBildir) }, [hataBildir])
  useEffect(() => { yukle() }, [yukle])
  if (!v) return <div className="sayfa genis"><p className="ipucu">{cev('Yükleniyor…')}</p></div>
  const o = v.ozet

  const acKapat = async (a: Ajan, aktif: boolean) => {
    try { await api.patch(`/api/ajanlar/${a.id}/aktif`, { aktif }); bildir(aktif ? cev('{0} başlatıldı.', a.ad) : cev('{0} durduruldu.', a.ad)); yukle() } catch (x) { hataBildir(x) }
  }

  return (
    <div className="sayfa genis">
      <div className="sayfa-ust">
        <h2>{cev('Ajanlarım')}</h2>
        <div className="butonlar">
          <Link className="btn" to="/ajanlar/onaylar">{cev('⏳ Onay bekleyen')} {o.bekleyen}</Link>
          <Link className="btn ana" to="/ajanlar/yeni">{cev('+ Ajan oluştur')}</Link>
        </div>
      </div>
      {!o.bagli && <div className="uyari-kutu">{cev('Ajanların çalışması için yapay zekâ anahtarınızı bağlayın:')} <Link to="/profil/yapay-zeka">{cev('Profil › Yapay zekâ')}</Link></div>}
      <div className="istatistik">
        <div><b>{o.etkin}</b><span>{cev('etkin ajan')}</span></div>
        <div><b>{o.bu_ay_calisma}</b><span>{cev('bu ay çalışma')}</span></div>
        <div><b>{usd(o.bu_ay_usd)}</b><span>{cev('bu ay harcama · sınır $')}{o.sinir}{o.model && ` · ${o.model}`}</span></div>
        <div><b>{o.bekleyen}</b><span>{cev('onayınızı bekleyen iş')}</span></div>
      </div>
      <div className="ajan-izgara">
        {v.ajanlar.map(a => (
          <div key={a.id} className={'ajan-kart' + (a.aktif ? '' : ' kapali')} onClick={() => git(`/ajanlar/${a.id}`)}>
            <div className="ajan-ust">
              <span className="ajan-simge">{a.simge}</span>
              <div className="ajan-ad"><b>{a.ad}</b><small>{sunucu(a.hesap ?? '')} · {a.klasor === 'INBOX' ? cev('Gelen Kutusu') : a.klasor}</small></div>
              <Anahtar acik={a.aktif} degis={x => acKapat(a, x)} />
            </div>
            <div className="ciplar">
              <span className="cip2 yesil">⏱ {a.tetik === 'zamanli' ? sunucu(a.zaman_metni) : TETIK_YAZI[a.tetik]}</span>
              {a.araclar.filter(x => x !== 'oku').map(x => (
                <span key={x} className={'cip2' + (v.izinler[x]?.risk === 'yuksek' || x === 'takvim' ? ' turuncu' : '')}>{sunucu(v.izinler[x]?.ad ?? x)}</span>
              ))}
              {!!a.bekleyen && <span className="cip2 turuncu">⏳ {a.bekleyen} {cev('onay bekliyor')}</span>}
            </div>
            <div className="ajan-alt">
              <span>{cev('Son çalışma:')} {zamanYazi(a.son_calisma)}{a.son && a.son.durum === 'hata' && <b className="kirmizi-yazi"> {cev('· hata')}</b>}
                {a.son && a.son.posta_sayisi > 0 && ' · ' + cev('{0} posta', a.son.posta_sayisi)}</span>
              <span>{cev('Bu ay')} {usd(a.bu_ay_usd)}</span>
            </div>
          </div>
        ))}
      </div>
      {v.ajanlar.length === 0 && <p className="ipucu">{cev('Henüz ajanınız yok. Aşağıdaki şablonlardan biriyle başlayın; ajan siz onaylamadan hiçbir yanıt göndermez.')}</p>}
      <h3 className="bolum-baslik">{cev('Hazır şablondan başla')}</h3>
      <div className="sablonlar">
        {SABLONLAR.map(s => (
          <Link key={s.kod} to={`/ajanlar/yeni?sablon=${s.kod}`} className="sablon"><b>{s.simge} {s.ad}</b><span>{s.aciklama}</span></Link>
        ))}
      </div>
    </div>
  )
}

// ===================================================================== oluştur / düzenle
interface Oneri { tetik?: string; suzgec_alan?: string; suzgec_deger?: string; zaman_tur?: string; zaman_saat?: string; zaman_gun?: number; zaman_dakika?: number; araclar?: string[]; gonderme?: string; ad?: string; simge?: string; aciklama?: string }

export function AjanDuzenle() {
  const { id } = useParams()
  const [ara] = useSearchParams()
  const { hesaplar, hesap, hataBildir, bildir } = useDurum()
  const git = useNavigate()
  const [f, setF] = useState<AjanForm | null>(null)
  const [sekme, setSekme] = useState(0)
  const [izinler, setIzinler] = useState<AjanlarYanit['izinler']>({})
  const [ozet, setOzet] = useState<AjanlarYanit['ozet'] | null>(null)
  const [klasorler, setKlasorler] = useState<Klasor[]>([])
  const [oneri, setOneri] = useState<Oneri | null>(null)
  const [deneme, setDeneme] = useState<CalismaSonucu | null>(null)
  const [bekle, setBekle] = useState('')

  useEffect(() => {
    api.get<AjanlarYanit>('/api/ajanlar').then(r => { setIzinler(r.izinler); setOzet(r.ozet) }).catch(hataBildir)
    if (id) { api.get<Ajan>(`/api/ajanlar/${id}`).then(a => setF(a)).catch(hataBildir); return }
    const s = SABLONLAR.find(x => x.kod === ara.get('sablon'))
    const hid = Number(ara.get('h')) || null
    const kimden = ara.get('kimden')
    setF({
      ...BOS, hesap_id: hid ?? (s && s.kod !== 'ozet' ? null : hesap?.id ?? null),
      ...(s ? { ...s.form, ad: s.kod === 'bos' ? '' : s.ad, simge: s.simge } : {}),
      ...(kimden ? { suzgec_alan: 'kimden' as const, suzgec_deger: kimden, ad: '', talimat: '' } : {}),
    })
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const hid = f?.hesap_id
  useEffect(() => {
    if (!hid) { setKlasorler([]); return }
    klasorleriAl(hid).then(setKlasorler).catch(() => setKlasorler([]))
  }, [hid])

  if (!f) return <div className="sayfa genis"><p className="ipucu">{cev('Yükleniyor…')}</p></div>
  const d = (x: Partial<AjanForm>) => setF({ ...f, ...x })
  const izinDegis = (k: string, acik: boolean) => d({ araclar: acik ? [...new Set([...f.araclar, k])] : f.araclar.filter(x => x !== k) })

  const kaydet = async () => {
    if (!f.ad.trim() || f.talimat.trim().length < 5) { setSekme(0); hataBildir(cev('Ajan adı ve talimat gerekli.')); return }
    setBekle('kaydet')
    try {
      const a = await api[id ? 'put' : 'post']<Ajan>(id ? `/api/ajanlar/${id}` : '/api/ajanlar', { ...f })
      bildir(id ? cev('Ajan kaydedildi.') : cev('{0} oluşturuldu{1}.', a.ad, a.aktif ? (' ' + cev('ve başlatıldı')) : ''))
      git(`/ajanlar/${a.id}`)
    } catch (x) { hataBildir(x) } finally { setBekle('') }
  }
  const oner = async () => {
    if (f.talimat.trim().length < 5) { hataBildir(cev('Önce talimatı yazın.')); return }
    setBekle('oner')
    try { setOneri(await api.post<Oneri>('/api/ajanlar/oner', { talimat: f.talimat })) } catch (x) { hataBildir(x) } finally { setBekle('') }
  }
  const uygula = () => {
    if (!oneri) return
    const o = oneri
    d({
      ...(o.tetik && ['yeni_posta', 'zamanli', 'elle'].includes(o.tetik) ? { tetik: o.tetik as AjanForm['tetik'] } : {}),
      ...(o.suzgec_alan !== undefined && ['', 'kimden', 'konu'].includes(o.suzgec_alan) ? { suzgec_alan: o.suzgec_alan as AjanForm['suzgec_alan'], suzgec_deger: o.suzgec_deger ?? '' } : {}),
      ...(o.zaman_tur && ['her_gun', 'hafta_ici', 'haftalik', 'dakika'].includes(o.zaman_tur) ? { zaman_tur: o.zaman_tur as AjanForm['zaman_tur'] } : {}),
      ...(o.zaman_saat ? { zaman_saat: o.zaman_saat } : {}),
      ...(o.zaman_gun ? { zaman_gun: Math.min(7, Math.max(1, o.zaman_gun)) } : {}),
      ...(o.zaman_dakika ? { zaman_dakika: Math.min(1440, Math.max(15, o.zaman_dakika)) } : {}),
      ...(o.araclar ? { araclar: [...new Set(['oku', ...o.araclar])] } : {}),
      ...(!f.ad && o.ad ? { ad: o.ad } : {}),
      ...((f.simge === '✨' || !f.simge) && o.simge ? { simge: o.simge } : {}),
    })
    bildir(cev('Öneriler uygulandı; sekmelerden kontrol edin.'))
  }
  const dene = async () => {
    if (f.talimat.trim().length < 5) { hataBildir(cev('Önce talimatı yazın.')); return }
    setBekle('dene')
    setDeneme(null)
    try { setDeneme(await api.post<CalismaSonucu>('/api/ajanlar/deneme', { ...f, ad: f.ad || cev('Deneme'), adet: 3 })) } catch (x) { hataBildir(x) } finally { setBekle('') }
  }

  const SEKMELER = [cev('1 · Ne yapsın?'), cev('2 · Ne zaman?'), cev('3 · İzinler'), cev('4 · Model ve sınır')]
  return (
    <div className="sayfa genis">
      <div className="sayfa-ust">
        <h2><button className="geri-ok" onClick={() => git(id ? `/ajanlar/${id}` : '/ajanlar')}>←</button> {id ? f.ad : cev('Yeni ajan')}</h2>
        <div className="butonlar">
          <button className="btn" onClick={dene} disabled={!!bekle}>{bekle === 'dene' ? cev('Deneniyor…') : cev('▶ Deneme çalıştır')}</button>
          <button className="btn ana" onClick={kaydet} disabled={!!bekle}>{id ? cev('Kaydet') : f.aktif ? cev('Kaydet ve aç') : cev('Kaydet')}</button>
        </div>
      </div>
      <div className="ajan-duzen">
        <div className="kart">
          <div className="sekme-cubuk">
            {SEKMELER.map((s, i) => <button key={s} className={sekme === i ? 'secili' : ''} onClick={() => setSekme(i)}>{s}</button>)}
          </div>
          {sekme === 0 && <div className="izgara">
            <div className="alan"><label>{cev('Ajan adı *')}</label><input value={f.ad} onChange={e => d({ ad: e.target.value })} maxLength={80} placeholder={cev('ör. Müşteri yanıt taslağı')} /></div>
            <div className="alan"><label>{cev('Simge')}</label><input value={f.simge} onChange={e => d({ simge: e.target.value })} maxLength={8} /></div>
            <div className="alan tam"><label>{cev('Talimat (kendi cümlelerinizle) *')}</label>
              <textarea value={f.talimat} onChange={e => d({ talimat: e.target.value })} maxLength={6000} style={{ minHeight: 200 }}
                placeholder={cev('Ne yapmasını, neyi yapmamasını, hangi postaları atlamasını yazın. ör. Müşteriler klasörüne gelen her postayı oku; fiyat soruluyorsa kısa bir yanıt hazırla, fiyat verme…')} /></div>
            <div className="alan"><label>{cev('Hangi hesap')}</label>
              <select value={f.hesap_id ?? ''} onChange={e => d({ hesap_id: Number(e.target.value) || null, klasor: 'INBOX' })}>
                <option value="">{cev('Tüm hesaplarım')}</option>
                {hesaplar.map(h => <option key={h.id} value={h.id}>{h.email}</option>)}
              </select></div>
            <div className="alan"><label>{cev('Hangi klasör')}</label>
              <select value={f.klasor} onChange={e => d({ klasor: e.target.value })} disabled={!f.hesap_id}>
                <option value="INBOX">{cev('Gelen Kutusu')}</option>
                {klasorler.filter(k => k.ad !== 'INBOX' && !['cop', 'gonderilen', 'taslak'].includes(k.tur ?? '')).map(k => <option key={k.ad} value={k.ad}>{k.etiket}</option>)}
              </select></div>
            <div className="alan tam"><label>{cev('Ek bilgi (ajan her çalışmada bilsin)')}</label>
              <textarea value={f.ek_bilgi} onChange={e => d({ ek_bilgi: e.target.value })} maxLength={4000} style={{ minHeight: 70 }}
                placeholder={cev('ör. Firma: Lepus Teknoloji. Destek hattı 0850 … İmza profilimden eklensin.')} /></div>
          </div>}
          {sekme === 1 && <div>
            <div className="secenekler">
              {(['yeni_posta', 'zamanli', 'elle', 'kural'] as const).map(t => (
                <label key={t} className={'secenek' + (f.tetik === t ? ' secili' : '')}>
                  <input type="radio" checked={f.tetik === t} onChange={() => d({ tetik: t })} />
                  <b>{TETIK_YAZI[t]}</b>
                  <span>{{ yeni_posta: cev('Klasöre yeni posta düşünce (2 dakikada bir bakılır).'), zamanli: cev('Belirli gün ve saatlerde ya da belirli aralıkla.'),
                    elle: cev('Yalnız siz "Şimdi çalıştır" deyince ya da postadaki ✨ menüsünden.'), kural: cev('Kurallar sayfasında "Ajana gönder" eylemi olan bir kural postayı gönderince.') }[t]}</span>
                </label>
              ))}
            </div>
            {f.tetik === 'yeni_posta' && <div className="izgara" style={{ marginTop: 14 }}>
              <div className="alan"><label>{cev('Yalnız şu postalar')}</label>
                <select value={f.suzgec_alan} onChange={e => d({ suzgec_alan: e.target.value as AjanForm['suzgec_alan'] })}>
                  <option value="">{cev('Hepsi')}</option><option value="kimden">{cev('Gönderen içeriyorsa')}</option><option value="konu">{cev('Konu içeriyorsa')}</option>
                </select></div>
              {f.suzgec_alan && <div className="alan"><label>{cev('Değerler (virgülle)')}</label>
                <input value={f.suzgec_deger} onChange={e => d({ suzgec_deger: e.target.value })} placeholder={f.suzgec_alan === 'kimden' ? cev('@musteri.com, ayse@') : cev('fatura, makbuz')} /></div>}
              <p className="ipucu alan tam">{cev('Ajan kaydedildiği andan sonra gelen postalarla çalışır; önceki postalara dokunmaz.')}</p>
            </div>}
            {f.tetik === 'zamanli' && <div className="izgara" style={{ marginTop: 14 }}>
              <div className="alan"><label>{cev('Sıklık')}</label>
                <select value={f.zaman_tur} onChange={e => d({ zaman_tur: e.target.value as AjanForm['zaman_tur'] })}>
                  <option value="hafta_ici">{cev('Hafta içi her gün')}</option><option value="her_gun">{cev('Her gün')}</option>
                  <option value="haftalik">{cev('Haftada bir')}</option><option value="dakika">{cev('Belirli aralıkla')}</option>
                </select></div>
              {f.zaman_tur === 'dakika'
                ? <div className="alan"><label>{cev('Kaç dakikada bir (15–1440)')}</label><input type="number" min={15} max={1440} value={f.zaman_dakika} onChange={e => d({ zaman_dakika: Number(e.target.value) })} /></div>
                : <div className="alan"><label>{cev('Saat')}</label><input type="time" value={f.zaman_saat} onChange={e => d({ zaman_saat: e.target.value })} /></div>}
              {f.zaman_tur === 'haftalik' && <div className="alan"><label>{cev('Gün')}</label>
                <select value={f.zaman_gun} onChange={e => d({ zaman_gun: Number(e.target.value) })}>{GUNLER.map((g, i) => <option key={g} value={i + 1}>{g}</option>)}</select></div>}
              <label className="onay alan tam"><input type="checkbox" checked={f.tatil_atla} onChange={e => d({ tatil_atla: e.target.checked })} /> {cev('Resmî tatillerde çalışma (Diyanet takvimi 2026–2030)')}</label>
            </div>}
            {f.tetik === 'kural' && <p className="ipucu" style={{ marginTop: 14 }}>{cev('Kaydettikten sonra')} <Link to="/kurallar">{cev('Kurallar')}</Link> {cev('sayfasında “Ajana gönder” eylemiyle bir kural ekleyin.')}</p>}
          </div>}
          {sekme === 2 && <div>
            <p className="ipucu" style={{ marginTop: 0 }}>{cev('Ajan yalnız işaretlediğiniz işleri yapabilir. Silme izni hiç yoktur. Yanıt gönderme ve takvime ekleme her seferinde sizin onayınızla olur.')}</p>
            {Object.entries(izinler).map(([k, i]) => (
              <label key={k} className={'izin-satir risk-' + i.risk}>
                <input type="checkbox" checked={f.araclar.includes(k)} disabled={k === 'oku'} onChange={e => izinDegis(k, e.target.checked)} />
                <span>{sunucu(i.ad)}</span>
                <small>{{ dusuk: cev('düşük risk'), orta: cev('orta risk'), yuksek: cev('onaylı') }[i.risk]}</small>
              </label>
            ))}
          </div>}
          {sekme === 3 && <div>
            <div className="istatistik kucuk">
              <div><b>{ozet?.model || '—'}</b><span>{cev('model (tüm ajanlarınız)')}</span></div>
              <div><b>{usd(ozet?.bu_ay_usd)}</b><span>{cev('bu ay harcama')}</span></div>
              <div><b>${ozet?.sinir ?? '—'}</b><span>{cev('aylık sınır')}</span></div>
            </div>
            <p className="ipucu">{cev('Model ve aylık harcama sınırı')} <Link to="/profil/yapay-zeka">{cev('Profil › Yapay zekâ')}</Link> {cev('sayfasındadır; sınıra ulaşınca ajanlar ay sonuna kadar durur. Bir çalışmada en çok 12 adım ve 20 posta işlenir. Bir postanın maliyeti çoğunlukla bir kuruşun altındadır.')}</p>
            <label className="onay"><input type="checkbox" checked={f.aktif} onChange={e => d({ aktif: e.target.checked })} /> {cev('Ajan etkin (kaydedince çalışmaya başlasın)')}</label>
          </div>}
        </div>

        <div className="ajan-yan">
          <div className="kart oneri-kart">
            <div className="kart-ust"><h3>{cev('✨ Talimattan çıkardıklarım')}</h3>
              <button className="btn kucuk" onClick={oner} disabled={!!bekle}>{bekle === 'oner' ? cev('Düşünüyor…') : oneri ? cev('Yenile') : cev('Çıkar')}</button></div>
            {oneri ? <>
              <ul>
                <li>{cev('Tetikleyici:')} <b>{TETIK_YAZI[oneri.tetik ?? ''] ?? oneri.tetik}</b>{oneri.suzgec_deger ? ` · ${oneri.suzgec_deger}` : ''}</li>
                <li>{cev('Araçlar:')} {(oneri.araclar ?? []).map((a, i) => <span key={a}>{i > 0 && ', '}<b>{sunucu(izinler[a]?.ad ?? a)}</b></span>)}</li>
                <li>{cev('Gönderme:')} <b>{oneri.gonderme === 'onayli' ? cev('onaylı') : cev('yok')}</b>{oneri.gonderme !== 'onayli' && (' ' + cev('— yanıtlar taslak kalır'))}</li>
                {oneri.aciklama && <li>{oneri.aciklama}</li>}
              </ul>
              <button className="btn kucuk" onClick={uygula}>{cev('Bunları uygula')}</button>
            </> : <p className="ipucu">{cev('Talimatı yazıp “Çıkar”a basın; tetikleyici, süzgeç ve gereken en az izinleri önereyim.')}</p>}
          </div>
          <div className="kart">
            <h3>{cev('Son 3 postayla deneme')}</h3>
            {bekle === 'dene' && <p className="ipucu">{cev('Ajan çalışıyor…')}</p>}
            {deneme ? <>
              <p className={deneme.durum === 'hata' ? 'kirmizi-yazi' : ''}><b>{deneme.durum === 'hata' ? (cev('Hata:') + ' ') + sunucu(deneme.hata ?? '') : deneme.ozet || cev('Bitti.')}</b></p>
              <Adimlar adimlar={deneme.adimlar} />
              <p className="ipucu">{usd(deneme.tutar_usd)} {cev('· Deneme hiçbir şeyi değiştirmez; yalnız ne yapacağını gösterir.')}</p>
            </> : bekle !== 'dene' && <p className="ipucu">{cev('Seçili klasördeki son postalarla ajanı çalıştırır; etiket, taşıma, yanıt gibi işler yapılmaz, yalnız gösterilir. Zamanlı ajan posta almadan çalışır.')}</p>}
          </div>
        </div>
      </div>
    </div>
  )
}

function Adimlar({ adimlar }: { adimlar: Adim[] }) {
  if (!adimlar?.length) return null
  return (
    <ol className="adimlar">
      {adimlar.map((a, i) => a.tur === 'dusunce'
        ? <li key={i} className="dusunce"><span>{a.zaman}</span> {a.metin}</li>
        : <li key={i} className={a.hata ? 'hata' : ''}><span>{a.zaman}</span> <code>{a.ad}</code> <small>{a.girdi}</small><div>→ {sunucu(a.sonuc ?? '')}</div></li>)}
    </ol>
  )
}

// ===================================================================== geçmiş
export function AjanGecmis() {
  const { id } = useParams()
  const { hataBildir, bildir, onaySayiYenile } = useDurum()
  const git = useNavigate()
  const [a, setA] = useState<Ajan | null>(null)
  const [calismalar, setCalismalar] = useState<Calisma[]>([])
  const [onaylar, setOnaylar] = useState<Onay[]>([])
  const [acik, setAcik] = useState<number | null>(null)

  const yukle = useCallback(() => {
    api.get<Ajan>(`/api/ajanlar/${id}`).then(setA).catch(hataBildir)
    api.get<Calisma[]>(`/api/ajanlar/${id}/calismalar`).then(setCalismalar).catch(hataBildir)
    api.get<Onay[]>(`/api/onaylar?ajan_id=${id}`).then(setOnaylar).catch(hataBildir)
    onaySayiYenile()
  }, [id, hataBildir, onaySayiYenile])
  useEffect(() => { yukle() }, [yukle])
  // Çalışan bir iş varsa birkaç saniyede bir yenile
  useEffect(() => {
    if (!calismalar.some(c => c.durum === 'calisiyor')) return
    const t = setTimeout(yukle, 4000)
    return () => clearTimeout(t)
  }, [calismalar, yukle])

  if (!a) return <div className="sayfa genis"><p className="ipucu">{cev('Yükleniyor…')}</p></div>
  const calistir = async () => {
    try { await api.post(`/api/ajanlar/${a.id}/calistir`); bildir(cev('Ajan çalıştırıldı; sonuç birkaç saniye içinde burada.')); setTimeout(yukle, 1500) } catch (x) { hataBildir(x) }
  }
  const sil = async () => {
    if (!confirm(cev('{0} silinsin mi? Geçmişi ve ona bağlı kurallar da silinir.', a.ad))) return
    try { await api.del(`/api/ajanlar/${a.id}`); bildir(cev('Ajan silindi.')); git('/ajanlar') } catch (x) { hataBildir(x) }
  }
  const acKapat = async () => {
    try { setA(await api.patch<Ajan>(`/api/ajanlar/${a.id}/aktif`, { aktif: !a.aktif })) } catch (x) { hataBildir(x) }
  }

  return (
    <div className="sayfa genis">
      <div className="sayfa-ust">
        <h2><button className="geri-ok" onClick={() => git('/ajanlar')}>←</button> {a.simge} {a.ad} {cev('· Geçmiş')}</h2>
        <div className="butonlar">
          <button className="btn" onClick={acKapat}>{a.aktif ? cev('⏸ Durdur') : cev('▶ Başlat')}</button>
          <Link className="btn" to={`/ajanlar/${a.id}/duzenle`}>{cev('✎ Düzenle')}</Link>
          <button className="btn kirmizi" onClick={sil}>{cev('Sil')}</button>
          <button className="btn ana" onClick={calistir}>{cev('▶ Şimdi çalıştır')}</button>
        </div>
      </div>
      <p className="ipucu" style={{ marginTop: -6 }}>{a.aktif ? cev('Etkin') : cev('Durduruldu')} · {a.tetik === 'zamanli' ? `${sunucu(a.zaman_metni)}${a.sonraki ? (' ' + cev('· sıradaki {0}', zamanYazi(a.sonraki))) : ''}` : TETIK_YAZI[a.tetik]}</p>
      <div className="ajan-duzen">
        <div className="kart">
          <h3>{cev('⏳ Onayınızı bekleyen')}</h3>
          {onaylar.map(o => <OnayKarti key={o.id} o={o} bitti={yukle} />)}
          {onaylar.length === 0 && <p className="ipucu">{cev('Bekleyen iş yok.')}</p>}
        </div>
        <div className="kart">
          <h3>{cev('Çalışma geçmişi')}</h3>
          <ul className="zaman-cizgisi">
            {calismalar.map(c => (
              <li key={c.id} className={c.durum} onClick={() => setAcik(acik === c.id ? null : c.id)}>
                <div><b>{zamanYazi(c.baslangic)}</b>{c.deneme && ' · ' + cev('deneme')} · {c.durum === 'hata' ? cev('hata') : `${cev('{0} posta', c.posta_sayisi)} · ${usd(c.tutar_usd)}`}
                  <span className="ipucu"> · {({ yeni_posta: cev('yeni posta'), zamanli: cev('zamanlı'), elle: 'elle', kural: 'kural' } as Record<string, string>)[c.tetik] ?? c.tetik}</span></div>
                <small>{c.durum === 'hata' ? sunucu(c.hata ?? '') : c.ozet || DURUM_YAZI[c.durum]}</small>
                {acik === c.id && <Adimlar adimlar={c.adimlar} />}
              </li>
            ))}
          </ul>
          {calismalar.length === 0 && <p className="ipucu">{cev('Ajan henüz çalışmadı.')}</p>}
          {calismalar.length > 0 && <p className="ipucu">{cev('Bir satıra tıklayınca ajanın neyi okuduğu, ne düşündüğü ve hangi aracı çağırdığı adım adım görünür.')}</p>}
        </div>
      </div>
    </div>
  )
}

// ===================================================================== onaylar
export function OnayKarti({ o, bitti }: { o: Onay; bitti: () => void }) {
  const { hataBildir, bildir, onaySayiYenile } = useDurum()
  const git = useNavigate()
  const [duzen, setDuzen] = useState<Record<string, string | boolean> | null>(null)
  const [bekle, setBekle] = useState(false)
  const v = o.veri
  const yap = async (yol: string, govde?: Record<string, unknown>, mesaj?: string) => {
    setBekle(true)
    try { await api.post(`/api/onaylar/${o.id}/${yol}`, govde); if (mesaj) bildir(mesaj); onaySayiYenile(); bitti() } catch (x) { hataBildir(x) } finally { setBekle(false) }
  }
  const zaman = (s: string, tum: boolean) => {
    if (!s) return ''
    const d = new Date(s)
    return isNaN(+d) ? s : tum ? d.toLocaleDateString(YEREL, { weekday: 'short', day: '2-digit', month: '2-digit' })
      : d.toLocaleString(YEREL, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  }
  const bekliyor = o.durum === 'bekliyor'
  return (
    <div className={'onay-kart' + (bekliyor ? '' : ' bitti')}>
      <div className="onay-baslik"><b>{o.baslik}</b>
        <small> {o.tur === 'gonder' ? `→ ${v.kime}` : o.ajan_ad && `${o.simge ?? ''} ${o.ajan_ad}`} · {zamanYazi(o.olusturma)}
          {!bekliyor && ` · ${{ onaylandi: cev('onaylandı'), reddedildi: 'reddedildi', taslak: cev('taslakta bırakıldı') }[o.durum] ?? o.durum}`}</small></div>
      {o.tur === 'gonder'
        ? <div className="onay-govde" dangerouslySetInnerHTML={{ __html: onizleme(v.html) }} />
        : duzen
          ? <div className="izgara onay-govde">
            <div className="alan tam"><label>{cev('Başlık')}</label><input value={String(duzen.baslik)} onChange={e => setDuzen({ ...duzen, baslik: e.target.value })} /></div>
            <div className="alan"><label>{cev('Başlangıç')}</label><input type={duzen.tum_gun ? 'date' : 'datetime-local'} value={String(duzen.baslangic).slice(0, duzen.tum_gun ? 10 : 16)} onChange={e => setDuzen({ ...duzen, baslangic: e.target.value })} /></div>
            <div className="alan"><label>{cev('Bitiş')}</label><input type={duzen.tum_gun ? 'date' : 'datetime-local'} value={String(duzen.bitis).slice(0, duzen.tum_gun ? 10 : 16)} onChange={e => setDuzen({ ...duzen, bitis: e.target.value })} /></div>
            <div className="alan tam"><label>{cev('Yer')}</label><input value={String(duzen.yer)} onChange={e => setDuzen({ ...duzen, yer: e.target.value })} /></div>
          </div>
          : <div className="onay-govde">{zaman(v.baslangic, v.tum_gun)}{v.bitis && ` – ${zaman(v.bitis, v.tum_gun)}`}{v.yer && ` · ${v.yer}`}{v.aciklama && <div className="ipucu">{v.aciklama}</div>}</div>}
      {bekliyor && <div className="butonlar">
        {o.tur === 'gonder' ? <>
          <button className="btn ana kucuk" disabled={bekle} onClick={() => confirm(cev('Yanıt {0} adresine gönderilsin mi?', v.kime)) && yap('onayla', undefined, cev('Yanıt gönderildi.'))}>{cev('✓ Gönder')}</button>
          <button className="btn kucuk" onClick={() => git(`/yaz?onay=${o.id}`)}>{cev('✎ Düzenleyip gönder')}</button>
          <button className="btn kucuk" disabled={bekle} onClick={() => yap('taslak', undefined, cev('Taslaklar klasörüne kaydedildi.'))}>{cev('Taslakta bırak')}</button>
        </> : <>
          <button className="btn ana kucuk" disabled={bekle} onClick={() => yap('onayla', duzen ? { veri: duzen } : undefined, cev('Takvime eklendi.'))}>{cev('✓ Takvime ekle')}</button>
          {!duzen && <button className="btn kucuk" onClick={() => setDuzen({ baslik: v.baslik, baslangic: v.baslangic, bitis: v.bitis || '', tum_gun: !!v.tum_gun, yer: v.yer || '' })}>{cev('✎ Düzenle')}</button>}
        </>}
        <button className="btn kucuk kirmizi" disabled={bekle} onClick={() => yap('reddet', undefined, cev('Reddedildi.'))}>{cev('✕ Reddet')}</button>
      </div>}
    </div>
  )
}

// Onay önizlemesi: alıntı kısmını kısalt, betik/olay özniteliklerini at (veri zaten bizim ürettiğimiz HTML)
function onizleme(html: string) {
  const d = new DOMParser().parseFromString(html || '', 'text/html')
  d.querySelectorAll('script,style,iframe,object').forEach(e => e.remove())
  d.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => { if (a.name.startsWith('on') || /^javascript:/i.test(a.value)) e.removeAttribute(a.name) }))
  d.querySelectorAll('blockquote').forEach(b => { b.innerHTML = `<span class="ipucu">${cev('… alıntı …')}</span>` })
  return d.body.innerHTML
}

export function Onaylar() {
  const { hataBildir, onaySayiYenile } = useDurum()
  const git = useNavigate()
  const [durum, setDurum] = useState('bekliyor')
  const [liste, setListe] = useState<Onay[]>([])
  const yukle = useCallback(() => {
    api.get<Onay[]>(`/api/onaylar?durum=${durum}`).then(setListe).catch(hataBildir)
    onaySayiYenile()
  }, [durum, hataBildir, onaySayiYenile])
  useEffect(() => { yukle() }, [yukle])
  useEffect(() => { api.post('/api/bildirimler/okundu').catch(() => {}) }, [])
  return (
    <div className="sayfa">
      <div className="sayfa-ust">
        <h2><button className="geri-ok" onClick={() => git('/ajanlar')}>←</button> {cev('Onaylar')}</h2>
      </div>
      <div className="kart">
        <div className="sekme-cubuk">
          {[['bekliyor', cev('Bekleyen')], ['hepsi', cev('Tümü')]].map(([k, y]) => <button key={k} className={durum === k ? 'secili' : ''} onClick={() => setDurum(k)}>{y}</button>)}
        </div>
        {liste.map(o => <OnayKarti key={o.id} o={o} bitti={yukle} />)}
        {liste.length === 0 && <p className="ipucu">{durum === 'bekliyor' ? cev('Onayınızı bekleyen iş yok.') : cev('Kayıt yok.')}</p>}
      </div>
    </div>
  )
}
