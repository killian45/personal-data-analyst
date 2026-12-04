import { useEffect, useId, useRef, useState } from 'react'

import type { CreateEntryInput } from '../database/entries'
import { hasOverlappingSleep, type ManualSleepInput } from '../database/sleepSessions'
import type { Habit } from '../database/types'
import { getLanguage, LANGUAGE_NAMES, LANGUAGES, messages, messagesFor } from '../i18n'
import { combineDateAndTime, invalidDateTimeMessage, splitLocalDateTime } from '../logging/dateTimeInput'
import { getDeviceTimezone, utcToLocalDateTime } from '../time/time'
import { useSmallScreen } from './layout/useSmallScreen'
import {
  cancelListening,
  checkMicrophonePermission,
  downloadSpeechLanguage,
  getSpeechStatus,
  listen,
  requestMicrophonePermission,
  stopListening,
} from '../voice/speechPlugin'
import { speechErrorCode, speechHints } from '../voice/speechResult'
import { endsWithStopPhrase, handsFreeOn, readVoiceAnswer, saveHandsFree, withoutStopPhrase } from '../voice/handsFree'
import { speak, stopSpeaking } from '../voice/speechOutput'
import { noteText, spokenRecap } from '../voice/voiceRecap'
import { SLEEP_BED_ALIAS_KEY, SLEEP_WAKE_ALIAS_KEY, type VoiceLanguage } from '../voice/parseVoiceLog'
import { buildSleepInput, LONG_SLEEP_MS } from '../sleep/buildSleepInput'
import { formatDuration } from '../stopwatch/duration'
import { loadVoiceAliases, parseAliasInput, saveHabitAliases, type VoiceAliases } from '../voice/voiceAliases'
import { saveVoiceLanguage, savedVoiceLanguage, voiceLanguage } from '../voice/voiceLanguage'
import {
  buildVoiceEntries,
  buildVoiceSleep,
  isLaterThanNow,
  startReview,
  type ReviewRow,
  type SleepRow,
  type VoiceReview,
} from '../voice/voiceReview'

import { DateTime24Field } from './DateTime24Field'

/**
 * Voice logging (docs/VOICE_LOGGING_PLAN.md, step 3). Android app only;
 * App shows it when the "voice" feature is on.
 *
 * Tap the microphone → speak → check screen → Save. Nothing is saved
 * before the user confirms; all entries are saved together or none.
 */

type Blocked = 'permission' | 'onDevice' | 'packMissing' | 'packInProgress' | 'unsupported'

type Phase =
  | { kind: 'idle' }
  | { kind: 'preparing' }
  | { kind: 'listening'; partial: string; processing: boolean }
  | { kind: 'review'; review: VoiceReview }
  | { kind: 'blocked'; reason: Blocked }

interface VoiceLogPanelProps {
  /** Active habits. */
  habits: Habit[]
  /**
   * Increases each time the "Log by voice" shortcut is used: recording
   * starts (when nothing else is in progress).
   */
  startRequest?: number
  /**
   * "Show the voice button" (per device, default on). When false, nothing
   * is shown while idle; the shortcut still records and the panel appears
   * for the recording and the check screen.
   */
  showButton?: boolean
  /** Saves all entries and nights in one transaction. Rejects with an Error. */
  onSave: (inputs: CreateEntryInput[], nights: ManualSleepInput[]) => Promise<unknown>
}

const BUTTON = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50'
const PRIMARY = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50'

