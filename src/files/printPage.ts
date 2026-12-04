import { Capacitor, registerPlugin } from '@capacitor/core'

/**
 * Prints the current page (review sheet, Phase 3, 2026-12-04). Browser:
 * the browser's print dialog (print to paper or PDF). Android app: the
 * WebView ignores window.print(), so this app's own plugin opens Android's
 * print service (PagePrintPlugin.java). In both, the print styles in
 * index.css keep only the element marked data-print-only.
 */

interface PagePrintApi {
  print(options: { name: string }): Promise<void>
}

const PagePrint = registerPlugin<PagePrintApi>('PagePrint')

export async function printPage(name: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await PagePrint.print({ name })
    return
  }
  window.print()
}
