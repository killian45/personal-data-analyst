import { messages } from '../i18n'
import { isAppleMobile } from '../platform/appleMobile'

/**
 * How to install the web version (sharing plan S6): computer, Android,
 * iPhone with its limits. Shown in the web version only.
 */
/** The public project's latest Android release (APK and its .sha256), docs/ANDROID_INSTALL.md. */
export const ANDROID_RELEASES_URL = 'https://github.com/killian45/personal-data-analyst/releases/latest'

export function InstallPanel() {
  const t = messages().install
  const apple = isAppleMobile()
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h3 className="text-lg font-semibold">{t.title}</h3>
      <p className="mt-1 text-sm text-slate-500">{t.intro}</p>
      {apple && <p role="note" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t.iphoneLimits}</p>}
      <dl className="mt-4 space-y-3 text-sm">
        <div>
          <dt className="font-medium">{t.iphone}</dt>
          <dd className="text-slate-600">{t.iphoneText}</dd>
          {!apple && <dd className="mt-1 text-xs text-slate-500">{t.iphoneLimits}</dd>}
        </div>
        <div>
          <dt className="font-medium">{t.android}</dt>
          <dd className="text-slate-600">{t.androidText}</dd>
          <dd className="mt-1">
            <a
              href={ANDROID_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-blue-700 underline hover:no-underline"
            >
              {t.androidLink}
            </a>
          </dd>
        </div>
        <div>
          <dt className="font-medium">{t.computer}</dt>
          <dd className="text-slate-600">{t.computerText}</dd>
        </div>
      </dl>
    </section>
  )
}
