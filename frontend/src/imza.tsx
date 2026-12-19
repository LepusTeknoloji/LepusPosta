// AGPL-3.0 §7(b) ek şartı gereği kaldırılamaz atıf (bkz. NOTICE).
export const KAYNAK_KODU = 'https://github.com/LepusTeknoloji/LepusPosta'

export function PoweredBy({ koyu }: { koyu?: boolean }) {
  return (
    <p className={'powered-by' + (koyu ? ' koyu' : '')}>
      Powered by <a href="https://lepusteknoloji.com" target="_blank" rel="noopener">Lepus Posta · lepusteknoloji.com</a>
    </p>
  )
}
