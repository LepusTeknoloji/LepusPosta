import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TextStyleKit } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import { useDisariTik } from './bilesenler'
import { cev } from './dil'

const RENKLER = ['#0f2233', '#156f8a', '#2fd3b6', '#16a34a', '#f59e0b', '#a8391a', '#8b5cf6', '#64748b',
  '#000000', '#475569', '#0ea5e9', '#22c55e', '#eab308', '#ef4444', '#d946ef', '#ffffff']
const VURGULAR = ['#fff3a3', '#e3f3f4', '#e7f8f2', '#fff4e5', '#fdecec', '#f3e8ff', '#eef2f5']
const YAZI_TIPI: [string, string][] = [['', cev('Yazı tipi')], ['Arial, Helvetica, sans-serif', cev('Sans')], ['Georgia, serif', cev('Serif')],
  ['"Courier New", monospace', cev('Eş aralıklı')]]
const BOY: [string, string][] = [['', cev('Normal')], ['12px', cev('Küçük')], ['18px', cev('Büyük')], ['baslik', cev('Başlık')]]
const EN_COK_RESIM = 5 * 1024 * 1024

/** Dosyayı data: URL olarak okur; gönderimde sunucu bunu gömülü (cid) resme çevirir. */
const resimOku = (d: File) => new Promise<string>((tamam, hata) => {
  if (d.size > EN_COK_RESIM) { hata(new Error(cev('Resim 5 MB’den büyük; ek olarak ekleyin.'))); return }
  const o = new FileReader()
  o.onload = () => tamam(String(o.result))
  o.onerror = () => hata(o.error)
  o.readAsDataURL(d)
})