export function VoiceLogPanel({ habits, startRequest = 0, showButton = true, onSave }: VoiceLogPanelProps) {
  const t = messages().voice
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [message, setMessage] = useState<{ tone: 'error' | 'info' | 'success'; text: string } | null>(null)
  const [reviewCount, setReviewCount] = useState(0)
  const [language, setLanguage] = useState<VoiceLanguage>(voiceLanguage)
  const [chosenLanguage, setChosenLanguage] = useState<VoiceLanguage | null>(savedVoiceLanguage)
  const [aliases, setAliases] = useState<VoiceAliases>({})
  const [handsFree, setHandsFree] = useState(handsFreeOn)
  // Phones: a compact row (button + "Voice options"); the options open on demand.
  const small = useSmallScreen()
  const [optionsOpen, setOptionsOpen] = useState(false)
  const optionsId = useId()
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    loadVoiceAliases()
      .then((loaded) => {
        if (mounted.current) setAliases(loaded)
      })
      .catch((caught: unknown) => console.error('Could not read the other names:', caught))
    return () => {
      mounted.current = false
    }
  }, [])

  /** Hands-free: says a short text (in the speech language); failures are ignored. */
  function say(text: string) {
    if (handsFree) void speak(text, language).catch(() => undefined)
  }

  function chooseLanguage(value: string) {
    const chosen = (LANGUAGES as readonly string[]).includes(value) ? (value as VoiceLanguage) : null
    saveVoiceLanguage(chosen)
    setChosenLanguage(chosen)
    setLanguage(chosen ?? getLanguage())
  }

  async function record() {
    setMessage(null)
    setPhase({ kind: 'preparing' })
    try {
      const status = await getSpeechStatus(language)
      if (!status.onDevice) return setPhase({ kind: 'blocked', reason: 'onDevice' })
      if (status.language === 'downloadable') return setPhase({ kind: 'blocked', reason: 'packMissing' })
      if (status.language === 'downloading') return setPhase({ kind: 'blocked', reason: 'packInProgress' })
      if (status.language === 'unsupported') return setPhase({ kind: 'blocked', reason: 'unsupported' })

      let permission = await checkMicrophonePermission()
      if (permission !== 'granted') permission = await requestMicrophonePermission()
      if (permission !== 'granted') return setPhase({ kind: 'blocked', reason: 'permission' })

      setPhase({ kind: 'listening', partial: '', processing: false })
      let stopAsked = false
      const result = await listen(language, {
        hints: speechHints(habits, aliases),
        onPartial: (partial) => {
          // Hands-free: "that's all" ends the recording like "Done speaking".
          if (handsFree && !stopAsked && endsWithStopPhrase(partial, language)) {
            stopAsked = true
            void stopListening()
          }
          setPhase((current) => (current.kind === 'listening' ? { ...current, partial } : current))
        },
        onState: (state) =>
          setPhase((current) => (current.kind === 'listening' ? { ...current, processing: state === 'processing' } : current)),
      })
      if (!mounted.current) return
      const text = withoutStopPhrase(result.text, language)
      // Only "that's all" was said: handled like silence (below).
      if (text.trim() === '') throw { code: 'noMatch' }
      setReviewCount((count) => count + 1)
      setPhase({ kind: 'review', review: startReview(text, habits, language, new Date(), getDeviceTimezone(), aliases) })
    } catch (caught) {
      if (!mounted.current) return
      const code = speechErrorCode(caught)
      if (code === 'cancelled') return setPhase({ kind: 'idle' })
      if (code === 'permission') return setPhase({ kind: 'blocked', reason: 'permission' })
      if (code === 'onDeviceUnavailable') return setPhase({ kind: 'blocked', reason: 'onDevice' })
      if (code === 'languageUnavailable') return setPhase({ kind: 'blocked', reason: 'packMissing' })
      if (code === 'languageNotSupported') return setPhase({ kind: 'blocked', reason: 'unsupported' })
      setPhase({ kind: 'idle' })
      const key = code === 'noSpeech' || code === 'noMatch' ? 'noSpeech' : code === 'busy' ? 'busy' : 'failed'
      setMessage({ tone: 'error', text: t.errors[key] })
      say(messagesFor(language).voice.errors[key])
    }
  }

  async function getPack() {
    try {
      await downloadSpeechLanguage(language)
      setPhase({ kind: 'idle' })
      setMessage({ tone: 'info', text: t.errors.packStarted })
    } catch {
      setMessage({ tone: 'error', text: t.errors.packFailed })
    }
  }

  // The "Log by voice" shortcut: record at once, unless a recording or a
  // check screen is already open.
  const startState = useRef({ handled: 0, record, phase })
  useEffect(() => {
    startState.current.record = record
    startState.current.phase = phase
  })
  useEffect(() => {
    const state = startState.current
    if (startRequest === 0 || startRequest === state.handled) return
    state.handled = startRequest
    if (state.phase.kind === 'idle' || state.phase.kind === 'blocked') void state.record()
  }, [startRequest])

  const blockedText: Record<Blocked, string> = {
    permission: t.errors.permission,
    onDevice: t.errors.onDevice,
    packMissing: t.errors.packMissing,
    packInProgress: t.errors.packInProgress,
    unsupported: t.errors.unsupported,
  }

  const idleLike = phase.kind === 'idle' || phase.kind === 'preparing' || phase.kind === 'blocked'

  const messageBox = message && (
    <p
      role={message.tone === 'error' ? 'alert' : 'status'}
      className={`mt-3 rounded-lg p-3 text-sm ${
        message.tone === 'error' ? 'bg-red-50 text-red-700' : message.tone === 'success' ? 'bg-green-50 text-green-700' : 'bg-slate-50 text-slate-700'
      }`}
    >
      {message.text}
    </p>
  )

  const blockedBox = phase.kind === 'blocked' && (
    <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
      <p>{blockedText[phase.reason]}</p>
      {phase.reason === 'packMissing' && (
        <button type="button" className={`${BUTTON} mt-2 bg-white`} onClick={() => void getPack()}>
          {t.errors.getPack}
        </button>
      )}
      {!showButton && (
        <button type="button" className={`${BUTTON} mt-2 ml-2 bg-white`} onClick={() => setPhase({ kind: 'idle' })}>
          {t.close}
        </button>
      )}
    </div>
  )

  // Button hidden on this device: nothing while idle (only a last message,
  // e.g. "3 entries saved"); a shortcut recording shows the panel.
  if (!showButton && idleLike) {
    if (phase.kind === 'idle' && !message) return null
    return (
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label={t.button}>
        {phase.kind === 'preparing' && <p role="status" className="text-sm">{t.preparing}</p>}
        {blockedBox}
        {messageBox}
      </section>
    )
  }

  const options = (
    <>
      <p className="text-sm text-slate-500">{t.hint}</p>
      <p className="text-xs text-slate-500">{t.privacy}</p>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t.speechLanguage}</span>
        <select
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          value={chosenLanguage ?? ''}
          onChange={(event) => chooseLanguage(event.target.value)}
        >
          <option value="">{t.sameAsApp(LANGUAGE_NAMES[getLanguage()])}</option>
          {LANGUAGES.map((code) => (
            <option key={code} value={code}>
              {LANGUAGE_NAMES[code]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={handsFree}
          onChange={(event) => {
            saveHandsFree(event.target.checked)
            setHandsFree(event.target.checked)
          }}
        />
        <span>
          {t.handsFree.switchLabel}
          <span className="block text-xs text-slate-500">{t.handsFree.switchHelp}</span>
        </span>
      </label>
      <AliasEditor habits={habits} aliases={aliases} onSaved={setAliases} />
    </>
  )

  const recordButton = (
    <button type="button" className={PRIMARY} onClick={() => void record()} disabled={phase.kind === 'preparing'}>
      {phase.kind === 'preparing' ? t.preparing : t.button}
    </button>
  )

  return (
    <section
      className={`rounded-xl border border-slate-200 bg-white shadow-sm ${small ? 'mb-4 p-3' : 'mb-8 p-6'}`}
      aria-label={t.button}
    >
      {idleLike && !small && (
        <div className="space-y-3">
          {recordButton}
          {options}
          {blockedBox}
        </div>
      )}

      {idleLike && small && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {recordButton}
            <button
              type="button"
              className={BUTTON}
              aria-expanded={optionsOpen}
              aria-controls={optionsId}
              onClick={() => setOptionsOpen((open) => !open)}
            >
              {t.options}
            </button>
          </div>
          {optionsOpen && (
            <div id={optionsId} className="space-y-3">
              {options}
            </div>
          )}
          {blockedBox}
        </div>
      )}

      {phase.kind === 'listening' && (
        <div className="space-y-3">
          <p role="status" className="font-medium">
            {phase.processing ? t.processing : t.listening}
          </p>
          <p aria-live="polite" className="min-h-6 text-sm text-slate-600">
            {phase.partial}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} onClick={() => void stopListening()}>
              {t.stop}
            </button>
            <button type="button" className={BUTTON} onClick={() => void cancelListening()}>
              {t.cancel}
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'review' && (
        <ReviewForm
          key={reviewCount}
          review={phase.review}
          language={language}
          handsFree={handsFree}
          onCancel={(byVoice) => {
            setPhase({ kind: 'idle' })
            if (byVoice) say(messagesFor(language).voice.handsFree.cancelled)
          }}
          onRecordAgain={() => void record()}
          onSave={async (inputs, nights, ambiguousTime, byVoice) => {
            await onSave(inputs, nights)
            if (!mounted.current) return
            setPhase({ kind: 'idle' })
            const saved = t.saved(inputs.length + nights.length)
            setMessage({ tone: 'success', text: ambiguousTime ? `${saved} ${messages().entryLogger.timeTwice}` : saved })
            if (byVoice) say(messagesFor(language).voice.handsFree.saved)
          }}
        />
      )}

      {messageBox}
    </section>
  )
}

function ReviewForm({
  review,
  language,
  handsFree,
  onCancel,
  onRecordAgain,
  onSave,
}: {
  review: VoiceReview
  /** The speech language: the recap is read and answered in it. */
  language: VoiceLanguage
  handsFree: boolean
  /** byVoice: the user said "cancel". */
  onCancel: (byVoice: boolean) => void
  onRecordAgain: () => void
  /** byVoice: the user said "save". */
  onSave: (inputs: CreateEntryInput[], nights: ManualSleepInput[], ambiguousTime: boolean, byVoice: boolean) => Promise<void>
}) {
  const t = messages()
  const tv = t.voice
  const [timezone] = useState(getDeviceTimezone)
  const [rows, setRows] = useState<ReviewRow[]>(review.rows)
  const [nights, setNights] = useState<SleepRow[]>(review.sleep)
  const [useNow, setUseNow] = useState(review.localDateTime === null)
  // When the check screen opened (for the fields' first value and the "later than now" warning).
  const [openedAt] = useState(() => new Date())
  const [initialFields] = useState(() =>
    splitLocalDateTime(review.localDateTime ?? utcToLocalDateTime(openedAt.toISOString(), timezone)),
  )
  const [dateText, setDateText] = useState(initialFields.date)
  const [timeText, setTimeText] = useState(initialFields.time)
  const [startsAtTime, setStartsAtTime] = useState(review.startsAtTime)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const localDateTime = useNow ? null : combineDateAndTime(dateText, timeText)
  const timing = { localDateTime, startsAtTime: startsAtTime && !useNow }
  const later = !useNow && localDateTime !== null && isLaterThanNow(timing, timezone, openedAt)
  // The "sessions start/end" hint only concerns sessions said as a duration.
  const hasDurationSession = rows.some((row) => row.habit.type === 'stopwatch' && row.range === null)

  function updateRow(key: string, patch: RowPatch) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  /** Saves; returns null when saved, otherwise the problem (also shown on the screen). */
  async function save(byVoice = false): Promise<string | null> {
    if (saving) return tv.saving
    setError('')
    if (!useNow && localDateTime === null) {
      setError(invalidDateTimeMessage())
      return invalidDateTimeMessage()
    }
    const built =
      rows.length > 0 || nights.length === 0
        ? buildVoiceEntries(rows, timing, timezone, new Date())
        : { ok: true as const, inputs: [] as CreateEntryInput[], ambiguousTime: false }
    const builtSleep = buildVoiceSleep(nights, timezone)
    const errors = { ...(built.ok ? {} : built.rowErrors), ...(builtSleep.ok ? {} : builtSleep.rowErrors) }
    if (!built.ok || !builtSleep.ok) {
      setRowErrors(errors)
      if (!built.ok && built.error) setError(built.error)
      const named = Object.entries(errors).map(([key, message]) => {
        const name = rows.find((row) => row.key === key)?.habit.name ?? t.sleepLogger.title
        return `${name}: ${message}`
      })
      return [...named, ...(!built.ok && built.error ? [built.error] : [])][0] ?? tv.saveFailed
    }
    setRowErrors({})
    setSaving(true)
    try {
      await onSave(built.inputs, builtSleep.inputs, built.ambiguousTime || builtSleep.ambiguousTime, byVoice)
      return null
    } catch (caught) {
      const text = caught instanceof Error ? `${tv.saveFailed} ${caught.message}` : tv.saveFailed
      setError(text)
      setSaving(false)
      return text
    }
  }

  // ---- Hands-free: read the check aloud, then act on the spoken answer.
  const [talk, setTalk] = useState<'reading' | 'answering' | null>(null)
  const [voiceProblem, setVoiceProblem] = useState('')
  const talkRef = useRef<'reading' | 'answering' | null>(null)
  const conversation = useRef(0)
  const formMounted = useRef(true)
  // The latest screen state, for the recap and for saving from the conversation.
  const latest = useRef({ recap: '', save })
  const recap = spokenRecap(
    { rows, sleep: nights, notes: review.notes, localDateTime, today: utcToLocalDateTime(openedAt.toISOString(), timezone).slice(0, 10) },
    language,
  )
  useEffect(() => {
    latest.current = { recap, save }
  })

  function setTalking(value: 'reading' | 'answering' | null) {
    talkRef.current = value
    setTalk(value)
  }

  /** Stops reading and listening for an answer (the buttons still work). */
  function stopTalking() {
    conversation.current += 1
    if (talkRef.current === 'reading') void stopSpeaking().catch(() => undefined)
    if (talkRef.current === 'answering') void cancelListening().catch(() => undefined)
    setTalking(null)
  }

  async function converse() {
    stopTalking()
    const id = conversation.current
    const alive = () => conversation.current === id && formMounted.current
    const th = messagesFor(language).voice.handsFree
    setVoiceProblem('')
    let text = latest.current.recap
    let misses = 0
    for (let turn = 0; turn < 8; turn += 1) {
      setTalking('reading')
      let completed: boolean
      try {
        completed = await speak(text, language)
      } catch (caught) {
        if (!alive()) return
        setTalking(null)
        setVoiceProblem(speechErrorCode(caught) === 'noOfflineVoice' ? tv.handsFree.noVoice : tv.handsFree.voiceFailed)
        return
      }
      if (!alive()) return
      if (!completed) return setTalking(null)

      setTalking('answering')
      let heard = ''
      try {
        heard = (await listen(language, { continuous: false })).text
      } catch (caught) {
        if (!alive() || speechErrorCode(caught) === 'cancelled') return
      }
      if (!alive()) return
      const answer = readVoiceAnswer(heard, language)
      if (answer === null) {
        misses += 1
        if (misses >= 2) {
          setTalking('reading')
          await speak(th.notHeard, language).catch(() => false)
          if (alive()) setTalking(null)
          return
        }
        text = th.question
        continue
      }
      misses = 0
      if (answer === 'repeat') {
        text = latest.current.recap
        continue
      }
      setTalking(null)
      if (answer === 'cancel') return onCancel(true)
      if (answer === 'again') return onRecordAgain()
      const problem = await latest.current.save(true)
      if (problem === null || !alive()) return
      text = th.cannotSave(problem)
    }
    if (alive()) setTalking(null)
  }

  // Read the check aloud as soon as it opens (hands-free).
  useEffect(() => {
    formMounted.current = true
    if (handsFree) void converse()
    return () => {
      formMounted.current = false
      stopTalking()
    }
    // Once, when the check screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{tv.checkTitle}</h2>
        <p className="mt-1 text-sm text-slate-600">{tv.heard(review.transcript)}</p>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-slate-600">{tv.when}</p>
        {useNow ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{tv.now}</span>
            <button type="button" className={BUTTON} onClick={() => setUseNow(false)}>
              {tv.setTime}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <DateTime24Field
              id="voice-when"
              label={tv.when}
              date={dateText}
              time={timeText}
              onDateChange={(value) => {
                setDateText(value)
                setStartsAtTime(true)
              }}
              onTimeChange={(value) => {
                setTimeText(value)
                setStartsAtTime(true)
              }}
            />
            <button type="button" className="text-sm font-medium text-slate-600 hover:underline" onClick={() => setUseNow(true)}>
              {tv.useNow}
            </button>
            {later && <p className="text-sm text-amber-700">{tv.laterThanNow}</p>}
          </div>
        )}
        {hasDurationSession && (
          <p className="text-xs text-slate-500">
            {useNow ? tv.sessionEndsNow : timing.startsAtTime ? tv.sessionStarts : tv.sessionEnds}
          </p>
        )}
      </div>

      {nights.map((night) => (
        <SleepRowEditor
          key={night.key}
          row={night}
          timezone={timezone}
          error={rowErrors[night.key]}
          onChange={(patch) => setNights((current) => current.map((n) => (n.key === night.key ? { ...n, ...patch } : n)))}
          onRemove={() => setNights((current) => current.filter((n) => n.key !== night.key))}
        />
      ))}

      {rows.length === 0 && nights.length === 0 ? (
        <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{tv.nothingFound}</p>
      ) : rows.length === 0 ? null : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.key} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-24 font-medium">{row.habit.name}</span>
                <RowInput row={row} onChange={(patch) => updateRow(row.key, patch)} />
                <button
                  type="button"
                  className="ml-auto text-sm font-medium text-red-700 hover:underline"
                  onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
                  aria-label={tv.removeRow(row.habit.name)}
                >
                  {tv.remove}
                </button>
              </div>
              {/* Next to the value it is about, above the comment. */}
              {row.flag && !rowErrors[row.key] && (
                <p className="mt-1 text-xs text-amber-700">{row.flag === 'missingValue' ? tv.missingValue : tv.unclearValue}</p>
              )}
              {rowErrors[row.key] && (
                <p role="alert" className="mt-1 text-xs text-red-700">
                  {rowErrors[row.key]}
                </p>
              )}
              {/* Always shown, with a visible label: the reason said after "because" goes here. */}
              <label className="mt-2 block text-xs font-medium text-slate-600">
                {tv.commentFor(row.habit.name)}
                <input
                  type="text"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
                  value={row.comment}
                  onChange={(event) => updateRow(row.key, { comment: event.target.value })}
                />
              </label>
            </li>
          ))}
        </ul>
      )}

      {review.notes.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          <p className="font-medium">{tv.notesTitle}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {review.notes.map((note, index) => (
              <li key={index}>{noteText(note)}</li>
            ))}
          </ul>
        </div>
      )}

      {talk === 'answering' && (
        <p aria-live="polite" className="text-sm text-slate-600">
          {tv.handsFree.answering}
        </p>
      )}
      {voiceProblem && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{voiceProblem}</p>}

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={PRIMARY}
          onClick={() => {
            stopTalking()
            void save()
          }}
          disabled={saving || rows.length + nights.length === 0}
        >
          {saving ? tv.saving : tv.save(rows.length + nights.length)}
        </button>
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            stopTalking()
            onRecordAgain()
          }}
          disabled={saving}
        >
          {tv.recordAgain}
        </button>
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            stopTalking()
            onCancel(false)
          }}
          disabled={saving}
        >
          {tv.cancel}
        </button>
        {handsFree && (
          <button type="button" className={BUTTON} onClick={() => (talk ? stopTalking() : void converse())} disabled={saving}>
            {talk ? tv.handsFree.stopReading : tv.handsFree.readAgain}
          </button>
        )}
      </div>
    </div>
  )
}

