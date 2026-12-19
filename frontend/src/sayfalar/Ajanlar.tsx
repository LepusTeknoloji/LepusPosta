// Ajanlar: liste, oluştur/düzenle (4 sekme + öneri + deneme), geçmiş ve onaylar.
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, kisaTarih, usd, type Adim, type Ajan, type AjanForm, type AjanlarYanit, type Calisma, type CalismaSonucu, type Klasor, type Onay } from '../api'
import { useDurum } from '../durum'

const GUNLER = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']
const TETIK_YAZI: Record<string, string> = { yeni_posta: 'Yeni posta geldiğinde', zamanli: 'Zamanlı', elle: 'Yalnız elle', kural: 'Bir kural gönderdiğinde' }
const DURUM_YAZI: Record<string, string> = { tamam: 'tamam', hata: 'hata', atlandi: 'atlandı', calisiyor: 'çalışıyor' }

const BOS: AjanForm = {
  ad: '', simge: '✨', talimat: '', ek_bilgi: '', hesap_id: null, klasor: 'INBOX', tetik: 'yeni_posta',
  suzgec_alan: '', suzgec_deger: '', zaman_tur: 'hafta_ici', zaman_saat: '08:30', zaman_gun: 1, zaman_dakika: 60,
  tatil_atla: true, araclar: ['oku'], aktif: true,
}

export const SABLONLAR: { kod: string; ad: string; simge: string; aciklama: string; form: Partial<AjanForm> }[] = [
  { kod: 'ozet', ad: 'Günlük özet', simge: '☀', aciklama: 'Her sabah okunmamışları önem sırasıyla özetleyip size gönderir.',
    form: { tetik: 'zamanli', zaman_tur: 'hafta_ici', zaman_saat: '08:30', araclar: ['oku', 'bildir'],
      talimat: 'Gelen Kutusundaki okunmamış postaları oku. Önemli olanları (müşteri, ödeme, toplantı, acil) başa al, her birini tek cümleyle özetle. Bülten ve reklamları yalnızca say. Özeti bana posta olarak gönder.' } },
  { kod: 'fatura', ad: 'Fatura / makbuz', simge: '🧾', aciklama: 'Faturaları tanır, etiketler, tutarı ve son ödeme tarihini not eder.',
    form: { tetik: 'yeni_posta', suzgec_alan: 'konu', suzgec_deger: 'fatura, makbuz, ekstre, ödeme', araclar: ['oku', 'etiket', 'bildir'],
      talimat: 'Gelen postanın bir fatura ya da makbuz olup olmadığına bak. Öyleyse "Fatura" etiketi ekle ve bana tutarı, firmayı ve son ödeme tarihini tek satırla bildir. Değilse hiçbir şey yapma.' } },
  { kod: 'toplanti', ad: 'Toplantı yakalayıcı', simge: '📅', aciklama: '"Salı 14:00\'te görüşelim" gibi postalardan etkinlik önerir.',
    form: { tetik: 'yeni_posta', araclar: ['oku', 'takvim'],
      talimat: 'Postada belirli bir gün ve saatte toplantı, görüşme ya da randevu öneriliyor veya kesinleşiyorsa takvime etkinlik öner (onayıma sunulur). Tarih belirsizse bir şey yapma.' } },
  { kod: 'yanit', ad: 'Yanıt taslağı', simge: '✍', aciklama: 'Belirli kişilere/klasöre gelenlere taslak hazırlar; siz onaylayınca gider.',
    form: { tetik: 'yeni_posta', araclar: ['oku', 'taslak', 'gonder', 'bildir'],
      talimat: 'Müşterilerden gelen her yeni postayı oku. Soru soruluyorsa kibar, kısa bir yanıt hazırla ve onayıma sun. Fiyat ya da tarih uydurma; bilmediğin konuda "en kısa sürede dönüş yapacağız" de. Şikâyet varsa ayrıca bana bildir. Reklam ve bültenleri atla.' } },
  { kod: 'acil', ad: 'Acil uyarı', simge: '⚠', aciklama: 'Önemli/acil postayı fark edip sizi bildirimle uyarır.',
    form: { tetik: 'yeni_posta', araclar: ['oku', 'bildir', 'etiket'],
      talimat: 'Gelen posta acil bir durum, kesinti, hukuki bildirim, ödeme gecikmesi ya da üst yönetimden bir istek içeriyorsa "Acil" etiketi ekle ve bana e-postayla bildir. Diğer postalarda hiçbir şey yapma.' } },
  { kod: 'bos', ad: 'Boş ajan', simge: '✨', aciklama: 'Ne yapacağını kendi cümlelerinizle yazın.', form: {} },
]

