import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { DragEvent, FormEvent, ReactNode } from 'react'

import { Capacitor } from '@capacitor/core'

import { getAppOpensHabitId } from './appOpens/appOpens'
import { useAppOpens } from './appOpens/useAppOpens'
import { HabitCard } from './components/habits/HabitCard'
import { HabitForm } from './components/habits/HabitForm'
import { emptyDayRuleFromForm, habitInputFromForm } from './components/habits/habitInput'
import { INITIAL_FORM } from './components/habits/habitTypes'
import { GearIcon, NavigationButton } from './components/layout/NavigationButton'
import { PageHeading } from './components/layout/PageHeading'
import { PersonalDataLog } from './components/PersonalDataLog'
import { SleepLogger } from './components/SleepLogger'
import { UpdateBanner } from './components/UpdateBanner'
import { VoiceLogPanel } from './components/VoiceLogPanel'
import { saveVoiceLog } from './voice/saveVoiceLog'
import { useVoiceShortcut } from './voice/useVoiceShortcut'
import { db } from './database/db'
import { wasJustDeleted } from './database/deleteAll'
import { createEntries, createEntry } from './database/entries'
import type { CreateEntryInput } from './database/entries'
import {
  createHabit,
  deleteHabit,
  getAllHabits,
  reorderHabits,
  setHabitArchived,
  updateHabit,
  updateHabitAndEmptyDayRule,
} from './database/habits'
import type { CreateHabitInput } from './database/habits'
import { firstEntryDate, loadEmptyDayRules } from './database/emptyDayRules'
import { defaultEmptyDayStart } from './habits/emptyDays'
import type { EmptyDayRule } from './habits/emptyDays'
import { formatDateDMY } from './logging/dateTimeInput'
import { createManualSleepSession } from './database/sleepSessions'
import { loadSleepPlace, movedSleepPlace, saveSleepPlace, sleepLoggerIndex } from './settings/sleepLoggerPlace'
import type { SleepPlace } from './settings/sleepLoggerPlace'
import { isHealthConnectSleepReady } from './sleep/healthConnectSleepReady'
import { sleepImporter } from './import/sleepAutoImport'
import {
  cancelStopwatch,
  getActiveStopwatches,
  startStopwatch,
  stopStopwatch,
} from './database/stopwatches'
import type { ActiveTimer, Habit } from './database/types'
import { SettingsDataPage } from './pages/SettingsDataPage'
import { describeImportedDays } from './screenTime/autoImport'
import { useAutoImport, useScreenTimeAutoImport } from './screenTime/useScreenTimeAutoImport'
import { applyHealthImport, healthImporter, previewHealthImport } from './healthData/healthImport'
import { applyYnabImport, previewYnabImport, ynabImporter } from './ynab/ynabImport'
import { getYnabConnection } from './ynab/ynabConnection'
import { DEFAULT_DISPLAY_TIMEZONE, displayToday, loadDisplayTimezone } from './settings/displayTimezone'
import type { DisplayTimezone } from './settings/displayTimezone'
import { isDeviceImportOn } from './settings/deviceImports'
import { getFeatures, isFeatureOn, subscribeFeatures } from './settings/features'
import { loadSubTabs, saveSubTabs } from './settings/subTabs'
import { subscribeVoiceButton, voiceButtonShown } from './settings/voiceButton'
import { pageForSection, rememberPage, sectionOf, shownPageFor } from './navigation/pages'
import { useCheckInImport } from './checkIns/useCheckInImport'
import { checkInHabits, loadCheckInSettings, remindersOf } from './checkIns/checkInSettings'
import type { CheckInReminder } from './checkIns/checkInSettings'
import { localText } from './checkIns/checkInText'
import { saveHabitReminders } from './checkIns/habitReminders'
import type { Page, Section } from './navigation/pages'
import { isWelcomeDone, needsWelcome } from './settings/welcome'
import { WelcomeScreen } from './components/WelcomeScreen'
import { DemoDataNotice } from './components/DemoDataNotice'
import { messages } from './i18n'
import { isSyncConfigured, type SyncBackend } from './sync/backendTypes'
import type { SyncController } from './sync/syncController'

// Loaded on demand: the chart library is only downloaded with the dashboard.
const Dashboard = lazy(() => import('./components/dashboard/Dashboard'))
const AnalysisPage = lazy(() => import('./components/analysis/AnalysisPage'))
const CrmPage = lazy(() => import('./pages/CrmPage'))
const GoalsPage = lazy(() => import('./pages/GoalsPage'))
const ReviewPage = lazy(() => import('./components/review/ReviewPage'))



