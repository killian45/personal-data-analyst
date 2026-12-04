import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '../database/db'
import { createManualSleepSession } from '../database/sleepSessions'
import { VOICE_ALIASES_KEY } from '../voice/voiceAliases'
import { VOICE_LANGUAGE_STORAGE_KEY } from '../voice/voiceLanguage'
import { HANDS_FREE_STORAGE_KEY } from '../voice/handsFree'
import { testHabit } from '../voice/testHabits'

// The Android plugin is replaced by a fake: no microphone in tests.
const plugin = vi.hoisted(() => ({
  getSpeechStatus: vi.fn(),
  checkMicrophonePermission: vi.fn(),
  requestMicrophonePermission: vi.fn(),
  listen: vi.fn(),
  stopListening: vi.fn(),
  cancelListening: vi.fn(),
  downloadSpeechLanguage: vi.fn(),
}))
vi.mock('../voice/speechPlugin', () => plugin)
// The phone's voice too: what would be read aloud is recorded.
const output = vi.hoisted(() => ({ speak: vi.fn(), stopSpeaking: vi.fn() }))
vi.mock('../voice/speechOutput', () => output)

import { VoiceLogPanel } from './VoiceLogPanel'

// Made-up habits only.
const coffee = testHabit('coffee', 'Coffee', 'number')
const meditation = testHabit('meditation', 'Meditation', 'checkbox')
const study = testHabit('study', 'Study', 'stopwatch')
const HABITS = [coffee, meditation, study]

beforeEach(() => {
  plugin.getSpeechStatus.mockResolvedValue({ onDevice: true, language: 'installed' })
  plugin.checkMicrophonePermission.mockResolvedValue('granted')
  plugin.requestMicrophonePermission.mockResolvedValue('granted')
  plugin.listen.mockResolvedValue({ text: '2 coffees, meditated', alternatives: [] })
  plugin.downloadSpeechLanguage.mockResolvedValue(undefined)
  output.speak.mockResolvedValue(true)
  output.stopSpeaking.mockResolvedValue(undefined)
  // Hands-free is on by default; these tests turn it on where needed.
  localStorage.setItem(HANDS_FREE_STORAGE_KEY, 'off')
})

afterEach(async () => {
  cleanup()
  vi.clearAllMocks()
  localStorage.removeItem(VOICE_LANGUAGE_STORAGE_KEY)
  localStorage.removeItem(HANDS_FREE_STORAGE_KEY)
  await db.settings.clear()
  await db.sleepSessions.clear()
})

async function recordWith(onSave = vi.fn().mockResolvedValue(undefined)) {
  const user = userEvent.setup()
  render(<VoiceLogPanel habits={HABITS} onSave={onSave} />)
  await user.click(screen.getByRole('button', { name: /log by voice/i }))
  return { user, onSave }
}

