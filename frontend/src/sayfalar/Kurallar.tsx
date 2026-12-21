import { useCallback, useEffect, useState } from 'react'
import { api, klasorleriAl, type Ajan, type Klasor, type Kural } from '../api'
import { useDurum } from '../durum'
import { cev } from '../dil'

const ALAN: Record<string, string> = { kimden: cev('Kimden'), kime: cev('Kime'), konu: cev('Konu'), metin: cev('Herhangi bir yerde') }
const EYLEM: Record<string, string> = { tasi: cev('Klasöre taşı'), spam: cev('İstenmeyen\'e taşı'), etiket: cev('Etiket ekle'), okundu: cev('Okundu işaretle'), sil: cev('Çöpe taşı'), ajan: cev('Ajana gönder') }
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
    klasorleriAl(hesap.id).then(setKlasorler).catch(() => setKlasorler([]))
  }, [hesap, hataBildir])
  useEffect(() => { yukle(); setForm(null) }, [yukle])

  if (!hesap) return <div className="sayfa"><div className="kart">{cev('Önce bir posta hesabı bağlayın.')}</div></div>
  const klasorAd = Object.fromEntries(klasorler.map(k => [k.ad, k.etiket]))
  const etiketAd = Object.fromEntries(etiketler.map(e => [String(e.id), e]))

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setBekle(true)
    try {
      const v = { ...form, hesap_id: hesap.id }
      const r = await api[form.id ? 'put' : 'post']<{ uygulanan: number | null }>(form.id ? `/api/kurallar/${form.id}` : '/api/kurallar', v)
      bildir(r.uygulanan !== null ? cev('Kural kaydedildi ve {0} postaya uygulandı.', r.uygulanan) : cev('Kural kaydedildi; bundan sonra gelen postalara uygulanacak.'))
      setForm(null)
      yukle()
    } catch (x) { hataBildir(x) } finally { setBekle(false) }
  }

  return (
    <div className="sayfa">
      <div className="kart">
        <div className="kart-ust">
          <h3>{cev('Gelen kutusu kuralları ·')} <span style={{ fontWeight: 400 }}>{hesap.email}</span></h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {kurallar.length > 0 && <button className="btn" onClick={async () => {
              if (!confirm(cev('Kurallar Gelen Kutusundaki tüm postalara uygulansın mı?'))) return
              try { const r = await api.post<{ uygulanan: number }>(`/api/hesaplar/${hesap.id}/kurallar/uygula`); bildir(cev('{0} postaya uygulandı.', r.uygulanan)) } catch (x) { hataBildir(x) }
            }}>{cev('▶ Şimdi tümüne uygula')}</button>}
            <button className="btn ana" onClick={() => setForm({ alan: 'kimden', eylem: 'tasi', aktif: true, okundu: false, deger: '', ad: '' })}>{cev('+ Kural ekle')}</button>
          </div>
        </div>
        <p className="ipucu">{cev('Kurallar yeni gelen postalara 2 dakikada bir ve Gelen Kutusu açıldığında uygulanır. Başka hesabın kuralları için sağ üstten hesabı değiştirin.')}</p>
        {kurallar.map(k => (
          <div key={k.id} className="satir">
            <div className="ad">{!k.aktif && <span className="durum yok">{cev('kapalı')}</span>} {k.ad}
              <small>{ALAN[k.alan]} {cev('içerir “')}{k.deger}” → {k.eylem === 'tasi' ? `📁 ${klasorAd[k.hedef!] ?? k.hedef}`
                : k.eylem === 'etiket' ? (etiketAd[k.hedef!] ? <span className="etiket" style={{ ['--r' as string]: etiketAd[k.hedef!].renk }}>{etiketAd[k.hedef!].ad}</span> : cev('(silinmiş etiket)'))
                : k.eylem === 'ajan' ? `🤖 ${ajanlar.find(a => String(a.id) === k.hedef)?.ad ?? cev('ajan')}`
                : EYLEM[k.eylem]}{k.okundu && k.eylem !== 'okundu' && (' ' + cev('· okundu işaretle'))}</small></div>
            <button className="btn kucuk" onClick={() => setForm({ ...k })}>{cev('Değiştir')}</button>
            <button className="btn kucuk kirmizi" onClick={async () => {
              if (!confirm(cev('Kural silinsin mi?'))) return
              try { await api.del(`/api/kurallar/${k.id}`); yukle() } catch (x) { hataBildir(x) }
            }}>{cev('Sil')}</button>
          </div>
        ))}
        {kurallar.length === 0 && <p className="ipucu">{cev('Bu hesapta kural yok.')}</p>}
      </div>

      {form && (
        <form className="kart" onSubmit={kaydet}>
          <h3>{form.id ? cev('Kuralı değiştir') : cev('Yeni kural')}</h3>
          <div className="izgara">
            <div className="alan tam"><label>{cev('Kural adı')}</label><input value={form.ad ?? ''} onChange={e => setForm({ ...form, ad: e.target.value })} placeholder={cev('Boşsa kendiliğinden yazılır')} /></div>
            <div className="alan"><label>{cev('Eğer')}</label>
              <select value={form.alan} onChange={e => setForm({ ...form, alan: e.target.value })}>{Object.entries(ALAN).map(([a, y]) => <option key={a} value={a}>{y}</option>)}</select></div>
            <div className="alan"><label>{cev('şunu içeriyorsa *')}</label><input value={form.deger ?? ''} onChange={e => setForm({ ...form, deger: e.target.value })} required placeholder={cev('ör. @firma.com.tr, fatura')} /></div>
            <div className="alan"><label>{cev('Yapılacak')}</label>
              <select value={form.eylem} onChange={e => setForm({ ...form, eylem: e.target.value, hedef: null })}>{Object.entries(EYLEM).map(([a, y]) => <option key={a} value={a}>{y}</option>)}</select></div>
            {form.eylem === 'tasi' && <div className="alan"><label>{cev('Klasör *')}</label>
              <select value={form.hedef ?? ''} onChange={e => setForm({ ...form, hedef: e.target.value })} required>
                <option value="">{cev('Seçin')}</option>{klasorler.filter(k => k.ad !== 'INBOX').map(k => <option key={k.ad} value={k.ad}>{k.etiket}</option>)}
              </select><span className="ipucu">{cev('Yeni klasörü posta ekranında soldaki “Klasörler +” ile açın.')}</span></div>}
            {form.eylem === 'spam' && <div className="alan"><span className="ipucu" style={{ marginTop: 22 }}>{cev('Postalar hesabın İstenmeyen klasörüne taşınır; klasör yoksa oluşturulur. Bir alan adının tümü için “@alanadi.com” yazın.')}</span></div>}
            {form.eylem === 'etiket' && <div className="alan"><label>{cev('Etiket *')}</label>
              <select value={form.hedef ?? ''} onChange={e => setForm({ ...form, hedef: e.target.value })} required>
                <option value="">{cev('Seçin')}</option>{etiketler.map(e => <option key={e.id} value={e.id}>{e.ad}</option>)}
              </select></div>}
            {form.eylem === 'ajan' && <div className="alan"><label>{cev('Ajan *')}</label>
              <select value={form.hedef ?? ''} onChange={e => setForm({ ...form, hedef: e.target.value })} required>
                <option value="">{cev('Seçin')}</option>{ajanlar.map(a => <option key={a.id} value={a.id}>{a.simge} {a.ad}</option>)}
              </select>{ajanlar.length === 0 && <span className="ipucu">{cev('Önce Ajanlar sayfasından bir ajan oluşturun.')}</span>}</div>}
            <div className="alan tam">
              <label className="onay"><input type="checkbox" checked={!!form.okundu} onChange={e => setForm({ ...form, okundu: e.target.checked })} /> {cev('Ayrıca okundu işaretle')}</label>
              <label className="onay"><input type="checkbox" checked={!!form.aktif} onChange={e => setForm({ ...form, aktif: e.target.checked })} /> {cev('Kural açık')}</label>
              <label className="onay"><input type="checkbox" checked={!!form.mevcutlara} onChange={e => setForm({ ...form, mevcutlara: e.target.checked })} /> {cev('Gelen Kutusundaki mevcut postalara da şimdi uygula')}</label>
            </div>
          </div>
          <div className="butonlar"><button type="button" className="btn" onClick={() => setForm(null)}>{cev('Vazgeç')}</button><button className="btn ana" disabled={bekle}>{cev('Kaydet')}</button></div>
        </form>
      )}
    </div>
  )
}
