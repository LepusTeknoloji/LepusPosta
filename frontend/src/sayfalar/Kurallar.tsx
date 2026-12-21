import { useCallback, useEffect, useState } from 'react'
import { api, type Ajan, type Klasor, type Kural } from '../api'
import { useDurum } from '../durum'

const ALAN: Record<string, string> = { kimden: 'Kimden', kime: 'Kime', konu: 'Konu', metin: 'Herhangi bir yerde' }
const EYLEM: Record<string, string> = { tasi: 'Klasöre taşı', spam: 'İstenmeyen\'e taşı', etiket: 'Etiket ekle', okundu: 'Okundu işaretle', sil: 'Çöpe taşı', ajan: 'Ajana gönder' }
type Form = Partial<Kural> & { mevcutlara?: boolean }

export default function Kurallar() {
  const { hesap, etiketler, bildir, hataBildir } = useDurum()
  const [kurallar, setKurallar] = useState<Kural[]>([])
  const [klasorler, setKlasorler] = useState<Klasor[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [bekle, setBekle] = useState(false)
  const [ajanlar, setAjanlar] = useState<Ajan[]>([])
  useEffect(() => { api.get<{ ajanlar: Ajan[] }>('/api/ajanlar').then(r => setAjanlar(r.ajanlar)).catch(() => {}) }, [])

  const yukle = useCallback(() => {
    if (!hesap) return
    api.get<Kural[]>(`/api/hesaplar/${hesap.id}/kurallar`).then(setKurallar).catch(hataBildir)
    api.get<Klasor[]>(`/api/hesaplar/${hesap.id}/klasorler`).then(setKlasorler).catch(() => setKlasorler([]))
  }, [hesap, hataBildir])
  useEffect(() => { yukle(); setForm(null) }, [yukle])

  if (!hesap) return <div className="sayfa"><div className="kart">Önce bir posta hesabı bağlayın.</div></div>
  const klasorAd = Object.fromEntries(klasorler.map(k => [k.ad, k.etiket]))
  const etiketAd = Object.fromEntries(etiketler.map(e => [String(e.id), e]))

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setBekle(true)
    try {
      const v = { ...form, hesap_id: hesap.id }
      const r = await api[form.id ? 'put' : 'post']<{ uygulanan: number | null }>(form.id ? `/api/kurallar/${form.id}` : '/api/kurallar', v)
      bildir(r.uygulanan !== null ? `Kural kaydedildi ve ${r.uygulanan} postaya uygulandı.` : 'Kural kaydedildi; bundan sonra gelen postalara uygulanacak.')
      setForm(null)
      yukle()
    } catch (x) { hataBildir(x) } finally { setBekle(false) }
  }

  return (
    <div className="sayfa">
      <div className="kart">
        <div className="kart-ust">
          <h3>Gelen kutusu kuralları · <span style={{ fontWeight: 400 }}>{hesap.email}</span></h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {kurallar.length > 0 && <button className="btn" onClick={async () => {
              if (!confirm('Kurallar Gelen Kutusundaki tüm postalara uygulansın mı?')) return
              try { const r = await api.post<{ uygulanan: number }>(`/api/hesaplar/${hesap.id}/kurallar/uygula`); bildir(`${r.uygulanan} postaya uygulandı.`) } catch (x) { hataBildir(x) }
            }}>▶ Şimdi tümüne uygula</button>}
            <button className="btn ana" onClick={() => setForm({ alan: 'kimden', eylem: 'tasi', aktif: true, okundu: false, deger: '', ad: '' })}>+ Kural ekle</button>
          </div>
        </div>
        <p className="ipucu">Kurallar yeni gelen postalara 2 dakikada bir ve Gelen Kutusu açıldığında uygulanır. Başka hesabın kuralları için sağ üstten hesabı değiştirin.</p>
        {kurallar.map(k => (
          <div key={k.id} className="satir">
            <div className="ad">{!k.aktif && <span className="durum yok">kapalı</span>} {k.ad}
              <small>{ALAN[k.alan]} içerir “{k.deger}” → {k.eylem === 'tasi' ? `📁 ${klasorAd[k.hedef!] ?? k.hedef}`
                : k.eylem === 'etiket' ? (etiketAd[k.hedef!] ? <span className="etiket" style={{ ['--r' as string]: etiketAd[k.hedef!].renk }}>{etiketAd[k.hedef!].ad}</span> : '(silinmiş etiket)')
                : k.eylem === 'ajan' ? `🤖 ${ajanlar.find(a => String(a.id) === k.hedef)?.ad ?? 'ajan'}`
                : EYLEM[k.eylem]}{k.okundu && k.eylem !== 'okundu' && ' · okundu işaretle'}</small></div>
            <button className="btn kucuk" onClick={() => setForm({ ...k })}>Değiştir</button>
            <button className="btn kucuk kirmizi" onClick={async () => {
              if (!confirm('Kural silinsin mi?')) return
              try { await api.del(`/api/kurallar/${k.id}`); yukle() } catch (x) { hataBildir(x) }
            }}>Sil</button>
          </div>
        ))}
        {kurallar.length === 0 && <p className="ipucu">Bu hesapta kural yok.</p>}
      </div>

      {form && (
        <form className="kart" onSubmit={kaydet}>
          <h3>{form.id ? 'Kuralı değiştir' : 'Yeni kural'}</h3>
          <div className="izgara">
            <div className="alan tam"><label>Kural adı</label><input value={form.ad ?? ''} onChange={e => setForm({ ...form, ad: e.target.value })} placeholder="Boşsa kendiliğinden yazılır" /></div>
            <div className="alan"><label>Eğer</label>
              <select value={form.alan} onChange={e => setForm({ ...form, alan: e.target.value })}>{Object.entries(ALAN).map(([a, y]) => <option key={a} value={a}>{y}</option>)}</select></div>
            <div className="alan"><label>şunu içeriyorsa *</label><input value={form.deger ?? ''} onChange={e => setForm({ ...form, deger: e.target.value })} required placeholder="ör. @firma.com.tr, fatura" /></div>
            <div className="alan"><label>Yapılacak</label>
              <select value={form.eylem} onChange={e => setForm({ ...form, eylem: e.target.value, hedef: null })}>{Object.entries(EYLEM).map(([a, y]) => <option key={a} value={a}>{y}</option>)}</select></div>
            {form.eylem === 'tasi' && <div className="alan"><label>Klasör *</label>
              <select value={form.hedef ?? ''} onChange={e => setForm({ ...form, hedef: e.target.value })} required>
                <option value="">Seçin</option>{klasorler.filter(k => k.ad !== 'INBOX').map(k => <option key={k.ad} value={k.ad}>{k.etiket}</option>)}
              </select><span className="ipucu">Yeni klasörü posta ekranında soldaki “Klasörler +” ile açın.</span></div>}
            {form.eylem === 'spam' && <div className="alan"><span className="ipucu" style={{ marginTop: 22 }}>Postalar hesabın İstenmeyen klasörüne taşınır; klasör yoksa oluşturulur.
              Bir alan adının tümü için “@alanadi.com” yazın.</span></div>}
            {form.eylem === 'etiket' && <div className="alan"><label>Etiket *</label>
              <select value={form.hedef ?? ''} onChange={e => setForm({ ...form, hedef: e.target.value })} required>
                <option value="">Seçin</option>{etiketler.map(e => <option key={e.id} value={e.id}>{e.ad}</option>)}
              </select></div>}
            {form.eylem === 'ajan' && <div className="alan"><label>Ajan *</label>
              <select value={form.hedef ?? ''} onChange={e => setForm({ ...form, hedef: e.target.value })} required>
                <option value="">Seçin</option>{ajanlar.map(a => <option key={a.id} value={a.id}>{a.simge} {a.ad}</option>)}
              </select>{ajanlar.length === 0 && <span className="ipucu">Önce Ajanlar sayfasından bir ajan oluşturun.</span>}</div>}
            <div className="alan tam">
              <label className="onay"><input type="checkbox" checked={!!form.okundu} onChange={e => setForm({ ...form, okundu: e.target.checked })} /> Ayrıca okundu işaretle</label>
              <label className="onay"><input type="checkbox" checked={!!form.aktif} onChange={e => setForm({ ...form, aktif: e.target.checked })} /> Kural açık</label>
              <label className="onay"><input type="checkbox" checked={!!form.mevcutlara} onChange={e => setForm({ ...form, mevcutlara: e.target.checked })} /> Gelen Kutusundaki mevcut postalara da şimdi uygula</label>
            </div>
          </div>
          <div className="butonlar"><button type="button" className="btn" onClick={() => setForm(null)}>Vazgeç</button><button className="btn ana" disabled={bekle}>Kaydet</button></div>
        </form>
      )}
    </div>
  )
}
