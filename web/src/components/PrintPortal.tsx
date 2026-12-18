import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Puts printable pages straight under <body>. On paper only these pages appear: the app,
 * its watermark and any open dialog are hidden by the print rules in index.css.
 */
export function PrintPortal({ children }: { children: ReactNode }) {
  return createPortal(<div className="print-only">{children}</div>, document.body)
}