describe('VoiceLogPanel', () => {
  it('records, shows the check screen and saves all entries together', async () => {
    const { user, onSave } = await recordWith()

    expect(await screen.findByText('Check before saving')).toBeInTheDocument()
    expect(screen.getByText('Heard: "2 coffees, meditated"')).toBeInTheDocument()
    expect(screen.getByLabelText('Value for Coffee')).toHaveValue('2')
    expect(screen.getByLabelText('Done or not done for Meditation')).toHaveValue('true')
    expect(onSave).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Save 2 entries' }))

    expect(onSave).toHaveBeenCalledTimes(1)
    const inputs = onSave.mock.calls[0][0]
    expect(inputs.map((input: { habitId: string; value: unknown }) => [input.habitId, input.value])).toEqual([
      ['coffee', 2],
      ['meditation', true],
    ])
    expect(await screen.findByText('Saved 2 entries.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log by voice/i })).toBeInTheDocument()
  })

  it('lets the user correct and remove lines before saving', async () => {
    const { user, onSave } = await recordWith()
    await screen.findByText('Check before saving')

    await user.clear(screen.getByLabelText('Value for Coffee'))
    await user.type(screen.getByLabelText('Value for Coffee'), '3')
    await user.click(screen.getByRole('button', { name: 'Remove Meditation' }))
    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))

    expect(onSave.mock.calls[0][0]).toHaveLength(1)
    expect(onSave.mock.calls[0][0][0]).toMatchObject({ habitId: 'coffee', value: 3 })
  })

  it('does not save while a line has no value', async () => {
    plugin.listen.mockResolvedValue({ text: 'coffee, walked the dog', alternatives: [] })
    const { user, onSave } = await recordWith()

    expect(await screen.findByText('No value heard: fill it in or remove this line.')).toBeInTheDocument()
    expect(screen.getByText('Not understood: "walked the dog"')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.')
  })

  it('shows the error and keeps the check screen when saving fails', async () => {
    const { user } = await recordWith(vi.fn().mockRejectedValue(new Error('Database closed.')))
    await screen.findByText('Check before saving')
    await user.click(screen.getByRole('button', { name: 'Save 2 entries' }))
    expect(await screen.findByText('Could not save. Nothing was saved. Database closed.')).toBeInTheDocument()
    expect(screen.getByText('Check before saving')).toBeInTheDocument()
  })

  it('says so when the phone has no on-device recogniser (and never records)', async () => {
    plugin.getSpeechStatus.mockResolvedValue({ onDevice: false, language: 'unknown' })
    await recordWith()
    expect(await screen.findByText(/cannot turn speech into text on the device/)).toBeInTheDocument()
    expect(plugin.requestMicrophonePermission).not.toHaveBeenCalled()
    expect(plugin.listen).not.toHaveBeenCalled()
  })

  it('offers to get a missing speech pack', async () => {
    plugin.getSpeechStatus.mockResolvedValue({ onDevice: true, language: 'downloadable' })
    const { user } = await recordWith()
    await user.click(await screen.findByRole('button', { name: 'Get the speech pack' }))
    expect(plugin.downloadSpeechLanguage).toHaveBeenCalledWith('en')
    expect(await screen.findByText(/Android is now getting the speech pack/)).toBeInTheDocument()
    expect(plugin.listen).not.toHaveBeenCalled()
  })

  it('asks for the microphone and explains a refusal', async () => {
    plugin.checkMicrophonePermission.mockResolvedValue('prompt')
    plugin.requestMicrophonePermission.mockResolvedValue('denied')
    await recordWith()
    expect(await screen.findByText(/Microphone access is off/)).toBeInTheDocument()
    expect(plugin.listen).not.toHaveBeenCalled()
  })

  it('reports when nothing was heard', async () => {
    plugin.listen.mockRejectedValue({ code: 'noSpeech', message: 'x' })
    await recordWith()
    expect(await screen.findByText('Nothing was heard. Try again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log by voice/i })).toBeInTheDocument()
  })

  it('a cancelled recording goes back quietly', async () => {
    plugin.listen.mockRejectedValue({ code: 'cancelled', message: 'x' })
    await recordWith()
    expect(await screen.findByRole('button', { name: /log by voice/i })).toBeEnabled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the words while listening, with stop and cancel', async () => {
    let finish: (value: unknown) => void = () => {}
    plugin.listen.mockImplementation((_language: string, callbacks: { onPartial?: (text: string) => void }) => {
      callbacks.onPartial?.('2 coff')
      return new Promise((resolve) => {
        finish = resolve
      })
    })
    const { user } = await recordWith()
    expect(await screen.findByText('2 coff')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Done speaking' }))
    expect(plugin.stopListening).toHaveBeenCalled()
    finish({ text: '2 coffees', alternatives: [] })
    expect(await screen.findByText('Check before saving')).toBeInTheDocument()
  })

  it('gives the habit names to the recogniser as hints', async () => {
    await recordWith()
    await screen.findByText('Check before saving')
    expect(plugin.listen.mock.calls[0][1].hints).toEqual(['Coffee', 'Meditation', 'Study'])
  })

  it('shows start and end boxes for a session said with times, and saves it', async () => {
    plugin.listen.mockResolvedValue({ text: 'study 16:16 to 17:13', alternatives: [] })
    const { user, onSave } = await recordWith()
    expect(await screen.findByLabelText('Start time for Study')).toHaveValue('16:16')
    expect(screen.getByLabelText('End time for Study')).toHaveValue('17:13')
    expect(screen.queryByText('Sessions end now.')).toBeNull()

    await user.clear(screen.getByLabelText('End time for Study'))
    await user.type(screen.getByLabelText('End time for Study'), '17:46')
    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))

    const input = onSave.mock.calls[0][0][0]
    expect(Date.parse(input.occurredEnd) - Date.parse(input.occurredStart)).toBe(90 * 60_000)
  })

  it('listens in the speech language chosen, kept on this device', async () => {
    const user = userEvent.setup()
    render(<VoiceLogPanel habits={HABITS} onSave={vi.fn()} />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Speech language' }), 'fr')
    expect(localStorage.getItem(VOICE_LANGUAGE_STORAGE_KEY)).toBe('fr')
    plugin.listen.mockResolvedValue({ text: 'café 2', alternatives: [] })
    await user.click(screen.getByRole('button', { name: /log by voice/i }))
    await screen.findByText('Check before saving')
    expect(plugin.getSpeechStatus).toHaveBeenCalledWith('fr')
    expect(plugin.listen.mock.calls[0][0]).toBe('fr')
  })

  it('saves other names and uses them for the next recording', async () => {
    const user = userEvent.setup()
    render(<VoiceLogPanel habits={HABITS} onSave={vi.fn()} />)
    await user.click(screen.getByText('Other names for voice logging'))
    await user.type(screen.getByLabelText('Other names for Coffee'), 'espresso, latte')
    await user.click(screen.getByRole('button', { name: 'Save other names' }))
    expect(await screen.findByText('Other names saved.')).toBeInTheDocument()
    expect(JSON.parse((await db.settings.get(VOICE_ALIASES_KEY))?.value ?? '{}')).toEqual({ coffee: ['espresso', 'latte'] })

    plugin.listen.mockResolvedValue({ text: '2 espressos', alternatives: [] })
    await user.click(screen.getByRole('button', { name: /log by voice/i }))
    expect(await screen.findByLabelText('Value for Coffee')).toHaveValue('2')
    expect(plugin.listen.mock.calls[0][1].hints).toEqual(['Coffee', 'espresso', 'latte', 'Meditation', 'Study'])
  })

  it('shows the reason said as an editable comment and saves it', async () => {
    plugin.listen.mockResolvedValue({ text: 'coffee 2 because long night', alternatives: [] })
    const { user, onSave } = await recordWith()
    expect(await screen.findByLabelText('Comment for Coffee')).toHaveValue('long night')
    await user.type(screen.getByLabelText('Comment for Coffee'), ' again')
    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))
    expect(onSave.mock.calls[0][0][0].comment).toBe('long night again')
  })

  it('shows a night said by voice as a Sleep line and saves it with the entries', async () => {
    plugin.listen.mockResolvedValue({ text: 'coffee 2, went to bed at 11 pm and woke up at 7 because of the noise', alternatives: [] })
    const { user, onSave } = await recordWith()
    expect(await screen.findByLabelText('Bedtime: time (24-hour)')).toHaveValue('23:00')
    expect(screen.getByLabelText('Wake time: time (24-hour)')).toHaveValue('07:00')
    expect(screen.getByText('Time in bed: 8 h 00 min')).toBeInTheDocument()
    expect(screen.getByLabelText('Comment for Sleep')).toHaveValue('of the noise')

    await user.click(screen.getByRole('button', { name: 'Save 2 entries' }))
    const [inputs, nights] = onSave.mock.calls[0]
    expect(inputs).toHaveLength(1)
    expect(nights).toHaveLength(1)
    expect(Date.parse(nights[0].endUtc) - Date.parse(nights[0].startUtc)).toBe(8 * 60 * 60 * 1000)
    expect(nights[0].comment).toBe('of the noise')
  })

  it('a bedtime alone: the wake time must be filled in before saving', async () => {
    plugin.listen.mockResolvedValue({ text: 'went to bed at 11 pm', alternatives: [] })
    const { user, onSave } = await recordWith()
    expect(await screen.findByLabelText('Wake time: time (24-hour)')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Wake time: time (24-hour)'), '07:00')
    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('warns, without blocking, when a saved night overlaps', async () => {
    const now = Date.now()
    await createManualSleepSession({
      startUtc: new Date(now - 40 * 60 * 60 * 1000).toISOString(),
      endUtc: new Date(now - 60 * 1000).toISOString(),
      timezone: 'Europe/Paris',
      comment: null,
    })
    plugin.listen.mockResolvedValue({ text: 'went to bed at 11 pm and woke up at 7', alternatives: [] })
    const { user, onSave } = await recordWith()
    expect(await screen.findByText(/A night is already logged at these times/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))
    expect(onSave).toHaveBeenCalledTimes(1)
  })
})

describe('VoiceLogPanel — hands-free', () => {
  beforeEach(() => {
    localStorage.setItem(HANDS_FREE_STORAGE_KEY, 'on')
  })

  /** The recording, then the spoken answers, in order. */
  function answers(recording: string, ...spoken: string[]) {
    plugin.listen.mockResolvedValueOnce({ text: recording, alternatives: [] })
    for (const text of spoken) plugin.listen.mockResolvedValueOnce({ text, alternatives: [] })
  }

  it('reads the check aloud, and "save" saves it and says so', async () => {
    answers('2 coffees, meditated', 'save')
    const { onSave } = await recordWith()
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(output.speak.mock.calls[0]).toEqual([
      'I understood 2 entries. Coffee, number: 2. Meditation, checkbox: done. Time: now. Say save, again, repeat, or cancel.',
      'en',
    ])
    // The answer is a short recording that ends at the first silence.
    expect(plugin.listen.mock.calls[1][1]).toMatchObject({ continuous: false })
    expect(onSave.mock.calls[0][0]).toHaveLength(2)
    await vi.waitFor(() => expect(output.speak).toHaveBeenLastCalledWith('Saved.', 'en'))
    expect(await screen.findByText('Saved 2 entries.')).toBeInTheDocument()
  })

  it('"repeat" reads it again; an unclear answer asks the question again', async () => {
    answers('2 coffees', 'repeat', 'banana', 'yes')
    const { onSave } = await recordWith()
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const read = output.speak.mock.calls.map((call) => call[0] as string)
    expect(read[0]).toMatch(/^I understood 1 entry/)
    expect(read[1]).toMatch(/^I understood 1 entry/)
    expect(read[2]).toBe('Say save, again, repeat, or cancel.')
  })

  it('"cancel" saves nothing and says so', async () => {
    answers('2 coffees', 'cancel')
    const { onSave } = await recordWith()
    await vi.waitFor(() => expect(output.speak).toHaveBeenLastCalledWith('Cancelled. Nothing was saved.', 'en'))
    expect(onSave).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: /log by voice/i })).toBeInTheDocument()
  })

  it('"again" records again', async () => {
    answers('2 coffees', 'again', '3 coffees')
    await recordWith()
    expect(await screen.findByText('Heard: "3 coffees"')).toBeInTheDocument()
  })

  it('"save" with a missing value says why and keeps the check open', async () => {
    plugin.listen.mockResolvedValue({ text: 'cancel', alternatives: [] })
    answers('coffee', 'save')
    const { onSave } = await recordWith()
    await vi.waitFor(() =>
      expect(output.speak.mock.calls.some((call) => String(call[0]).startsWith('I cannot save yet. Coffee:'))).toBe(true),
    )
    expect(onSave).not.toHaveBeenCalled()
  })

  it('two unclear answers: it says so and stops listening', async () => {
    answers('2 coffees', 'banana', 'pear')
    const { onSave } = await recordWith()
    await vi.waitFor(() => expect(output.speak).toHaveBeenLastCalledWith('I did not hear an answer. Check the screen.', 'en'))
    expect(onSave).not.toHaveBeenCalled()
    expect(plugin.listen).toHaveBeenCalledTimes(3)
    expect(screen.getByText('Check before saving')).toBeInTheDocument()
  })

  it('without a voice installed, it says so on the screen and the buttons still work', async () => {
    output.speak.mockRejectedValue(Object.assign(new Error('no voice'), { code: 'noOfflineVoice' }))
    answers('2 coffees')
    const { user, onSave } = await recordWith()
    expect(await screen.findByText(/No voice for this language is installed/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save 1 entry' }))
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('"that\'s all" ends the recording and is not part of what was heard', async () => {
    plugin.listen.mockImplementationOnce(async (_language: string, callbacks: { onPartial?: (text: string) => void }) => {
      callbacks.onPartial?.("2 coffees that's all")
      return { text: "2 coffees that's all", alternatives: [] }
    })
    output.speak.mockResolvedValue(false)
    await recordWith()
    expect(await screen.findByText('Heard: "2 coffees"')).toBeInTheDocument()
    expect(plugin.stopListening).toHaveBeenCalledTimes(1)
  })

  it('turned off: nothing is read aloud', async () => {
    localStorage.setItem(HANDS_FREE_STORAGE_KEY, 'off')
    answers('2 coffees')
    await recordWith()
    expect(await screen.findByText('Check before saving')).toBeInTheDocument()
    expect(output.speak).not.toHaveBeenCalled()
  })
})

describe('VoiceLogPanel — "Log by voice" shortcut', () => {
  it('starts recording once per request', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const { rerender } = render(<VoiceLogPanel habits={HABITS} onSave={onSave} startRequest={0} />)
    expect(plugin.listen).not.toHaveBeenCalled()
    rerender(<VoiceLogPanel habits={HABITS} onSave={onSave} startRequest={1} />)
    expect(await screen.findByText('Check before saving')).toBeInTheDocument()
    expect(plugin.listen).toHaveBeenCalledTimes(1)
    // Same request again, or a new one while the check screen is open: no new recording.
    rerender(<VoiceLogPanel habits={HABITS} onSave={onSave} startRequest={1} />)
    rerender(<VoiceLogPanel habits={HABITS} onSave={onSave} startRequest={2} />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(plugin.listen).toHaveBeenCalledTimes(1)
  })
})

describe('VoiceLogPanel — "Show the voice button" off (per device)', () => {
  it('shows nothing while idle; the shortcut still records, then the saved message stays alone', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue(undefined)
    const { container, rerender } = render(<VoiceLogPanel habits={HABITS} onSave={onSave} showButton={false} />)
    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByRole('button', { name: /log by voice/i })).not.toBeInTheDocument()

    rerender(<VoiceLogPanel habits={HABITS} onSave={onSave} showButton={false} startRequest={1} />)
    expect(await screen.findByText('Check before saving')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save 2 entries' }))

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent('Saved 2 entries.')
    expect(screen.queryByRole('button', { name: /log by voice/i })).not.toBeInTheDocument()
  })

  it('a blocked shortcut recording explains why and can be closed', async () => {
    plugin.checkMicrophonePermission.mockResolvedValue('denied')
    plugin.requestMicrophonePermission.mockResolvedValue('denied')
    const user = userEvent.setup()
    const { container } = render(<VoiceLogPanel habits={HABITS} onSave={vi.fn()} showButton={false} startRequest={1} />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(container).toBeEmptyDOMElement()
  })
})

describe('VoiceLogPanel — compact on phones', () => {
  const realMatchMedia = window.matchMedia
  beforeEach(() => {
    // A phone held upright: narrower than 640 px.
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    window.matchMedia = realMatchMedia
  })

  it('shows the button and "Voice options"; the options open on demand', async () => {
    const user = userEvent.setup()
    render(<VoiceLogPanel habits={HABITS} onSave={vi.fn()} />)
    expect(screen.getByRole('button', { name: /log by voice/i })).toBeInTheDocument()
    const options = screen.getByRole('button', { name: 'Voice options' })
    expect(options).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Speech language')).not.toBeInTheDocument()

    await user.click(options)
    expect(options).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Speech language')).toBeInTheDocument()
  })

  it('on larger screens the options are shown at once (no "Voice options" button)', () => {
    window.matchMedia = realMatchMedia
    render(<VoiceLogPanel habits={HABITS} onSave={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Voice options' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Speech language')).toBeInTheDocument()
  })
})
