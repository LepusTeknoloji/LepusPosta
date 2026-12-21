import type { Dil } from './dil'

export function DilSecici({ secili, sec }: { secili: Dil; sec: (d: Dil) => void }) {
  return (
    <span className="dil-secici" role="group" aria-label="Dil / Language">
      {([['tr', 'Türkçe'], ['en', 'English']] as [Dil, string][]).map(([d, ad]) =>
        <button type="button" key={d} lang={d} className={d === secili ? 'secili' : ''} aria-pressed={d === secili} onClick={() => sec(d)}>{ad}</button>)}
    </span>
  )
}