export function htmlMetin(html: string) {
  const d = document.createElement('div')
  d.innerHTML = html.replace(/<\/(p|div|h\d|li|tr|blockquote)>/gi, '$&\n').replace(/<br\s*\/?>/gi, '\n')
  return (d.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
}

export function metinHtml(metin: string) {
  const d = document.createElement('div')
  return metin.split('\n').map(s => { d.textContent = s; return `<p>${d.innerHTML}</p>` }).join('')
}

function Palet({ renkler, sec, temizle, kapat }: { renkler: string[]; sec: (r: string) => void; temizle: () => void; kapat: () => void }) {
  const ref = useDisariTik(true, kapat)
  return (
    <div className="renk-paleti" ref={ref}>
      {renkler.map(r => <button type="button" key={r} style={{ background: r }} title={r} onClick={() => { sec(r); kapat() }} />)}
      <button type="button" className="temizle" onClick={() => { temizle(); kapat() }}>{cev('Yok')}</button>
    </div>
  )
}

function AracCubugu({ editor, hata }: { editor: Editor; hata: (m: string) => void }) {
  const [acik, setAcik] = useState<'' | 'renk' | 'vurgu' | 'hiza'>('')
  const dosya = useRef<HTMLInputElement>(null)
  const d = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      b: e.isActive('bold'), i: e.isActive('italic'), u: e.isActive('underline'), s: e.isActive('strike'),
      ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), q: e.isActive('blockquote'), a: e.isActive('link'),
      tablo: e.isActive('table'), baslik: e.isActive('heading'),
      renk: (e.getAttributes('textStyle').color as string) || '', tip: (e.getAttributes('textStyle').fontFamily as string) || '',
      boy: (e.getAttributes('textStyle').fontSize as string) || '',
      geri: e.can().undo(), ileri: e.can().redo(),
    }),
  })
  const c = () => editor.chain().focus()
  const D = ({ on, title, onClick, children }: { on?: boolean; title: string; onClick: () => void; children: React.ReactNode }) => (
    <button type="button" className={on ? 'on' : ''} title={title} onMouseDown={e => { e.preventDefault(); e.stopPropagation() }} onClick={onClick}>{children}</button>
  )
  const boy = d.baslik ? 'baslik' : d.boy
  return (
    <div className="arac-cubuk">
      <select value={d.tip} title={cev('Yazı tipi')} onChange={e => e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run()}>
        {YAZI_TIPI.map(([v, a]) => <option key={a} value={v}>{a}</option>)}
      </select>
      <select value={boy} title={cev('Boyut')} onChange={e => {
        const v = e.target.value
        if (v === 'baslik') c().unsetFontSize().setHeading({ level: 3 }).run()
        else if (v) c().setParagraph().setFontSize(v).run()
        else c().setParagraph().unsetFontSize().run()
      }}>{BOY.map(([v, a]) => <option key={a} value={v}>{a}</option>)}</select>
      <span className="ara" />
      <D on={d.b} title={cev('Kalın (Ctrl+B)')} onClick={() => c().toggleBold().run()}><b>B</b></D>
      <D on={d.i} title={cev('İtalik (Ctrl+I)')} onClick={() => c().toggleItalic().run()}><i>I</i></D>
      <D on={d.u} title={cev('Altı çizili (Ctrl+U)')} onClick={() => c().toggleUnderline().run()}><u>U</u></D>
      <D on={d.s} title={cev('Üstü çizili')} onClick={() => c().toggleStrike().run()}><s>S</s></D>
      <span className="acilir">
        <D title={cev('Yazı rengi')} onClick={() => setAcik(acik === 'renk' ? '' : 'renk')}><span style={{ borderBottom: `3px solid ${d.renk || '#0f2233'}` }}>A</span></D>
        {acik === 'renk' && <Palet renkler={RENKLER} sec={r => c().setColor(r).run()} temizle={() => c().unsetColor().run()} kapat={() => setAcik('')} />}
      </span>
      <span className="acilir">
        <D title={cev('Vurgu')} onClick={() => setAcik(acik === 'vurgu' ? '' : 'vurgu')}>🖍</D>
        {acik === 'vurgu' && <Palet renkler={VURGULAR} sec={r => c().setHighlight({ color: r }).run()} temizle={() => c().unsetHighlight().run()} kapat={() => setAcik('')} />}
      </span>
      <span className="ara" />
      <D on={d.ul} title={cev('Madde listesi')} onClick={() => c().toggleBulletList().run()}>•≡</D>
      <D on={d.ol} title={cev('Numaralı liste')} onClick={() => c().toggleOrderedList().run()}>1≡</D>
      <D title={cev('Girinti azalt')} onClick={() => c().liftListItem('listItem').run()}>⇤</D>
      <D title={cev('Girinti artır')} onClick={() => c().sinkListItem('listItem').run()}>⇥</D>
      <span className="acilir">
        <D title={cev('Hizala')} onClick={() => setAcik(acik === 'hiza' ? '' : 'hiza')}>≡</D>
        {acik === 'hiza' && <HizaMenu editor={editor} kapat={() => setAcik('')} />}
      </span>
      <span className="ara" />
      <D on={d.a} title={cev('Bağlantı')} onClick={() => {
        if (d.a) { c().unsetLink().run(); return }
        const url = prompt(cev('Bağlantı adresi'), 'https://')
        if (!url || url === 'https://') return
        if (!/^(https?:|mailto:)/i.test(url)) { hata(cev('Bağlantı http(s):// ya da mailto: ile başlamalı.')); return }
        if (editor.state.selection.empty) c().insertContent(`<a href="${url.replace(/"/g, '&quot;')}">${url.replace(/</g, '&lt;')}</a> `).run()
        else c().setLink({ href: url }).run()
      }}>🔗</D>
      <D title={cev('Resim ekle (yapıştırarak ya da sürükleyerek de olur)')} onClick={() => dosya.current?.click()}>🖼</D>
      <input ref={dosya} type="file" accept="image/*" hidden onChange={async e => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) try { c().setImage({ src: await resimOku(f), alt: f.name }).run() } catch (x) { hata((x as Error).message) }
      }} />
      <D on={d.tablo} title={d.tablo ? cev('Tabloyu sil') : cev('Tablo ekle')} onClick={() => d.tablo ? c().deleteTable().run()
        : c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>▦</D>
      {d.tablo && <>
        <D title={cev('Satır ekle')} onClick={() => c().addRowAfter().run()}>+↧</D>
        <D title={cev('Sütun ekle')} onClick={() => c().addColumnAfter().run()}>+↦</D>
        <D title={cev('Satırı sil')} onClick={() => c().deleteRow().run()}>−↧</D>
      </>}
      <D on={d.q} title={cev('Alıntı')} onClick={() => c().toggleBlockquote().run()}>❝</D>
      <D title={cev('Yatay çizgi')} onClick={() => c().setHorizontalRule().run()}>―</D>
      <span className="ara" />
      <D title={cev('Biçimi temizle')} onClick={() => c().unsetAllMarks().clearNodes().run()}>⌫</D>
      <D title={cev('Geri al (Ctrl+Z)')} onClick={() => c().undo().run()}><span style={{ opacity: d.geri ? 1 : .35 }}>↶</span></D>
      <D title={cev('Yinele (Ctrl+Y)')} onClick={() => c().redo().run()}><span style={{ opacity: d.ileri ? 1 : .35 }}>↷</span></D>
    </div>
  )
}

