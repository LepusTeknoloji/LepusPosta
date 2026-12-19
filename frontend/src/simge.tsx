// Sade çizgi simgeler (24×24, currentColor).
const YOL = {
  yanitla: <><path d="M10 8 4 13l6 5" /><path d="M4 13h10a6 6 0 0 1 6 6" /></>,
  sil: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  arsiv: <><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v12h14V8M10 12h4" /></>,
  zarf: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  zarfacik: <><path d="M3 10v9h18v-9l-9-6z" /><path d="m3 10 9 6 9-6" /></>,
  klasor: <path d="M3 6h6l2 2h10v11H3z" />,
  etiket: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.3" /></>,
  spam: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="m9 9 6 6M15 9l-6 6" /></>,
  diger: <><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>,
  yenile: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" />,
  ek: <path d="m20 12-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8" />,
  takvim: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  gorev: <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="m8 12 3 3 5-6" /></>,
  rehber: <><rect x="4" y="3" width="16" height="18" rx="2" /><circle cx="12" cy="10" r="3" /><path d="M7.5 18a4.5 4.5 0 0 1 9 0" /></>,
  ajan: <><rect x="4" y="8" width="16" height="12" rx="3" /><path d="M12 8V4M9 14h.01M15 14h.01M2 13v3M22 13v3" /><circle cx="12" cy="3.5" r="1" /></>,
  kalem: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
}
export type SimgeAd = keyof typeof YOL

export function Simge({ ad, boy = 18, className }: { ad: SimgeAd; boy?: number; className?: string }) {
  return (
    <svg className={className} width={boy} height={boy} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{YOL[ad]}</svg>
  )
}
