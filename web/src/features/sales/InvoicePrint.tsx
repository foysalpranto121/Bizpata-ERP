import type { PrintableInvoice, Settings } from '@/api/types'
import { useI18n } from '@/i18n/context'
import { addPoisha, comparePoisha } from '@/i18n/format'

/**
 * One invoice on paper (FR-SAL-10). The ticks decide what shows: item code, description,
 * batch numbers (FR-SAL-01), the company header and the footer.
 */
export function InvoicePrint({ invoice, settings }: { invoice: PrintableInvoice; settings: Settings | undefined }) {
  const { t, tk, fmt } = useI18n()
  const { ticks } = invoice
  const left = comparePoisha(invoice.total, invoice.advancePaid) > 0 ? addPoisha(invoice.total, `-${invoice.advancePaid}`) : '0'
  const cell = 'border-b border-[#ccc] px-1.5 py-1 align-top'
  return (
    <article className="print-page mx-auto max-w-[760px] p-6 font-sans text-[11px] leading-snug text-black">
      {ticks.header && settings && (
        <header className="mb-3 border-b-2 border-black pb-2 text-center">
          <p className="text-[16px] font-bold">{settings.companyName}</p>
          <p>{settings.companyAddress}</p>
        </header>
      )}
      <div className="mb-3 flex justify-between gap-6">
        <div>
          <p className="text-[13px] font-bold">{t('print.invoice')} {invoice.number}</p>
          <p>{t('f.date')}: {fmt.date(invoice.date)}</p>
          <p>{tk(`enum.terms.${invoice.terms}`)} · {tk(`enum.courier.${invoice.courier}`)}</p>
          {invoice.printCount > 1 && <p className="font-bold">{t('print.copy', { n: fmt.digits(invoice.printCount) })}</p>}
        </div>
        <div className="text-right">
          <p className="font-bold">{invoice.customer.name}</p>
          <p>{invoice.customer.phone}</p>
          <p>{invoice.customerAddress}</p>
          <p>{invoice.customer.district}</p>
        </div>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-left">
            <th className={cell}>#</th>
            {ticks.code && <th className={cell}>{t('f.code')}</th>}
            <th className={cell}>{ticks.description ? t('print.description') : t('f.item')}</th>
            {ticks.batch && <th className={cell}>{t('print.batch')}</th>}
            <th className={`${cell} text-right`}>{t('order.packets')}</th>
            <th className={`${cell} text-right`}>{t('f.price')}</th>
            <th className={`${cell} text-right`}>{t('f.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((l, i) => (
            <tr key={l.id}>
              <td className={cell}>{fmt.digits(i + 1)}</td>
              {ticks.code && <td className={cell}>{l.item.code}</td>}
              <td className={cell}>
                {l.item.name} {fmt.packSize(l.item.packSize)}
                {ticks.description && <span className="block text-[10px]">{l.item.crop}</span>}
              </td>
              {ticks.batch && <td className={cell}>{l.batches.map((b) => `${b.number} (${b.lotNo}) ×${b.qty}`).join(', ') || '—'}</td>}
              <td className={`${cell} text-right`}>{fmt.number(l.qty)}</td>
              <td className={`${cell} text-right`}>{fmt.money(l.price)}</td>
              <td className={`${cell} text-right`}>{fmt.money(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-2 ml-auto grid w-80 grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
        <dt>{t('f.total')}</dt>
        <dd className="text-right font-bold">{fmt.money(invoice.total)}</dd>
        <dt>{t('order.advancePaid')}</dt>
        <dd className="text-right">{fmt.money(invoice.advancePaid)}</dd>
        <dt className="font-bold">{t('print.collect')}</dt>
        <dd className="text-right font-bold">{fmt.money(left)}</dd>
        {Number(invoice.balanceDue) > 0 && (
          <>
            <dt>{t('print.balance')}</dt>
            <dd className="text-right">{fmt.money(invoice.balanceDue)}</dd>
          </>
        )}
      </dl>
      {invoice.note && <p className="mt-2">{t('f.note')}: {invoice.note}</p>}
      {ticks.footer && settings && <footer className="mt-4 border-t border-black pt-2 text-center">{settings.invoiceFooter}</footer>}
    </article>
  )
}

/** A cover sheet between groups when a print run is split by customer type or area (FR-ONE-05). */
export function GroupCover({ name, count }: { name: string; count: number }) {
  const { t, fmt } = useI18n()
  return (
    <section className="print-page grid min-h-[40vh] place-items-center p-6 text-center text-black">
      <div>
        <p className="text-[22px] font-bold">{name}</p>
        <p className="text-[13px]">{t('print.groupCount', { count: fmt.number(count) })}</p>
      </div>
    </section>
  )
}