type RowPatch = Partial<Pick<ReviewRow, 'raw' | 'range' | 'comment'>>

/**
 * A night said by voice: the "Log sleep" form's bedtime and wake time
 * (editable), the time in bed, and a warning when a saved night overlaps.
 */
function SleepRowEditor({
  row,
  timezone,
  error,
  onChange,
  onRemove,
}: {
  row: SleepRow
  timezone: string
  error: string | undefined
  onChange: (patch: Partial<SleepRow>) => void
  onRemove: () => void
}) {
  const t = messages()
  const tv = t.voice
  let built: { startUtc: string; endUtc: string; durationMs: number } | null = null
  try {
    const result = buildSleepInput({ ...row, timezone })
    built = { startUtc: result.input.startUtc, endUtc: result.input.endUtc, durationMs: result.durationMs }
  } catch {
    built = null
  }
  const startUtc = built?.startUtc ?? null
  const endUtc = built?.endUtc ?? null
  const [overlap, setOverlap] = useState<{ key: string; found: boolean } | null>(null)
  const rangeKey = startUtc && endUtc ? `${startUtc}|${endUtc}` : null

  useEffect(() => {
    if (!startUtc || !endUtc) return
    let active = true
    hasOverlappingSleep(startUtc, endUtc)
      .then((found) => {
        if (active) setOverlap({ key: `${startUtc}|${endUtc}`, found })
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [startUtc, endUtc])

  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">{t.sleepLogger.title}</span>
        <button
          type="button"
          className="ml-auto text-sm font-medium text-red-700 hover:underline"
          onClick={onRemove}
          aria-label={tv.removeRow(t.sleepLogger.title)}
        >
          {tv.remove}
        </button>
      </div>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <DateTime24Field
          id={`${row.key}-bed`}
          label={t.sleepLogger.bedtime}
          date={row.startDate}
          time={row.startTime}
          onDateChange={(startDate) => onChange({ startDate })}
          onTimeChange={(startTime) => onChange({ startTime })}
        />
        <DateTime24Field
          id={`${row.key}-wake`}
          label={t.sleepLogger.wakeTime}
          date={row.endDate}
          time={row.endTime}
          onDateChange={(endDate) => onChange({ endDate })}
          onTimeChange={(endTime) => onChange({ endTime })}
        />
      </div>
      <p className="mt-2 text-sm text-slate-700" aria-live="polite">
        {built ? t.sleepLogger.timeInBed(formatDuration(built.durationMs)) : t.sleepLogger.timeInBedNone}
      </p>
      {built && built.durationMs > LONG_SLEEP_MS && <p className="mt-1 text-xs text-amber-700">{t.sleepLogger.tooLong}</p>}
      {overlap?.found && overlap.key === rangeKey && <p className="mt-1 text-xs text-amber-700">{tv.sleepOverlap}</p>}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
      <label className="mt-2 block text-xs font-medium text-slate-600">
        {tv.commentFor(t.sleepLogger.title)}
        <input
          type="text"
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
          value={row.comment}
          onChange={(event) => onChange({ comment: event.target.value })}
        />
      </label>
    </div>
  )
}

function RowInput({ row, onChange: onPatch }: { row: ReviewRow; onChange: (patch: RowPatch) => void }) {
  const t = messages()
  const habit = row.habit
  const input = 'w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm'
  const onChange = (raw: string) => onPatch({ raw })

  switch (habit.type) {
    case 'number':
      return (
        <input
          type="text"
          inputMode="decimal"
          className={input}
          value={row.raw}
          onChange={(event) => onChange(event.target.value)}
          aria-label={t.entryLogger.valueFor(habit.name)}
          placeholder={t.entryLogger.valuePlaceholder(habit.unit)}
        />
      )
    case 'checkbox':
      return (
        <select className={input} value={row.raw} onChange={(event) => onChange(event.target.value)} aria-label={t.voice.doneFor(habit.name)}>
          <option value="true">{t.entryLogger.done}</option>
          <option value="false">{t.entryLogger.notDone}</option>
        </select>
      )
    case 'label':
      return (
        <select className={input} value={row.raw} onChange={(event) => onChange(event.target.value)} aria-label={t.voice.optionFor(habit.name)}>
          <option value="">{t.voice.chooseOption}</option>
          {habit.labelOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      )
    case 'text':
      return (
        <input
          type="text"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          value={row.raw}
          onChange={(event) => onChange(event.target.value)}
          aria-label={t.entryLogger.textFor(habit.name)}
        />
      )
    case 'stopwatch': {
      const range = row.range
      if (range) {
        const time = 'w-20 rounded-lg border border-slate-300 px-3 py-2 text-sm'
        return (
          <span className="flex items-center gap-2 text-sm">
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              className={time}
              value={range.start}
              onChange={(event) => onPatch({ range: { ...range, start: event.target.value } })}
              aria-label={t.voice.startFor(habit.name)}
              placeholder={t.fields.timePlaceholder}
            />
            {t.voice.rangeTo}
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              className={time}
              value={range.end}
              onChange={(event) => onPatch({ range: { ...range, end: event.target.value } })}
              aria-label={t.voice.endFor(habit.name)}
              placeholder={t.fields.timePlaceholder}
            />
          </span>
        )
      }
      return (
        <span className="flex items-center gap-2 text-sm">
          <input
            type="text"
            inputMode="decimal"
            className="w-20 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={row.raw}
            onChange={(event) => onChange(event.target.value)}
            aria-label={t.voice.durationFor(habit.name)}
          />
          {t.voice.minutes}
        </span>
      )
    }
  }
}

/**
 * Other names of habits for voice logging ("espresso" for Coffee).
 * Saved as a synchronised setting (src/voice/voiceAliases.ts).
 */
function AliasEditor({
  habits,
  aliases,
  onSaved,
}: {
  habits: Habit[]
  aliases: VoiceAliases
  onSaved: (aliases: VoiceAliases) => void
}) {
  const t = messages().voice
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)

  // The user's own sleep words are kept like other names, under two fixed keys.
  const lines: { id: string; name: string }[] = [
    ...habits.map((habit) => ({ id: habit.id, name: habit.name })),
    { id: SLEEP_BED_ALIAS_KEY, name: t.sleepBedWords },
    { id: SLEEP_WAKE_ALIAS_KEY, name: t.sleepWakeWords },
  ]
  const textFor = (habit: { id: string }) => texts[habit.id] ?? (aliases[habit.id] ?? []).join(', ')

  async function save() {
    setSaving(true)
    setStatus(null)
    try {
      let saved = aliases
      for (const habit of lines) {
        if (texts[habit.id] === undefined) continue
        const names = parseAliasInput(texts[habit.id])
        if (names.join(',') === (aliases[habit.id] ?? []).join(',')) continue
        saved = await saveHabitAliases(habit.id, names)
      }
      setTexts({})
      onSaved(saved)
      setStatus({ tone: 'success', text: t.aliasesSaved })
    } catch {
      setStatus({ tone: 'error', text: t.aliasesFailed })
    } finally {
      setSaving(false)
    }
  }

  return (
    <details className="rounded-lg border border-slate-200 p-3 text-sm">
      <summary className="cursor-pointer font-medium">{t.aliasesTitle}</summary>
      <p className="mt-2 text-xs text-slate-500">{t.aliasesHelp}</p>
      <ul className="mt-3 space-y-2">
        {lines.map((habit) => (
          <li key={habit.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-24 font-medium">{habit.name}</span>
            <input
              type="text"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={textFor(habit)}
              onChange={(event) => setTexts((current) => ({ ...current, [habit.id]: event.target.value }))}
              aria-label={t.aliasesFor(habit.name)}
            />
          </li>
        ))}
      </ul>
      <button type="button" className={`${BUTTON} mt-3`} onClick={() => void save()} disabled={saving}>
        {t.aliasesSave}
      </button>
      {status && (
        <p role={status.tone === 'error' ? 'alert' : 'status'} className={`mt-2 text-sm ${status.tone === 'error' ? 'text-red-700' : 'text-green-700'}`}>
          {status.text}
        </p>
      )}
    </details>
  )
}