function HizaMenu({ editor, kapat }: { editor: Editor; kapat: () => void }) {
  const ref = useDisariTik(true, kapat)
  const sec = (h: string) => { editor.chain().focus().setTextAlign(h).run(); kapat() }
  return (
    <div className="renk-paleti hiza" ref={ref}>
      <button type="button" onClick={() => sec('left')}>{cev('⯇ Sola')}</button>
      <button type="button" onClick={() => sec('center')}>{cev('☰ Ortaya')}</button>
      <button type="button" onClick={() => sec('right')}>{cev('⯈ Sağa')}</button>
      <button type="button" onClick={() => sec('justify')}>{cev('▤ İki yana')}</button>
    </div>
  )
}

export function ZenginEditor({ deger, degis, hata, odak }: { deger: string; degis: (html: string) => void; hata: (m: string) => void; odak?: boolean }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ['mailto'] }, heading: { levels: [2, 3] } }),
      TextStyleKit, Highlight.configure({ multicolor: true }),
      Image.configure({ allowBase64: true, inline: true }),
      TableKit.configure({ table: { resizable: false } }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
    ],
    content: deger,
    autofocus: odak ? 'start' : false,
    editorProps: {
      attributes: { class: 'duzenleyici', spellcheck: 'true' },
      // Yapıştırılan / sürüklenen resim dosyalarını gövdeye göm
      handlePaste: (_v, e) => resimDosyalari(e.clipboardData?.files),
      handleDrop: (_v, e) => resimDosyalari((e as DragEvent).dataTransfer?.files),
    },
    onUpdate: ({ editor: e }) => degis(e.getHTML()),
  })
  function resimDosyalari(liste?: FileList | null) {
    const resimler = Array.from(liste || []).filter(f => f.type.startsWith('image/'))
    if (!resimler.length || !editor) return false
    resimler.forEach(async f => {
      try { editor.chain().focus().setImage({ src: await resimOku(f), alt: f.name }).run() } catch (x) { hata((x as Error).message) }
    })
    return true
  }
  // Dışarıdan gelen içerik değişimi (ör. yanıt şablonu yüklendi)
  useEffect(() => {
    if (editor && deger !== editor.getHTML()) editor.commands.setContent(deger, { emitUpdate: false })
  }, [deger, editor])
  if (!editor) return null
  return (
    <div className="editor-kap">
      <AracCubugu editor={editor} hata={hata} />
      <EditorContent editor={editor} />
    </div>
  )
}
