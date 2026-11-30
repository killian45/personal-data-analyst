// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { badgingProblems, signatureProblems } from './checkReleaseApk.node.ts'

const verified = (subject: string) => `Verifies
Verified using v1 scheme (JAR signing): false
Verified using v2 scheme (APK Signature Scheme v2): true
Verified using v3 scheme (APK Signature Scheme v3): true
Number of signers: 1
Signer #1 certificate DN: ${subject}
Signer #1 certificate SHA-256 digest: 00ff
`

describe('release APK check (sharing plan S7)', () => {
  it('accepts the release key', () => {
    expect(signatureProblems(verified('CN=Personal Data Analyst'))).toEqual([])
  })

  it('refuses the debug key, another certificate, or an unverified signature', () => {
    expect(signatureProblems(verified('C=US, O=Android, CN=Android Debug'))).toEqual(['signed with the debug key, not the release key'])
    expect(signatureProblems(verified('CN=Someone Else'))).toEqual(['unexpected certificate "CN=Someone Else" (expected "CN=Personal Data Analyst")'])
    expect(signatureProblems('DOES NOT VERIFY\nERROR: missing META-INF')).toEqual([
      'the signature does not verify',
      'no signing certificate found',
      'APK Signature Scheme v2 missing',
    ])
  })

  it('refuses a debuggable app or another application id', () => {
    expect(badgingProblems("package: name='com.personaldataanalyst.app' versionCode='1'\nlaunchable-activity: x")).toEqual([])
    expect(badgingProblems("package: name='com.personaldataanalyst.app'\napplication-debuggable")).toEqual(['the app is debuggable'])
    expect(badgingProblems("package: name='com.example.other'")).toEqual(['unexpected application id'])
  })
})