function zamanYazi(s: string | null) {
  if (!s) return '—'
  const d = new Date(s), bugun = new Date(), dun = new Date(Date.now() - 864e5)
  const saat = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === bugun.toDateString()) return `bugün ${saat}`
  if (d.toDateString() === dun.toDateString()) return `dün ${saat}`
  return `${kisaTarih(s)} ${saat}`
}

function Anahtar({ acik, degis, baslik }: { acik: boolean; degis: (v: boolean) => void; baslik?: string }) {
  return <button type="button" className={'anahtar' + (acik ? ' acik' : '')} title={baslik ?? (acik ? 'Durdur' : 'Başlat')}
    onClick={e => { e.stopPropagation(); degis(!acik) }}><span /></button>
}

// ===================================================================== liste
export default function Ajanlar() {
  const { hataBildir, bildir } = useDurum()
  const git = useNavigate()
  const [v, setV] = useState<AjanlarYanit | null>(null)
  const yukle = useCallback(() => { api.get<AjanlarYanit>('/api/ajanlar').then(setV).catch(hataBildir) }, [hataBildir])
  useEffect(() => { yukle() }, [yukle])
  if (!v) return <div className="sayfa genis"><p className="ipucu">Yükleniyor…</p></div>
  const o = v.ozet

  const acKapat = async (a: Ajan, aktif: boolean) => {
    try { await api.patch(`/api/ajanlar/${a.id}/aktif`, { aktif }); bildir(aktif ? `${a.ad} başlatıldı.` : `${a.ad} durduruldu.`); yukle() } catch (x) { hataBildir(x) }
  }

  return (
    <div className="sayfa genis">
      <div className="sayfa-ust">
        <h2>Ajanlarım</h2>
        <div className="butonlar">
          <Link className="btn" to="/ajanlar/onaylar">⏳ Onay bekleyen {o.bekleyen}</Link>
          <Link className="btn ana" to="/ajanlar/yeni">+ Ajan oluştur</Link>
        </div>
      </div>
      {!o.bagli && <div className="uyari-kutu">Ajanların çalışması için yapay zekâ anahtarınızı bağlayın: <Link to="/profil/yapay-zeka">Profil › Yapay zekâ</Link></div>}
      <div className="istatistik">
        <div><b>{o.etkin}</b><span>etkin ajan</span></div>
        <div><b>{o.bu_ay_calisma}</b><span>bu ay çalışma</span></div>
        <div><b>{usd(o.bu_ay_usd)}</b><span>bu ay harcama · sınır ${o.sinir}{o.model && ` · ${o.model}`}</span></div>
        <div><b>{o.bekleyen}</b><span>onayınızı bekleyen iş</span></div>
      </div>
      <div className="ajan-izgara">
        {v.ajanlar.map(a => (
          <div key={a.id} className={'ajan-kart' + (a.aktif ? '' : ' kapali')} onClick={() => git(`/ajanlar/${a.id}`)}>
            <div className="ajan-ust">
              <span className="ajan-simge">{a.simge}</span>
              <div className="ajan-ad"><b>{a.ad}</b><small>{a.hesap} · {a.klasor === 'INBOX' ? 'Gelen Kutusu' : a.klasor}</small></div>
              <Anahtar acik={a.aktif} degis={x => acKapat(a, x)} />
            </div>
            <div className="ciplar">
              <span className="cip2 yesil">⏱ {a.tetik === 'zamanli' ? a.zaman_metni : TETIK_YAZI[a.tetik]}</span>
              {a.araclar.filter(x => x !== 'oku').map(x => (
                <span key={x} className={'cip2' + (v.izinler[x]?.risk === 'yuksek' || x === 'takvim' ? ' turuncu' : '')}>{v.izinler[x]?.ad ?? x}</span>
              ))}
              {!!a.bekleyen && <span className="cip2 turuncu">⏳ {a.bekleyen} onay bekliyor</span>}
            </div>
            <div className="ajan-alt">
              <span>Son çalışma: {zamanYazi(a.son_calisma)}{a.son && a.son.durum === 'hata' && <b className="kirmizi-yazi"> · hata</b>}
                {a.son && a.son.posta_sayisi > 0 && ` · ${a.son.posta_sayisi} posta`}</span>
              <span>Bu ay {usd(a.bu_ay_usd)}</span>
            </div>
          </div>
        ))}
      </div>
      {v.ajanlar.length === 0 && <p className="ipucu">Henüz ajanınız yok. Aşağıdaki şablonlardan biriyle başlayın; ajan siz onaylamadan hiçbir yanıt göndermez.</p>}
      <h3 className="bolum-baslik">Hazır şablondan başla</h3>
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
    api.get<Klasor[]>(`/api/hesaplar/${hid}/klasorler`).then(setKlasorler).catch(() => setKlasorler([]))
  }, [hid])

  if (!f) return <div className="sayfa genis"><p className="ipucu">Yükleniyor…</p></div>
  const d = (x: Partial<AjanForm>) => setF({ ...f, ...x })
  const izinDegis = (k: string, acik: boolean) => d({ araclar: acik ? [...new Set([...f.araclar, k])] : f.araclar.filter(x => x !== k) })

  const kaydet = async () => {
    if (!f.ad.trim() || f.talimat.trim().length < 5) { setSekme(0); hataBildir('Ajan adı ve talimat gerekli.'); return }
    setBekle('kaydet')
    try {
      const a = await api[id ? 'put' : 'post']<Ajan>(id ? `/api/ajanlar/${id}` : '/api/ajanlar', { ...f })
      bildir(id ? 'Ajan kaydedildi.' : `${a.ad} oluşturuldu${a.aktif ? ' ve başlatıldı' : ''}.`)
      git(`/ajanlar/${a.id}`)
    } catch (x) { hataBildir(x) } finally { setBekle('') }
  }
  const oner = async () => {
    if (f.talimat.trim().length < 5) { hataBildir('Önce talimatı yazın.'); return }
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
    bildir('Öneriler uygulandı; sekmelerden kontrol edin.')
  }
  const dene = async () => {
    if (f.talimat.trim().length < 5) { hataBildir('Önce talimatı yazın.'); return }
    setBekle('dene')
    setDeneme(null)
    try { setDeneme(await api.post<CalismaSonucu>('/api/ajanlar/deneme', { ...f, ad: f.ad || 'Deneme', adet: 3 })) } catch (x) { hataBildir(x) } finally { setBekle('') }
  }

  const SEKMELER = ['1 · Ne yapsın?', '2 · Ne zaman?', '3 · İzinler', '4 · Model ve sınır']
  return (
    <div className="sayfa genis">
      <div className="sayfa-ust">
        <h2><button className="geri-ok" onClick={() => git(id ? `/ajanlar/${id}` : '/ajanlar')}>←</button> {id ? f.ad : 'Yeni ajan'}</h2>
        <div className="butonlar">
          <button className="btn" onClick={dene} disabled={!!bekle}>{bekle === 'dene' ? 'Deneniyor…' : '▶ Deneme çalıştır'}</button>
          <button className="btn ana" onClick={kaydet} disabled={!!bekle}>{id ? 'Kaydet' : f.aktif ? 'Kaydet ve aç' : 'Kaydet'}</button>
        </div>
      </div>
      <div className="ajan-duzen">
        <div className="kart">
          <div className="sekme-cubuk">
            {SEKMELER.map((s, i) => <button key={s} className={sekme === i ? 'secili' : ''} onClick={() => setSekme(i)}>{s}</button>)}
          </div>
          {sekme === 0 && <div className="izgara">
            <div className="alan"><label>Ajan adı *</label><input value={f.ad} onChange={e => d({ ad: e.target.value })} maxLength={80} placeholder="ör. Müşteri yanıt taslağı" /></div>
            <div className="alan"><label>Simge</label><input value={f.simge} onChange={e => d({ simge: e.target.value })} maxLength={8} /></div>
            <div className="alan tam"><label>Talimat (kendi cümlelerinizle) *</label>
              <textarea value={f.talimat} onChange={e => d({ talimat: e.target.value })} maxLength={6000} style={{ minHeight: 200 }}
                placeholder="Ne yapmasını, neyi yapmamasını, hangi postaları atlamasını yazın. ör. Müşteriler klasörüne gelen her postayı oku; fiyat soruluyorsa kısa bir yanıt hazırla, fiyat verme…" /></div>
            <div className="alan"><label>Hangi hesap</label>
              <select value={f.hesap_id ?? ''} onChange={e => d({ hesap_id: Number(e.target.value) || null, klasor: 'INBOX' })}>
                <option value="">Tüm hesaplarım</option>
                {hesaplar.map(h => <option key={h.id} value={h.id}>{h.email}</option>)}
              </select></div>
            <div className="alan"><label>Hangi klasör</label>
              <select value={f.klasor} onChange={e => d({ klasor: e.target.value })} disabled={!f.hesap_id}>
                <option value="INBOX">Gelen Kutusu</option>
                {klasorler.filter(k => k.ad !== 'INBOX' && !['cop', 'gonderilen', 'taslak'].includes(k.tur ?? '')).map(k => <option key={k.ad} value={k.ad}>{k.etiket}</option>)}
              </select></div>
            <div className="alan tam"><label>Ek bilgi (ajan her çalışmada bilsin)</label>
              <textarea value={f.ek_bilgi} onChange={e => d({ ek_bilgi: e.target.value })} maxLength={4000} style={{ minHeight: 70 }}
                placeholder="ör. Firma: Lepus Teknoloji. Destek hattı 0850 … İmza profilimden eklensin." /></div>
          </div>}
          {sekme === 1 && <div>
            <div className="secenekler">
              {(['yeni_posta', 'zamanli', 'elle', 'kural'] as const).map(t => (
                <label key={t} className={'secenek' + (f.tetik === t ? ' secili' : '')}>
                  <input type="radio" checked={f.tetik === t} onChange={() => d({ tetik: t })} />
                  <b>{TETIK_YAZI[t]}</b>
                  <span>{{ yeni_posta: 'Klasöre yeni posta düşünce (2 dakikada bir bakılır).', zamanli: 'Belirli gün ve saatlerde ya da belirli aralıkla.',
                    elle: 'Yalnız siz "Şimdi çalıştır" deyince ya da postadaki ✨ menüsünden.', kural: 'Kurallar sayfasında "Ajana gönder" eylemi olan bir kural postayı gönderince.' }[t]}</span>
                </label>
              ))}
            </div>
            {f.tetik === 'yeni_posta' && <div className="izgara" style={{ marginTop: 14 }}>
              <div className="alan"><label>Yalnız şu postalar</label>
                <select value={f.suzgec_alan} onChange={e => d({ suzgec_alan: e.target.value as AjanForm['suzgec_alan'] })}>
                  <option value="">Hepsi</option><option value="kimden">Gönderen içeriyorsa</option><option value="konu">Konu içeriyorsa</option>
                </select></div>
              {f.suzgec_alan && <div className="alan"><label>Değerler (virgülle)</label>
                <input value={f.suzgec_deger} onChange={e => d({ suzgec_deger: e.target.value })} placeholder={f.suzgec_alan === 'kimden' ? '@musteri.com, ayse@' : 'fatura, makbuz'} /></div>}
              <p className="ipucu alan tam">Ajan kaydedildiği andan sonra gelen postalarla çalışır; önceki postalara dokunmaz.</p>
            </div>}
            {f.tetik === 'zamanli' && <div className="izgara" style={{ marginTop: 14 }}>
              <div className="alan"><label>Sıklık</label>
                <select value={f.zaman_tur} onChange={e => d({ zaman_tur: e.target.value as AjanForm['zaman_tur'] })}>
                  <option value="hafta_ici">Hafta içi her gün</option><option value="her_gun">Her gün</option>
                  <option value="haftalik">Haftada bir</option><option value="dakika">Belirli aralıkla</option>
                </select></div>
              {f.zaman_tur === 'dakika'
                ? <div className="alan"><label>Kaç dakikada bir (15–1440)</label><input type="number" min={15} max={1440} value={f.zaman_dakika} onChange={e => d({ zaman_dakika: Number(e.target.value) })} /></div>
                : <div className="alan"><label>Saat</label><input type="time" value={f.zaman_saat} onChange={e => d({ zaman_saat: e.target.value })} /></div>}
              {f.zaman_tur === 'haftalik' && <div className="alan"><label>Gün</label>
                <select value={f.zaman_gun} onChange={e => d({ zaman_gun: Number(e.target.value) })}>{GUNLER.map((g, i) => <option key={g} value={i + 1}>{g}</option>)}</select></div>}
              <label className="onay alan tam"><input type="checkbox" checked={f.tatil_atla} onChange={e => d({ tatil_atla: e.target.checked })} /> Resmî tatillerde çalışma (Diyanet takvimi 2026–2030)</label>
            </div>}
            {f.tetik === 'kural' && <p className="ipucu" style={{ marginTop: 14 }}>Kaydettikten sonra <Link to="/kurallar">Kurallar</Link> sayfasında “Ajana gönder” eylemiyle bir kural ekleyin.</p>}
          </div>}
          {sekme === 2 && <div>
            <p className="ipucu" style={{ marginTop: 0 }}>Ajan yalnız işaretlediğiniz işleri yapabilir. Silme izni hiç yoktur. Yanıt gönderme ve takvime ekleme her seferinde sizin onayınızla olur.</p>
            {Object.entries(izinler).map(([k, i]) => (
              <label key={k} className={'izin-satir risk-' + i.risk}>
                <input type="checkbox" checked={f.araclar.includes(k)} disabled={k === 'oku'} onChange={e => izinDegis(k, e.target.checked)} />
                <span>{i.ad}</span>
                <small>{{ dusuk: 'düşük risk', orta: 'orta risk', yuksek: 'onaylı' }[i.risk]}</small>
              </label>
            ))}
          </div>}
          {sekme === 3 && <div>
            <div className="istatistik kucuk">
              <div><b>{ozet?.model || '—'}</b><span>model (tüm ajanlarınız)</span></div>
              <div><b>{usd(ozet?.bu_ay_usd)}</b><span>bu ay harcama</span></div>
              <div><b>${ozet?.sinir ?? '—'}</b><span>aylık sınır</span></div>
            </div>
            <p className="ipucu">Model ve aylık harcama sınırı <Link to="/profil/yapay-zeka">Profil › Yapay zekâ</Link> sayfasındadır; sınıra ulaşınca ajanlar ay sonuna kadar durur. Bir çalışmada en çok 12 adım ve 20 posta işlenir. Bir postanın maliyeti çoğunlukla bir kuruşun altındadır.</p>
            <label className="onay"><input type="checkbox" checked={f.aktif} onChange={e => d({ aktif: e.target.checked })} /> Ajan etkin (kaydedince çalışmaya başlasın)</label>
          </div>}
        </div>

        <div className="ajan-yan">
          <div className="kart oneri-kart">
            <div className="kart-ust"><h3>✨ Talimattan çıkardıklarım</h3>
              <button className="btn kucuk" onClick={oner} disabled={!!bekle}>{bekle === 'oner' ? 'Düşünüyor…' : oneri ? 'Yenile' : 'Çıkar'}</button></div>
            {oneri ? <>
              <ul>
                <li>Tetikleyici: <b>{TETIK_YAZI[oneri.tetik ?? ''] ?? oneri.tetik}</b>{oneri.suzgec_deger ? ` · ${oneri.suzgec_deger}` : ''}</li>
                <li>Araçlar: {(oneri.araclar ?? []).map((a, i) => <span key={a}>{i > 0 && ', '}<b>{izinler[a]?.ad ?? a}</b></span>)}</li>
                <li>Gönderme: <b>{oneri.gonderme === 'onayli' ? 'onaylı' : 'yok'}</b>{oneri.gonderme !== 'onayli' && ' — yanıtlar taslak kalır'}</li>
                {oneri.aciklama && <li>{oneri.aciklama}</li>}
              </ul>
              <button className="btn kucuk" onClick={uygula}>Bunları uygula</button>
            </> : <p className="ipucu">Talimatı yazıp “Çıkar”a basın; tetikleyici, süzgeç ve gereken en az izinleri önereyim.</p>}
          </div>
          <div className="kart">
            <h3>Son 3 postayla deneme</h3>
            {bekle === 'dene' && <p className="ipucu">Ajan çalışıyor…</p>}
            {deneme ? <>
              <p className={deneme.durum === 'hata' ? 'kirmizi-yazi' : ''}><b>{deneme.durum === 'hata' ? 'Hata: ' + deneme.hata : deneme.ozet || 'Bitti.'}</b></p>
              <Adimlar adimlar={deneme.adimlar} />
              <p className="ipucu">{usd(deneme.tutar_usd)} · Deneme hiçbir şeyi değiştirmez; yalnız ne yapacağını gösterir.</p>
            </> : bekle !== 'dene' && <p className="ipucu">Seçili klasördeki son postalarla ajanı çalıştırır; etiket, taşıma, yanıt gibi işler yapılmaz, yalnız gösterilir. Zamanlı ajan posta almadan çalışır.</p>}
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
        : <li key={i} className={a.hata ? 'hata' : ''}><span>{a.zaman}</span> <code>{a.ad}</code> <small>{a.girdi}</small><div>→ {a.sonuc}</div></li>)}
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

  if (!a) return <div className="sayfa genis"><p className="ipucu">Yükleniyor…</p></div>
  const calistir = async () => {
    try { await api.post(`/api/ajanlar/${a.id}/calistir`); bildir('Ajan çalıştırıldı; sonuç birkaç saniye içinde burada.'); setTimeout(yukle, 1500) } catch (x) { hataBildir(x) }
  }
  const sil = async () => {
    if (!confirm(`${a.ad} silinsin mi? Geçmişi ve ona bağlı kurallar da silinir.`)) return
    try { await api.del(`/api/ajanlar/${a.id}`); bildir('Ajan silindi.'); git('/ajanlar') } catch (x) { hataBildir(x) }
  }
  const acKapat = async () => {
    try { setA(await api.patch<Ajan>(`/api/ajanlar/${a.id}/aktif`, { aktif: !a.aktif })) } catch (x) { hataBildir(x) }
  }

  return (
    <div className="sayfa genis">
      <div className="sayfa-ust">
        <h2><button className="geri-ok" onClick={() => git('/ajanlar')}>←</button> {a.simge} {a.ad} · Geçmiş</h2>
        <div className="butonlar">
          <button className="btn" onClick={acKapat}>{a.aktif ? '⏸ Durdur' : '▶ Başlat'}</button>
          <Link className="btn" to={`/ajanlar/${a.id}/duzenle`}>✎ Düzenle</Link>
          <button className="btn kirmizi" onClick={sil}>Sil</button>
          <button className="btn ana" onClick={calistir}>▶ Şimdi çalıştır</button>
        </div>
      </div>
      <p className="ipucu" style={{ marginTop: -6 }}>{a.aktif ? 'Etkin' : 'Durduruldu'} · {a.tetik === 'zamanli' ? `${a.zaman_metni}${a.sonraki ? ` · sıradaki ${zamanYazi(a.sonraki)}` : ''}` : TETIK_YAZI[a.tetik]}</p>
      <div className="ajan-duzen">
        <div className="kart">
          <h3>⏳ Onayınızı bekleyen</h3>
          {onaylar.map(o => <OnayKarti key={o.id} o={o} bitti={yukle} />)}
          {onaylar.length === 0 && <p className="ipucu">Bekleyen iş yok.</p>}
        </div>
        <div className="kart">
          <h3>Çalışma geçmişi</h3>
          <ul className="zaman-cizgisi">
            {calismalar.map(c => (
              <li key={c.id} className={c.durum} onClick={() => setAcik(acik === c.id ? null : c.id)}>
                <div><b>{zamanYazi(c.baslangic)}</b>{c.deneme && ' · deneme'} · {c.durum === 'hata' ? 'hata' : `${c.posta_sayisi} posta · ${usd(c.tutar_usd)}`}
                  <span className="ipucu"> · {({ yeni_posta: 'yeni posta', zamanli: 'zamanlı', elle: 'elle', kural: 'kural' } as Record<string, string>)[c.tetik] ?? c.tetik}</span></div>
                <small>{c.durum === 'hata' ? c.hata : c.ozet || DURUM_YAZI[c.durum]}</small>
                {acik === c.id && <Adimlar adimlar={c.adimlar} />}
              </li>
            ))}
          </ul>
          {calismalar.length === 0 && <p className="ipucu">Ajan henüz çalışmadı.</p>}
          {calismalar.length > 0 && <p className="ipucu">Bir satıra tıklayınca ajanın neyi okuduğu, ne düşündüğü ve hangi aracı çağırdığı adım adım görünür.</p>}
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
    return isNaN(+d) ? s : tum ? d.toLocaleDateString('tr-TR', { weekday: 'short', day: '2-digit', month: '2-digit' })
      : d.toLocaleString('tr-TR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  }
  const bekliyor = o.durum === 'bekliyor'
  return (
    <div className={'onay-kart' + (bekliyor ? '' : ' bitti')}>
      <div className="onay-baslik"><b>{o.baslik}</b>
        <small> {o.tur === 'gonder' ? `→ ${v.kime}` : o.ajan_ad && `${o.simge ?? ''} ${o.ajan_ad}`} · {zamanYazi(o.olusturma)}
          {!bekliyor && ` · ${{ onaylandi: 'onaylandı', reddedildi: 'reddedildi', taslak: 'taslakta bırakıldı' }[o.durum] ?? o.durum}`}</small></div>
      {o.tur === 'gonder'
        ? <div className="onay-govde" dangerouslySetInnerHTML={{ __html: onizleme(v.html) }} />
        : duzen
          ? <div className="izgara onay-govde">
            <div className="alan tam"><label>Başlık</label><input value={String(duzen.baslik)} onChange={e => setDuzen({ ...duzen, baslik: e.target.value })} /></div>
            <div className="alan"><label>Başlangıç</label><input type={duzen.tum_gun ? 'date' : 'datetime-local'} value={String(duzen.baslangic).slice(0, duzen.tum_gun ? 10 : 16)} onChange={e => setDuzen({ ...duzen, baslangic: e.target.value })} /></div>
            <div className="alan"><label>Bitiş</label><input type={duzen.tum_gun ? 'date' : 'datetime-local'} value={String(duzen.bitis).slice(0, duzen.tum_gun ? 10 : 16)} onChange={e => setDuzen({ ...duzen, bitis: e.target.value })} /></div>
            <div className="alan tam"><label>Yer</label><input value={String(duzen.yer)} onChange={e => setDuzen({ ...duzen, yer: e.target.value })} /></div>
          </div>
          : <div className="onay-govde">{zaman(v.baslangic, v.tum_gun)}{v.bitis && ` – ${zaman(v.bitis, v.tum_gun)}`}{v.yer && ` · ${v.yer}`}{v.aciklama && <div className="ipucu">{v.aciklama}</div>}</div>}
      {bekliyor && <div className="butonlar">
        {o.tur === 'gonder' ? <>
          <button className="btn ana kucuk" disabled={bekle} onClick={() => confirm(`Yanıt ${v.kime} adresine gönderilsin mi?`) && yap('onayla', undefined, 'Yanıt gönderildi.')}>✓ Gönder</button>
          <button className="btn kucuk" onClick={() => git(`/yaz?onay=${o.id}`)}>✎ Düzenleyip gönder</button>
          <button className="btn kucuk" disabled={bekle} onClick={() => yap('taslak', undefined, 'Taslaklar klasörüne kaydedildi.')}>Taslakta bırak</button>
        </> : <>
          <button className="btn ana kucuk" disabled={bekle} onClick={() => yap('onayla', duzen ? { veri: duzen } : undefined, 'Takvime eklendi.')}>✓ Takvime ekle</button>
          {!duzen && <button className="btn kucuk" onClick={() => setDuzen({ baslik: v.baslik, baslangic: v.baslangic, bitis: v.bitis || '', tum_gun: !!v.tum_gun, yer: v.yer || '' })}>✎ Düzenle</button>}
        </>}
        <button className="btn kucuk kirmizi" disabled={bekle} onClick={() => yap('reddet', undefined, 'Reddedildi.')}>✕ Reddet</button>
      </div>}
    </div>
  )
}

// Onay önizlemesi: alıntı kısmını kısalt, betik/olay özniteliklerini at (veri zaten bizim ürettiğimiz HTML)
function onizleme(html: string) {
  const d = new DOMParser().parseFromString(html || '', 'text/html')
  d.querySelectorAll('script,style,iframe,object').forEach(e => e.remove())
  d.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => { if (a.name.startsWith('on') || /^javascript:/i.test(a.value)) e.removeAttribute(a.name) }))
  d.querySelectorAll('blockquote').forEach(b => { b.innerHTML = '<span class="ipucu">… alıntı …</span>' })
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
        <h2><button className="geri-ok" onClick={() => git('/ajanlar')}>←</button> Onaylar</h2>
      </div>
      <div className="kart">
        <div className="sekme-cubuk">
          {[['bekliyor', 'Bekleyen'], ['hepsi', 'Tümü']].map(([k, y]) => <button key={k} className={durum === k ? 'secili' : ''} onClick={() => setDurum(k)}>{y}</button>)}
        </div>
        {liste.map(o => <OnayKarti key={o.id} o={o} bitti={yukle} />)}
        {liste.length === 0 && <p className="ipucu">{durum === 'bekliyor' ? 'Onayınızı bekleyen iş yok.' : 'Kayıt yok.'}</p>}
      </div>
    </div>
  )
}