function App() {
  const t = messages()
  // After "Delete all data on this device" the app restarts on Settings & Data.
  const [page, setPage] = useState<Page>(() => (wasJustDeleted() ? 'data' : 'logging'))
  // Optional features on this device (sharing plan S4); unset = all on.
  const features = useSyncExternalStore(subscribeFeatures, getFeatures)
  // "Show the voice button" on this device (the shortcut works either way).
  const showVoiceButton = useSyncExternalStore(subscribeVoiceButton, voiceButtonShown)
  // First launch on an empty device: the welcome screen (S4).
  // Already set up (the usual case): show the app at once, no check.
  const [welcome, setWelcome] = useState<'checking' | 'show' | 'no'>(() => (isWelcomeDone() ? 'no' : 'checking'))
  const [habits, setHabits] = useState<Habit[]>([])
  const [activeTimers, setActiveTimers] = useState<ActiveTimer[]>([])
  const [displayTimezone, setDisplayTimezone] =
    useState<DisplayTimezone>(DEFAULT_DISPLAY_TIMEZONE)
  // Increased after a restore so data panels reload.
  const [restoreCount, setRestoreCount] = useState(0)
  const [now, setNow] = useState(0)
  const [draggedHabitId, setDraggedHabitId] = useState<string | null>(null)

  const [showArchived, setShowArchived] = useState(false)
  // The create form is opened on demand ("＋ Create a habit"), except with no habits yet.
  const [habitFormOpen, setHabitFormOpen] = useState(false)
  // "App opened" (filled by the app itself) is not shown on Data Logging.
  const [appOpensHabitId, setAppOpensHabitId] = useState<string | null>(null)
  // Sleep logger: its place among the habits, and hidden when Health Connect brings the sleep.
  const [sleepPlace, setSleepPlace] = useState<SleepPlace>('end')
  const [healthConnectSleep, setHealthConnectSleep] = useState(false)
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null)
  const [form, setForm] = useState(INITIAL_FORM)
  // The edited habit's stored "empty day counts as 0" rule (null: off).
  const [editingRule, setEditingRule] = useState<EmptyDayRule | null>(null)
  // Habit form → "Reminders on this device" (Android app; kept until the habit is saved).
  const [formReminders, setFormReminders] = useState<CheckInReminder[]>([])
  const remindersAvailable = Capacitor.isNativePlatform()
  /** The other active habits' reminders on this device (for the limits). */
  function otherReminders(habitId: string): CheckInReminder[] {
    const active = new Set(checkInHabits(habits).map((habit) => habit.id))
    return loadCheckInSettings().reminders.filter((reminder) => reminder.habitId !== habitId && active.has(reminder.habitId))
  }
  // Ignores a rule that finished loading after another habit was opened.
  const editLoad = useRef(0)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [actionHabitId, setActionHabitId] = useState<string | null>(null)

  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [autoImportMessage, setAutoImportMessage] = useState('')

  // Sync between devices (Phase 3). Switched off when the sync server is
  // not configured for this build; the Supabase library loads on demand.
  const [syncBackend, setSyncBackend] = useState<SyncBackend | null>(null)
  const [syncController, setSyncController] = useState<SyncController | null>(null)

  async function loadHabits() {
    try {
      const [storedHabits, appOpensId, storedSleepPlace] = await Promise.all([getAllHabits(), getAppOpensHabitId(), loadSleepPlace()])
      setHabits(storedHabits)
      setAppOpensHabitId(appOpensId)
      setSleepPlace(storedSleepPlace)
    } catch (caughtError) {
      console.error('Failed to load habits:', caughtError)
      setError(t.app.errors.loadHabits)
    } finally {
      setLoading(false)
    }
  }

  async function loadActiveTimers() {
    try {
      const timers = await getActiveStopwatches()
      setActiveTimers(timers)
    } catch (caughtError) {
      console.error('Failed to load active stopwatches:', caughtError)
      setError(t.app.errors.loadStopwatches)
    }
  }

  /** Reloads everything after data changed outside this view (sync). */
  function reloadAfterExternalChange() {
    setRestoreCount((count) => count + 1)
    void loadHabits()
    void loadActiveTimers()
    void loadDisplayTimezone().then(setDisplayTimezone)
  }

  useEffect(() => {
    if (isWelcomeDone()) return
    let cancelled = false
    needsWelcome(db)
      .then((show) => {
        if (!cancelled) setWelcome(show ? 'show' : 'no')
      })
      .catch((caught: unknown) => {
        // Never keep the app behind the welcome screen because of an error.
        console.error('Could not check for a first launch:', caught)
        if (!cancelled) setWelcome('no')
      })
    return () => {
      cancelled = true
    }
  }, [])

  // App usage log: each opening becomes an entry of "App opened"
  // (src/appOpens/appOpens.ts). Not while the welcome screen is shown.
  useAppOpens({
    ready: welcome === 'no',
    controller: syncController,
    syncConfigured: isSyncConfigured(),
    onSaved: () => reloadAfterExternalChange(),
  })

  // Mood check-ins tapped in notifications (Phase 2): saved as entries at
  // start and each time the app comes back to the screen (Android only).
  useCheckInImport(welcome === 'no', (result) => {
    reloadAfterExternalChange()
    showAutoImportMessage(t.checkIns.autoSaved(result.saved))
  })

  // "Log by voice" shortcut (long-press on the app icon): Data Logging,
  // then the voice panel starts recording.
  const [voiceStartRequest, setVoiceStartRequest] = useState(0)
  useVoiceShortcut(features.voice && welcome === 'no', () => {
    setPage('logging')
    setVoiceStartRequest((count) => count + 1)
  })

  // Phone app: import finished screen-time days automatically
  // (src/screenTime/autoImport.ts).
  useScreenTimeAutoImport({
    controller: syncController,
    syncConfigured: isSyncConfigured(),
    onImported: (outcome) => {
      showAutoImportMessage(t.app.autoImport.screenTime(describeImportedDays(outcome.dates)))
      setRestoreCount((count) => count + 1)
    },
  })

  // Phone app: Health Connect activity and heart data, same rules
  // (src/healthData/healthImport.ts, docs/HEALTH_DATA_PLAN.md).
  useAutoImport({
    importer: healthImporter,
    controller: syncController,
    syncConfigured: isSyncConfigured(),
    async hasAccess() {
      // Turned off on this device ("What this device imports").
      if (!isDeviceImportOn('healthConnect')) return false
      const { grantedHealthPermissions } = await import('./healthData/healthDataPlugin')
      const { grantedKinds } = await import('./healthData/healthImport')
      return grantedKinds(await grantedHealthPermissions()).length > 0
    },
    preview: () => previewHealthImport(),
    apply: applyHealthImport,
    onImported: (outcome) => {
      showAutoImportMessage(t.app.autoImport.health(describeImportedDays(outcome.dates)))
      setRestoreCount((count) => count + 1)
    },
  })

  // Phone app: Health Connect sleep, same rules; only nights not stored yet
  // (src/import/sleepAutoImport.ts). Never asks for permission.
  useAutoImport({
    importer: sleepImporter,
    controller: syncController,
    syncConfigured: isSyncConfigured(),
    hasAccess: isHealthConnectSleepReady,
    async preview() {
      const { previewDeviceSleepImport } = await import('./import/deviceSleepImport')
      return previewDeviceSleepImport({ askPermission: false })
    },
    async apply(plan) {
      const { applySleepImport } = await import('./import/sleepImport')
      return applySleepImport(plan)
    },
    onImported: (outcome) => {
      showAutoImportMessage(t.app.autoImport.sleep(describeImportedDays(outcome.dates, 'nights')))
      setRestoreCount((count) => count + 1)
    },
  })

  // YNAB, on the device that holds the token (docs/YNAB_PLAN.md).
  useAutoImport({
    importer: ynabImporter,
    controller: syncController,
    syncConfigured: isSyncConfigured(),
    allPlatforms: true,
    hasAccess: async () => isFeatureOn('ynab') && getYnabConnection() !== null,
    preview: () => previewYnabImport(),
    apply: applyYnabImport,
    onImported: (outcome) => {
      showAutoImportMessage(t.app.autoImport.ynab(describeImportedDays(outcome.dates)))
      setRestoreCount((count) => count + 1)
    },
  })

  function showAutoImportMessage(text: string) {
    setAutoImportMessage((current) => (current ? `${current} ${text}` : text))
  }

  useEffect(() => {
    if (!isSyncConfigured()) return
    let cancelled = false
    let stop = () => {}

    void Promise.all([import('./sync/backend'), import('./sync/syncController')]).then(
      ([{ createConfiguredBackend }, { createSyncController }]) => {
        const backend = createConfiguredBackend()
        if (cancelled || !backend) return
        const controller = createSyncController({ db, backend })
        // The reload only uses state setters, so this first-render copy is safe.
        const stopListening = controller.onDataChanged(reloadAfterExternalChange)
        const stopSyncing = controller.start()
        stop = () => {
          stopListening()
          stopSyncing()
        }
        setSyncBackend(backend)
        setSyncController(controller)
      },
    )

    return () => {
      cancelled = true
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  
    async function saveHabitOrder(orderedIds: string[]) {
    setError('')
    setSuccess('')

    try {
      await reorderHabits(orderedIds)
      await loadHabits()
      setSuccess(t.habitList.orderSaved)
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : t.habitList.orderFailed,
      )
    } finally {
      setDraggedHabitId(null)
    }
  }

  async function handleMoveHabit(
    habitId: string,
    direction: -1 | 1,
  ) {
    const activeHabits = habits.filter((habit) => !habit.archived)
    // Moves past the next habit shown: "App opened" (hidden) keeps its place.
    const shown = activeHabits.filter((habit) => habit.id !== appOpensHabitId)
    const currentIndex = shown.findIndex(
      (habit) => habit.id === habitId,
    )

    const targetIndex = currentIndex + direction

    if (
      currentIndex === -1 ||
      targetIndex < 0 ||
      targetIndex >= shown.length
    ) {
      return
    }

    // The saved order lists every active habit, the hidden one included.
    const orderedIds = activeHabits.map((habit) => habit.id)
    const from = orderedIds.indexOf(habitId)
    const to = orderedIds.indexOf(shown[targetIndex].id)

    ;[orderedIds[from], orderedIds[to]] = [orderedIds[to], orderedIds[from]]

    await saveHabitOrder(orderedIds)
  }

  async function handleMoveSleep(direction: -1 | 1) {
    const shownCount = habits.filter((habit) => !habit.archived && habit.id !== appOpensHabitId).length
    const next = movedSleepPlace(sleepPlace, shownCount, direction)
    setSleepPlace(next)
    try {
      await saveSleepPlace(next)
    } catch (caughtError) {
      console.error('Failed to save the sleep logger place:', caughtError)
      setError(t.app.errors.unexpected)
    }
  }

  function handleHabitDragStart(
    habitId: string,
    event: DragEvent<HTMLButtonElement>,
  ) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', habitId)
    setDraggedHabitId(habitId)
  }

  async function handleHabitDrop(
    targetHabitId: string,
    event: DragEvent<HTMLElement>,
  ) {
    event.preventDefault()

    const draggedId =
      event.dataTransfer.getData('text/plain') || draggedHabitId

    if (!draggedId || draggedId === targetHabitId) {
      setDraggedHabitId(null)
      return
    }

    const orderedIds = habits
      .filter((habit) => !habit.archived)
      .map((habit) => habit.id)

    const sourceIndex = orderedIds.indexOf(draggedId)
    const targetIndex = orderedIds.indexOf(targetHabitId)

    if (sourceIndex === -1 || targetIndex === -1) {
      setDraggedHabitId(null)
      return
    }

    orderedIds.splice(sourceIndex, 1)
    orderedIds.splice(targetIndex, 0, draggedId)

    await saveHabitOrder(orderedIds)
  }

  // Phone app: keep the hourly screen-time capture scheduled (Usage access
  // on and not turned off by the user). Loaded on demand; never blocks.
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return
    // Screen time off on this device (switch or feature): never start it.
    if (!isDeviceImportOn('screenTime')) return
    import('./screenTime/usageStatsPlugin')
      .then((plugin) => plugin.ensureUsageCapture())
      .catch((caughtError: unknown) => console.error('Could not start screen-time saving:', caughtError))
  }, [])

  useEffect(() => {
    let cancelled = false

    Promise.all([
      getAllHabits(),
      getActiveStopwatches(),
      loadDisplayTimezone(),
      getAppOpensHabitId(),
      loadSleepPlace(),
    ])
      .then(([storedHabits, timers, storedDisplayTimezone, appOpensId, storedSleepPlace]) => {
        if (!cancelled) {
          setHabits(storedHabits)
          setAppOpensHabitId(appOpensId)
          setSleepPlace(storedSleepPlace)
          setActiveTimers(timers)
          setDisplayTimezone(storedDisplayTimezone)
        }
      })
      .catch((caughtError: unknown) => {
        console.error('Failed to load application data:', caughtError)

        if (!cancelled) {
          setError(messages().app.errors.loadAppData)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

useEffect(() => {
  const intervalId = window.setInterval(() => {
    setNow(Date.now())
  }, 1000)

  return () => {
    window.clearInterval(intervalId)
  }
}, [])

  function resetForm() {
    editLoad.current += 1
    setForm(INITIAL_FORM)
    setEditingRule(null)
    setFormReminders([])
    setEditingHabit(null)
    setHabitFormOpen(false)
    setError('')
  }

  function startEditing(habit: Habit) {
    setEditingHabit(habit)
    // On phones the form is below the habits: bring it into view.
    window.setTimeout(() => {
      document.getElementById('habit-name')?.closest('section')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    }, 0)

    setForm({
      name: habit.name,
      type: habit.type,
      unit: habit.unit ?? '',
      labelOptions: habit.labelOptions?.join(', ') ?? '',
      color: habit.color,
      dailyAggregation: habit.type === 'number' ? habit.dailyAggregation : 'sum',
      target:
        habit.type === 'number' && habit.target !== null ? String(habit.target) : '',
      emptyDayZero: false,
      emptyDayFrom: '',
    })
    setEditingRule(null)
    setFormReminders(remindersOf(loadCheckInSettings(), habit.id))
    void loadEmptyDayRuleForm(habit)

    setError('')
    setSuccess('')
  }

  /** Fills the "A day with no entry counts as 0" part of the edit form. */
  async function loadEmptyDayRuleForm(habit: Habit) {
    const token = ++editLoad.current
    try {
      const [rules, first] = await Promise.all([loadEmptyDayRules(), firstEntryDate(habit.id, displayTimezone)])
      if (token !== editLoad.current) return
      const rule = rules[habit.id] ?? null
      const from = rule?.from ?? defaultEmptyDayStart(first, displayToday(displayTimezone))
      setEditingRule(rule)
      setForm((current) => ({ ...current, emptyDayZero: rule !== null, emptyDayFrom: formatDateDMY(from) }))
    } catch (caughtError) {
      if (token !== editLoad.current) return
      setError(caughtError instanceof Error ? caughtError.message : t.app.errors.unexpected)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setError('')
    setSuccess('')
    setSaving(true)

    let input: CreateHabitInput
    let emptyDayRule: EmptyDayRule | null = null

    try {
      input = habitInputFromForm(form)
      if (editingHabit) emptyDayRule = emptyDayRuleFromForm(form, editingRule)
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t.app.errors.unexpected)
      setSaving(false)
      return
    }

    let reminderFailed = false
    try {
      let savedId: string
      if (editingHabit) {
        await updateHabitAndEmptyDayRule(editingHabit.id, input, emptyDayRule)
        savedId = editingHabit.id
        setSuccess(t.habitList.updated)
      } else {
        savedId = (await createHabit(input)).id
        setSuccess(t.habitList.created)
      }

      if (remindersAvailable) {
        const saved = await db.habits.get(savedId)
        try {
          const next = saved ? await saveHabitReminders(saved, checkInHabits([saved]).length > 0 || saved.archived ? formReminders : []) : 'unchanged'
          if (typeof next === 'number' && loadCheckInSettings().enabled) {
            setSuccess(`${editingHabit ? t.habitList.updated : t.habitList.created} ${t.checkIns.reminders.nextCheckIn(localText(next))}`)
          }
        } catch (reminderError) {
          console.error('Reminders could not be saved on the phone:', reminderError)
          reminderFailed = true
        }
      }

      resetForm()
      if (reminderFailed) setError(t.checkIns.reminders.phoneFailed)
      await loadHabits()
    } catch (caughtError) {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : t.app.errors.unexpected

      setError(message)
    } finally {
      setSaving(false)
    }
  }

  async function handleArchive(habit: Habit) {
    setError('')
    setSuccess('')

    if (!habit.archived && activeTimers.some(
      (timer) => timer.habitId === habit.id,
    )) {
      setError(
        t.habitList.stopBeforeArchiving,
      )
      return
    }

    try {
      await setHabitArchived(habit.id, !habit.archived)
      await loadHabits()

      setSuccess(
        habit.archived
          ? t.habitList.restored
          : t.habitList.archived,
      )
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : t.habitList.updateFailed,
      )
    }
  }

  async function handleDelete(habit: Habit) {
    if (activeTimers.some(
      (timer) => timer.habitId === habit.id,
    )) {
      setError(
        t.habitList.stopBeforeDeleting,
      )
      return
    }

    // Confirmed on the habit card (InlineConfirm).
    setError('')
    setSuccess('')

    try {
      await deleteHabit(habit.id)

      if (editingHabit?.id === habit.id) {
        resetForm()
      }

      await loadHabits()
      setSuccess(t.habitList.deleted)
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : t.habitList.deleteFailed,
      )
    }
  }

  async function handleStartStopwatch(habit: Habit) {
    setError('')
    setSuccess('')
    setActionHabitId(habit.id)

    try {
      await startStopwatch(habit.id)
      await loadActiveTimers()

      setSuccess(t.stopwatch.started(habit.name))
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : t.stopwatch.startFailed,
      )
    } finally {
      setActionHabitId(null)
    }
  }

  async function handleStopStopwatch(habit: Habit) {
    setError('')
    setSuccess('')
    setActionHabitId(habit.id)

    try {
      await stopStopwatch(habit.id)
      await loadActiveTimers()

      setSuccess(t.stopwatch.stopped(habit.name))
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : t.stopwatch.stopFailed,
      )
    } finally {
      setActionHabitId(null)
    }
  }

  async function handleCancelStopwatch(habit: Habit) {
    // Confirmed on the habit card (InlineConfirm).
    setError('')
    setSuccess('')
    setActionHabitId(habit.id)

    try {
      await cancelStopwatch(habit.id)
      await loadActiveTimers()

      setSuccess(t.stopwatch.cancelled(habit.name))
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : t.stopwatch.cancelFailed,
      )
    } finally {
      setActionHabitId(null)
    }
  }
  
  // Errors are shown next to the entry form inside the habit card.
  async function handleCreateEntry(
    input: CreateEntryInput,
  ): Promise<void> {
    setError('')
    setSuccess('')
    await createEntry(input)
  }

  // Several categories logged at once: one entry each, all or none.
  async function handleCreateEntries(
    inputs: CreateEntryInput[],
  ): Promise<void> {
    setError('')
    setSuccess('')
    await createEntries(inputs)
  }

  // Labels added or removed from a category habit's logging panel. Errors
  // (e.g. a label used by entries) are shown inside the habit card.
  async function handleUpdateLabelOptions(
    habit: Habit,
    labelOptions: string[],
  ): Promise<void> {
    setError('')
    setSuccess('')
    const updated = await updateHabit(habit.id, { labelOptions })

    // Keep an open Edit form for this habit in step, so saving the form
    // later does not undo the change.
    if (editingHabit?.id === habit.id) {
      setEditingHabit(updated)
      setForm((current) => ({
        ...current,
        labelOptions: updated.labelOptions?.join(', ') ?? '',
      }))
    }

    await loadHabits()
  }

  // Data Logging's habits: without "App opened", whose values the app enters itself.
  const loggingHabits = habits.filter((habit) => habit.id !== appOpensHabitId)
  const activeHabits = loggingHabits.filter((habit) => !habit.archived)

  const visibleHabits = showArchived
    ? loggingHabits.filter((habit) => habit.archived)
    : activeHabits

  // Progressive disclosure (UX audit 2026-12-01): the form shows when asked
  // for, when editing, and while there is no habit to log yet.
  const showHabitForm = editingHabit !== null || habitFormOpen || (!loading && activeHabits.length === 0)

  // The sleep logger among the active habits (last by default; ↑ ↓ move it),
  // except where Health Connect brings the sleep (then in its Settings panel).
  const sleepIndex = sleepLoggerIndex(sleepPlace, activeHabits.length)
  function withSleepLogger(cards: ReactNode[]): ReactNode[] {
    if (showArchived || healthConnectSleep) return cards
    const sleepCard = (
      <SleepLogger
        key="sleep-logger"
        onCreateSleep={async (input) => {
          setError('')
          setSuccess('')
          await createManualSleepSession(input)
        }}
        move={activeHabits.length > 0 ? {
          onUp: () => void handleMoveSleep(-1),
          onDown: () => void handleMoveSleep(1),
          canUp: sleepIndex > 0,
          canDown: sleepIndex < activeHabits.length,
        } : undefined}
      />
    )
    return [...cards.slice(0, sleepIndex), sleepCard, ...cards.slice(sleepIndex)]
  }

  // A page whose feature is turned off: Goals → Dashboard overview, CRM → Log.
  const shownPage: Page = shownPageFor(page, features)
  const section: Section = sectionOf(shownPage)

  // Checked each time the Log page is shown (access may have been given in Settings meanwhile).
  useEffect(() => {
    if (shownPage !== 'logging') return
    let cancelled = false
    void isHealthConnectSleepReady().then((ready) => {
      if (!cancelled) setHealthConnectSleep(ready)
    })
    return () => {
      cancelled = true
    }
  }, [shownPage])

  // The sub-tab shown in Log and in Dashboard is remembered on this device.
  useEffect(() => {
    const tabs = loadSubTabs()
    const next = rememberPage(shownPage, tabs)
    if (next !== tabs) saveSubTabs(next)
  }, [shownPage])

  function openSection(target: Section) {
    setPage(pageForSection(target, loadSubTabs(), features))
  }

  if (welcome === 'checking') return null
  if (welcome === 'show') {
    return (
      <WelcomeScreen
        database={db}
        onDone={(how) => {
          // Starter or demo habits were just created: load them.
          reloadAfterExternalChange()
          // Demo data: open the review sheet of the last full quarter (batch 2026-12-07).
          if (how === 'demo') setPage('review')
          setWelcome('no')
        }}
      />
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* The offline service worker is only for the web version: inside
          the Android app the files are already on the phone. */}
      {!Capacitor.isNativePlatform() && <UpdateBanner />}

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {t.app.name}
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              {t.app.tagline}
            </p>
          </div>

          {/* One row, also on phones (user request 2026-12-03); sideways
              scrolling only as a fallback on very narrow screens. */}
          <div className="flex flex-col gap-2">
            <nav
              aria-label={t.app.mainNavigation}
              className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:gap-2 sm:overflow-visible sm:px-0 sm:pb-0"
            >
              <NavigationButton active={section === 'log'} onClick={() => openSection('log')}>
                {t.app.nav.logging}
              </NavigationButton>

              <NavigationButton active={section === 'dashboard'} onClick={() => openSection('dashboard')}>
                {t.app.nav.dashboard}
              </NavigationButton>

              {features.crm && (
                <NavigationButton active={section === 'crm'} onClick={() => openSection('crm')}>
                  {t.app.nav.crm}
                </NavigationButton>
              )}

              {/* Gear only on phones; the name stays readable by screen readers. */}
              <NavigationButton active={section === 'data'} onClick={() => openSection('data')}>
                <GearIcon />
                <span className="sr-only sm:not-sr-only">{t.app.nav.data}</span>
              </NavigationButton>
            </nav>

            {section === 'log' && (
              <nav aria-label={t.app.logNavigation} className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:gap-1.5 sm:px-0 sm:pb-0">
                <NavigationButton variant="sub" active={shownPage === 'logging'} onClick={() => setPage('logging')}>
                  {t.app.nav.logging}
                </NavigationButton>
                <NavigationButton variant="sub" active={shownPage === 'log'} onClick={() => setPage('log')}>
                  {t.app.nav.log}
                </NavigationButton>
              </nav>
            )}

            {section === 'dashboard' && (
              <nav aria-label={t.app.dashboardNavigation} className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:gap-1.5 sm:px-0 sm:pb-0">
                <NavigationButton variant="sub" active={shownPage === 'dashboard'} onClick={() => setPage('dashboard')}>
                  {t.app.nav.overview}
                </NavigationButton>
                <NavigationButton variant="sub" active={shownPage === 'analysis'} onClick={() => setPage('analysis')}>
                  {t.app.nav.analysis}
                </NavigationButton>
                {features.goals && (
                  <NavigationButton variant="sub" active={shownPage === 'goals'} onClick={() => setPage('goals')}>
                    {t.app.nav.goals}
                  </NavigationButton>
                )}
                <NavigationButton variant="sub" active={shownPage === 'review'} onClick={() => setPage('review')}>
                  {t.app.nav.review}
                </NavigationButton>
              </nav>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <DemoDataNotice database={db} variant="banner" onRemoved={reloadAfterExternalChange} />
        {autoImportMessage && (
          <div role="status" className="mb-6 flex items-start justify-between gap-3 rounded-lg bg-green-50 p-3 text-sm text-green-700">
            <span>{autoImportMessage}</span>
            <button
              type="button"
              onClick={() => setAutoImportMessage('')}
              className="rounded px-2 font-medium hover:underline"
              aria-label={t.app.closeMessage}
            >
              ×
            </button>
          </div>
        )}

        {(error || success) && (
          <div className="mb-6 space-y-2">
            {error && (
              <p
                role="alert"
                className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
              >
                {error}
              </p>
            )}

            {success && (
              <p
                role="status"
                className="rounded-lg bg-green-50 p-3 text-sm text-green-700"
              >
                {success}
              </p>
            )}
          </div>
        )}

        {shownPage === 'logging' && (
          <section>
            <PageHeading
              title={t.app.pages.logging.title}
              description={t.app.pages.logging.description}
            />

            {features.voice && Capacitor.getPlatform() === 'android' && (
              <VoiceLogPanel
                habits={activeHabits}
                startRequest={voiceStartRequest}
                showButton={showVoiceButton}
                onSave={async (inputs, nights) => {
                  setError('')
                  setSuccess('')
                  await saveVoiceLog(inputs, nights)
                }}
              />
            )}

            <div className={showHabitForm ? 'grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]' : ''}>
              {showHabitForm && (
                <HabitForm
                  form={form}
                  setForm={setForm}
                  editingHabit={editingHabit}
                  saving={saving}
                  onSubmit={handleSubmit}
                  onCancel={resetForm}
                  canCancel={editingHabit !== null || habitFormOpen}
                  reminders={{
                    available: remindersAvailable,
                    reminders: formReminders,
                    onChange: setFormReminders,
                    others: remindersAvailable ? otherReminders(editingHabit?.id ?? '') : [],
                    checkInsOn: remindersAvailable && loadCheckInSettings().enabled,
                    today: displayToday(displayTimezone),
                  }}
                />
              )}

              {/* Phones: the habits (logged every day) come before the form (used now and then). */}
              <section className="order-first rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:order-none">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">
                      {t.habitList.title}
                    </h2>

                    <p className="mt-1 text-sm text-slate-500">
                      {t.habitList.total(loggingHabits.length)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {!showHabitForm && (
                      <button
                        type="button"
                        onClick={() => {
                          setSuccess('')
                          setHabitFormOpen(true)
                          window.setTimeout(() => document.getElementById('habit-name')?.focus(), 0)
                        }}
                        className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
                      >
                        {t.habitList.newHabit}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowArchived(!showArchived)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50"
                    >
                      {showArchived ? t.habitList.showActive : t.habitList.showArchived}
                    </button>
                  </div>
                </div>

                <div className="mt-5 space-y-3">
                  {loading ? (
                    <p className="py-8 text-center text-sm text-slate-500">
                      {t.app.loading.habits}
                    </p>
                  ) : (
                    <>
                    {visibleHabits.length === 0 && (
                    <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                      {showArchived
                        ? t.habitList.noArchived
                        : t.habitList.noHabits}
                    </p>
                    )}
                    {withSleepLogger(visibleHabits.map((habit) => (
                      <HabitCard
                        key={habit.id}
                        habit={habit}
                        activeTimer={activeTimers.find(
                          (timer) => timer.habitId === habit.id,
                        )}
                        now={now}
                        displayTimezone={displayTimezone}
                        busy={actionHabitId === habit.id}
                        position={activeHabits.findIndex(
                          (item) => item.id === habit.id,
                        )}
                        totalActiveHabits={activeHabits.length}
                        dragged={draggedHabitId === habit.id}
                        onEdit={startEditing}
                        onArchive={handleArchive}
                        onDelete={handleDelete}
                        onStart={handleStartStopwatch}
                        onStop={handleStopStopwatch}
                        onCancel={handleCancelStopwatch}
                        onCreateEntry={handleCreateEntry}
                        onCreateEntries={handleCreateEntries}
                        onUpdateLabelOptions={handleUpdateLabelOptions}
                        onMoveUp={() =>
                          void handleMoveHabit(habit.id, -1)
                        }
                        onMoveDown={() =>
                          void handleMoveHabit(habit.id, 1)
                        }
                        onDragStart={(event) =>
                          handleHabitDragStart(habit.id, event)
                        }
                        onDrop={(event) =>
                          void handleHabitDrop(habit.id, event)
                        }
                        onDragEnd={() => setDraggedHabitId(null)}
                      />
                    )))}
                    </>
                  )}
                </div>
              </section>
            </div>
          </section>
        )}

        {shownPage === 'dashboard' && (
          <section>
            <PageHeading
              title={t.app.pages.dashboard.title}
              description={t.app.pages.dashboard.description}
            />

            <Suspense
              fallback={
                <p className="py-8 text-center text-sm text-slate-500">
                  {t.app.loading.dashboard}
                </p>
              }
            >
              <Dashboard key={restoreCount} onHabitsReordered={() => void loadHabits()} />
            </Suspense>
          </section>
        )}

        {shownPage === 'analysis' && (
          <section>
            <PageHeading
              title={t.app.pages.analysis.title}
              description={t.app.pages.analysis.description}
            />

            <Suspense
              fallback={
                <p className="py-8 text-center text-sm text-slate-500">
                  {t.app.loading.analysis}
                </p>
              }
            >
              <AnalysisPage key={restoreCount} />
            </Suspense>
          </section>
        )}

        {shownPage === 'log' && (
          <section>
            <PageHeading
              title={t.app.pages.log.title}
              description={t.app.pages.log.description}
            />

            <PersonalDataLog displayTimezone={displayTimezone} />
          </section>
        )}

        {shownPage === 'goals' && (
          <Suspense
            fallback={
              <p className="py-8 text-center text-sm text-slate-500">
                {t.app.loading.goals}
              </p>
            }
          >
            <GoalsPage dataVersion={restoreCount} onHabitsChanged={() => void loadHabits()} />
          </Suspense>
        )}

        {shownPage === 'review' && (
          <section>
            <PageHeading title={t.app.pages.review.title} description={t.app.pages.review.description} />
            <Suspense
              fallback={
                <p className="py-8 text-center text-sm text-slate-500">
                  {t.app.loading.review}
                </p>
              }
            >
              <ReviewPage key={restoreCount} />
            </Suspense>
          </section>
        )}

        {shownPage === 'crm' && (
          <Suspense
            fallback={
              <p className="py-8 text-center text-sm text-slate-500">
                {t.app.loading.contacts}
              </p>
            }
          >
            {/* No reload key (it would reset unsaved edits): the page reloads
                its data in place when dataVersion changes (sync, restore). */}
            <CrmPage displayTimezone={displayTimezone} dataVersion={restoreCount} />
          </Suspense>
        )}

        {shownPage === 'data' && (
          <SettingsDataPage
            syncBackend={syncBackend}
            syncController={syncController}
            displayTimezone={displayTimezone}
            setDisplayTimezone={setDisplayTimezone}
            restoreCount={restoreCount}
            setRestoreCount={setRestoreCount}
            reloadAfterExternalChange={reloadAfterExternalChange}
            loadHabits={loadHabits}
            loadActiveTimers={loadActiveTimers}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          {t.app.footer}
        </div>
      </footer>
    </div>
  )
}

export default App

