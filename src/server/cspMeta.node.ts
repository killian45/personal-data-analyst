/**
 * The security policy (Content-Security-Policy) written into index.html
 * (security review 2026-11-12, finding 4). The website already sends it
 * as a header (public/_headers); the owner's computer app (vite preview)
 * sends no headers, so every web build also carries it as a <meta> tag,
 * built from the same public/_headers line: one source, no drift.
 *
 * - "frame-ancestors" is left out of the tag: browsers ignore it there
 *   (the website's header still sends it).
 * - Android: the tag is REMOVED from the copy inside the app
 *   ("capacitor:copy:after" in package.json runs "strip" below). On
 *   Android system browsers without document-start scripts, Capacitor
 *   inserts its bridge as an inline <script> into the page, which this
 *   policy would block (blank app). The app only loads its own bundled
 *   files there.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

import { readPublicHeaders } from './headers.node.ts'

export const ANDROID_INDEX = 'android/app/src/main/assets/public/index.html'

const META = /[ \t]*<meta http-equiv="Content-Security-Policy" content="[^"]*"\s*\/?>\n?/g

/** The policy for the tag: the header's, without directives a tag cannot use. */
export function cspForMeta(headerPolicy: string): string {
  return headerPolicy
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) => directive !== '' && !/^(frame-ancestors|report-uri|report-to|sandbox)\b/.test(directive))
    .join('; ')
}

export function readMetaPolicy(): string {
  const policy = readPublicHeaders()['Content-Security-Policy']
  if (!policy) throw new Error('public/_headers has no Content-Security-Policy line.')
  return cspForMeta(policy)
}

/** Adds the policy tag right after the charset line (before any script). */
export function addCspMeta(html: string, policy: string): string {
  const charset = /<meta charset="[^"]*"\s*\/?>\n?/i.exec(html)
  if (!charset) throw new Error('index.html has no <meta charset> line to put the security policy after.')
  const escaped = policy.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  const end = charset.index + charset[0].length
  return `${html.slice(0, end)}    <meta http-equiv="Content-Security-Policy" content="${escaped}" />\n${html.slice(end)}`
}

/** Removes the policy tag (Android copy). */
export function stripCspMeta(html: string): string {
  return html.replace(META, '')
}

export function hasCspMeta(html: string): boolean {
  return new RegExp(META.source).test(html)
}

if (process.argv[1]?.endsWith('cspMeta.node.ts') && process.argv[2] === 'strip') {
  const path = process.argv[3] ?? ANDROID_INDEX
  if (!existsSync(path)) {
    console.error(`${path} not found: nothing copied into Android?`)
    process.exit(1)
  }
  writeFileSync(path, stripCspMeta(readFileSync(path, 'utf8')))
  console.log(`Security policy tag removed from ${path} (Android: see src/server/cspMeta.node.ts).`)
}
