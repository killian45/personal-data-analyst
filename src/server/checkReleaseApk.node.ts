// Checks the signed public Android app before it is shared (sharing plan
// S7): signed with the release key (not the debug key), certificate
// without personal names, not debuggable, and its web files built
// without a server and without the owner's words.
//
//   node src/server/checkReleaseApk.node.ts <apk> <Android build-tools folder>
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

import { checkPublicBuild } from './checkPublicBuild.node.ts'
import { personalPatterns, scanForPersonalInformation } from './publicCopy.node.ts'

export const RELEASE_CERTIFICATE = 'CN=Personal Data Analyst'

/** Problems in the output of "apksigner verify --print-certs --verbose". */
export function signatureProblems(apksignerOutput: string): string[] {
  const problems: string[] = []
  if (!/^Verifies$/m.test(apksignerOutput)) problems.push('the signature does not verify')
  const subjects = [...apksignerOutput.matchAll(/certificate DN: (.+)$/gm)].map((match) => match[1].trim())
  if (subjects.length === 0) problems.push('no signing certificate found')
  for (const subject of subjects) {
    if (/Android Debug/i.test(subject)) problems.push('signed with the debug key, not the release key')
    else if (subject !== RELEASE_CERTIFICATE) problems.push(`unexpected certificate "${subject}" (expected "${RELEASE_CERTIFICATE}")`)
  }
  if (!/v2 scheme \(APK Signature Scheme v2\): true/.test(apksignerOutput)) problems.push('APK Signature Scheme v2 missing')
  return problems
}

/** Problems in the output of "aapt2 dump badging". */
export function badgingProblems(badging: string): string[] {
  const problems: string[] = []
  if (!/package: name='com\.personaldataanalyst\.app'/.test(badging)) problems.push('unexpected application id')
  if (/application-debuggable/.test(badging)) problems.push('the app is debuggable')
  return problems
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

export function checkReleaseApk(apk: string, buildTools: string): string[] {
  const problems = [
    ...signatureProblems(execFileSync(join(buildTools, 'apksigner'), ['verify', '--print-certs', '--verbose', apk], { encoding: 'utf8' })),
    ...badgingProblems(execFileSync(join(buildTools, 'aapt2'), ['dump', 'badging', apk], { encoding: 'utf8' })),
  ]
  const unpacked = mkdtempSync(join(tmpdir(), 'pda-apk-'))
  try {
    execFileSync('unzip', ['-q', apk, 'assets/public/*', '-d', unpacked])
    const web = join(unpacked, 'assets', 'public')
    problems.push(...checkPublicBuild(web, 'android').map((problem) => `web files: ${problem}`))
    // Only the owner's own words: minified code can contain generic look-alikes.
    const ownerOnly = personalPatterns().filter((pattern) => pattern.name.startsWith('owner word'))
    const files = filesUnder(web).map((path) => relative(web, path))
    problems.push(...scanForPersonalInformation(web, files, ownerOnly).map((found) => `web files: ${found}`))
  } finally {
    rmSync(unpacked, { recursive: true, force: true })
  }
  return problems
}

if (process.argv[1]?.endsWith('checkReleaseApk.node.ts')) {
  const [apk, buildTools] = process.argv.slice(2)
  if (!apk || !buildTools) {
    console.error('Usage: node src/server/checkReleaseApk.node.ts <apk> <Android build-tools folder>')
    process.exit(2)
  }
  const problems = checkReleaseApk(apk, buildTools)
  if (problems.length > 0) {
    for (const problem of problems) console.error(`PROBLEM: ${problem}`)
    console.error('The APK is NOT ready to share.')
    process.exit(1)
  }
  console.log('APK: signed with the release key, not debuggable, web files without a server or personal words.')
}
