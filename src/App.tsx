import { db, auth, tracker as trackerService } from '@/runtime/appRuntime'
import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useInvisibleRouter, type AppView } from '@/hooks/useInvisibleRouter'
import { motion, AnimatePresence } from 'framer-motion'
import { Plus, List, Calendar, SignOut, TrendUp, Gear } from '@phosphor-icons/react'

import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { v4 as uuidv4 } from 'uuid'

import { PainEntry, BODY_LOCATIONS } from '@/types/pain-entry'
import type { Tracker, TrackerPresetId } from '@/types/tracker'
import type { FieldValues } from '@/types/tracker-fields'
import { PainEntryForm } from '@/components/PainEntryForm'
import { QuickLog } from '@/components/QuickLog'
import { HorizonView } from '@/components/HorizonView'
import { useLook } from '@/hooks/use-look'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PainEntryCard } from '@/components/PainEntryCard'
import { VirtualizedEntryList, SimpleEntryList } from '@/components/VirtualizedEntryList'
import { EmptyState } from '@/components/EmptyState'
import { AuthForm } from '@/components/AuthForm'
import { TrackerSelector } from '@/components/TrackerSelector'
import { WelcomeScreen } from '@/components/WelcomeScreen'
import { Dashboard } from '@/components/Dashboard'
import { filterEntriesByDateRange, filterEntriesByLocation } from '@/lib/pain-utils'
import { getTrackerConfig } from '@/types/tracker-config'
import type { AuthUser } from '@/ports/AuthPort'
import { AnalyticsDashboard } from '@/components/analytics'
import { ThemeSwitcher } from '@/components/ThemeSwitcher'
import { AccountSettings } from '@/components/AccountSettings'
import { PrivacyPolicy, TermsOfService } from '@/components/legal'
import { HelpCenter } from '@/components/help'
import { AuthExpiredDialog } from '@/components/AuthExpiredDialog'
import { AuthConfirm } from '@/components/AuthConfirm'
import { ResetPassword } from '@/components/ResetPassword'

// Supabase auth hook
import { useSupabaseAuth, type UseAuthResult } from '@/hooks/useAuth'
import { hasAuthHashParams, markSessionPersistent } from '@/lib/sessionPersistence'
import { fetchAllTrackerEntries } from '@/lib/paginatedFetch'

// Offline support hooks
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { useOfflineQueue } from '@/hooks/useOfflineQueue'
import { createSyncController, mergeEntriesWithQueue, type SyncResult } from '@/services/syncService'

/**
 * Inner app content - receives auth state from wrapper
 */
interface AppContentProps {
  authState: UseAuthResult;
}

function AppContent({ authState }: AppContentProps) {
  const { user, isLoading: authLoading, signOut } = authState;

  // Invisible router - URL always stays '/' but back/forward works
  const { currentView, trackerId, navigate, currentState } = useInvisibleRouter();

  // Which log control and home view the active look (or the user's own choice) asks for
  const { logControl, homeView } = useLook()
  // Read by the one-shot landing decision in the tracker loader, which must not
  // re-run when these change.
  const homeViewRef = useRef(homeView)
  homeViewRef.current = homeView
  const currentViewRef = useRef(currentView)
  currentViewRef.current = currentView

  const [entries, setEntries] = useState<PainEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [emailConfirmed, setEmailConfirmed] = useState(false)
  const [passwordRecoveryOpen, setPasswordRecoveryOpen] = useState(false)
  const [authExpiredOpen, setAuthExpiredOpen] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [updatingPassword, setUpdatingPassword] = useState(false)
  const [currentTracker, setCurrentTracker] = useState<Tracker | null>(null)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  // Multi-tracker and view state
  const [trackers, setTrackers] = useState<Tracker[]>([])
  const [trackersLoading, setTrackersLoading] = useState(true)
  // One-shot guard so the empty-state welcome redirect only fires on the first
  // tracker load per authenticated session, not on every navigation.
  const welcomeRedirectDone = useRef(false)
  const [allEntries, setAllEntries] = useState<PainEntry[]>([]) // For analytics cross-tracker view
  const [analyticsTracker, setAnalyticsTracker] = useState<Tracker | null>(null) // Which tracker to show analytics for (null = all)

  // Sync currentTracker when navigating to tracker view
  useEffect(() => {
    if (currentView === 'tracker' && trackerId && trackers.length > 0) {
      const tracker = trackers.find(t => t.id === trackerId);
      if (tracker && tracker.id !== currentTracker?.id) {
        setCurrentTracker(tracker);
      }
    }
  }, [currentView, trackerId, trackers, currentTracker?.id]);

  // Sync analyticsTracker when navigating to analytics view
  useEffect(() => {
    if (currentView === 'analytics' && trackers.length > 0) {
      if (trackerId) {
        const tracker = trackers.find(t => t.id === trackerId);
        if (tracker) setAnalyticsTracker(tracker);
      } else {
        setAnalyticsTracker(null); // All trackers
      }
    }
  }, [currentView, trackerId, trackers]);

  // Offline support - network status and queue management
  const { isOnline, wasOffline } = useNetworkStatus()
  const {
    queue: offlineQueue,
    addToQueue,
    removeFromQueue,
    updateStatus: updateQueueStatus,
    getPendingEntries,
    clearSynced,
    isInQueue,
  } = useOfflineQueue()
  const offlineQueueRef = useRef(offlineQueue)
  offlineQueueRef.current = offlineQueue

  // Create sync controller (stable reference)
  const [syncController] = useState(() => createSyncController())

  // Handle auth errors in URL hash (expired/invalid magic links)
  // This runs BEFORE the auth state handler to catch errors from failed link clicks
  useEffect(() => {
    const hashParams = new URLSearchParams(globalThis.location.hash.substring(1))
    const errorDescription = hashParams.get('error_description')
    const errorCode = hashParams.get('error_code')

    if (errorDescription) {
      // Decode the error message (URL-encoded)
      const message = decodeURIComponent(errorDescription.replace(/\+/g, ' '))

      // Check if this is an expired/invalid link error
      if (message.includes('expired') || message.includes('invalid') || errorCode === '403') {
        // Show recovery dialog
        setAuthExpiredOpen(true)
        toast.error('This sign-in link has expired or was already used.')
      } else {
        // Generic auth error
        toast.error(`Authentication error: ${message}`)
      }

      // Clean up the URL while preserving router history state
      globalThis.history.replaceState(globalThis.history.state, '', globalThis.location.pathname)
    }
  }, [])

  // Handle auth events (email confirmation, password recovery)
  useEffect(() => {
    const { unsubscribe } = auth.onAuthStateChange((event, session) => {
      // Handle email confirmation / magic link / OAuth hash callbacks
      if (event === 'SIGNED_IN' && session?.user) {
        const currentHash = globalThis.location.hash
        const hashParams = new URLSearchParams(currentHash.substring(1))
        if (hasAuthHashParams(currentHash)) {
          markSessionPersistent(true)
          if (hashParams.get('access_token') || hashParams.get('type') === 'signup') {
            setEmailConfirmed(true)
            toast.success('Email confirmed! You are now signed in.')
          }
          // Clean up the URL while preserving router history state
          globalThis.history.replaceState(globalThis.history.state, '', globalThis.location.pathname)
        }
      }

      if (event === 'PASSWORD_RECOVERY') {
        markSessionPersistent(true)
        // Show reset password dialog when Supabase triggers recovery event
        setPasswordRecoveryOpen(true)
        if (hasAuthHashParams(globalThis.location.hash)) {
          globalThis.history.replaceState(globalThis.history.state, '', globalThis.location.pathname)
        }
      } else if (event === 'SIGNED_OUT') {
        setEntries([])
        setEmailConfirmed(false)
      }
    })

    return () => unsubscribe()
  }, [])

  // Load all trackers once per authenticated session.
  // NOTE: This intentionally does NOT depend on currentView. Re-running on every
  // navigation caused a redundant DB round-trip per view change and could clobber
  // an optimistically-added tracker with a stale server read (read-after-write lag).
  useEffect(() => {
    if (!user) {
      setLoading(false)
      setTrackersLoading(false)
      setTrackers([])
      welcomeRedirectDone.current = false
      return
    }

    const loadTrackers = async () => {
      setTrackersLoading(true)
      const result = await trackerService.getTrackers()

      if (result.data) {
        setTrackers(result.data)

        // Only redirect to the welcome screen on the FIRST load for this session,
        // when the user has no trackers. A one-shot ref avoids re-triggering on
        // later navigations.
        if (!welcomeRedirectDone.current) {
          welcomeRedirectDone.current = true
          if (result.data.length === 0) {
            navigate({ view: 'welcome' })
            setCurrentTracker(null)
          } else if (homeViewRef.current === 'horizon' && currentViewRef.current === 'dashboard') {
            // Horizon home view: open on the main tracker, today against the usual,
            // instead of the tracker list. The list stays one tap away (the title).
            const main = result.data.find(t => t.is_default) ?? result.data[0]
            setCurrentTracker(main)
            navigate({ view: 'tracker', trackerId: main.id })
          }
        }
      }
      setTrackersLoading(false)
    }

    loadTrackers()
  }, [user, navigate])

  // Load ALL entries for analytics view (cross-tracker, paginated past 1,000-row cap)
  const loadAllEntries = useCallback(async () => {
    if (!user) return

    const { data, error } = await fetchAllTrackerEntries(db)

    if (error) {
      console.error('Failed to load all entries for analytics:', error)
      return
    }

    setAllEntries(data ?? [])
  }, [user])

  // Load entries when tracker changes
  useEffect(() => {
    if (!user || !currentTracker) {
      return
    }

    let cancelled = false

    const loadEntries = async () => {
      setLoading(true)
      const { data, error } = await fetchAllTrackerEntries(db, {
        trackerId: currentTracker.id,
      })

      if (cancelled) return

      if (error) {
        console.error(error)

        // Check for auth-related errors (deleted user, invalid token, etc.)
        const errorMsg = error.message?.toLowerCase() ?? ''
        if (
          errorMsg.includes('jwt') ||
          errorMsg.includes('token') ||
          errorMsg.includes('unauthorized') ||
          errorMsg.includes('auth') ||
          errorMsg.includes('permission') ||
          errorMsg.includes('row-level security')
        ) {
          toast.error('Session expired. Please sign in again.')
          await signOut()
          return
        }

        // Still show any locally queued offline entries for this tracker if server load failed
        const trackerQueue = offlineQueueRef.current.filter(
          q => q.entry.tracker_id === currentTracker.id
        )
        if (trackerQueue.length > 0) {
          setEntries(mergeEntriesWithQueue([], trackerQueue))
        }

        toast.error('Could not load entries')
        setLoading(false)
        return
      }

      const trackerQueue = offlineQueueRef.current.filter(
        q => q.entry.tracker_id === currentTracker.id
      )
      setEntries(mergeEntriesWithQueue(data ?? [], trackerQueue))
      setLoading(false)
    }

    loadEntries()

    return () => {
      cancelled = true
    }
  }, [user, currentTracker, signOut])

  // Sync pending entries when coming back online
  useEffect(() => {
    // Only sync when we were offline and are now online
    if (!wasOffline || !isOnline || !user) return

    const pendingEntries = getPendingEntries()
    if (pendingEntries.length === 0) return

    // Handle sync completion - refresh entries and clean up queue
    const handleSyncComplete = (results: SyncResult[]) => {
      const successCount = results.filter(r => r.success).length
      const failCount = results.filter(r => !r.success).length

      // Remove successfully synced entries from queue
      results.filter(r => r.success).forEach(r => removeFromQueue(r.entryId))

      // Show summary toast
      if (successCount > 0 && failCount === 0) {
        toast.success(`${successCount} ${successCount === 1 ? 'entry' : 'entries'} synced`)
      } else if (successCount > 0 && failCount > 0) {
        toast.warning(`${successCount} synced, ${failCount} failed`)
      } else if (failCount > 0) {
        toast.error(`${failCount} ${failCount === 1 ? 'entry' : 'entries'} failed to sync`)
      }

      // Clear synced entries from queue
      clearSynced()
    }

    // Start background sync
    syncController.startSync(
      getPendingEntries,
      updateQueueStatus,
      handleSyncComplete
    )

    return () => {
      syncController.stopSync()
    }
  }, [wasOffline, isOnline, user, getPendingEntries, updateQueueStatus, removeFromQueue, clearSynced, syncController])

  const [showForm, setShowForm] = useState(false)
  const [editingEntry, setEditingEntry] = useState<PainEntry | null>(null)
  // Level carried from the quick-log keys into the full form ("Add detail")
  const [formStartLevel, setFormStartLevel] = useState<number | null>(null)
  const [dateFilter, setDateFilter] = useState<string | null>(null)
  const [locationFilter, setLocationFilter] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')

  // Helper to check if an error is auth-related
  const isAuthError = (error: Error | null): boolean => {
    if (!error?.message) return false
    const msg = error.message.toLowerCase()
    return (
      msg.includes('jwt') ||
      msg.includes('token') ||
      msg.includes('unauthorized') ||
      msg.includes('auth') ||
      msg.includes('permission') ||
      msg.includes('row-level security')
    )
  }

  // Handle auth errors by signing out
  const handleAuthError = useCallback(async () => {
    toast.error('Session expired. Please sign in again.')
    await signOut()
  }, [signOut])

  /**
   * Save a new entry. Resolves to the entry once it is stored on the server, or
   * null when it was queued for later sync or could not be saved, so callers can
   * offer Undo only for entries that really exist remotely.
   */
  const handleAddEntry = async (data: {
    intensity: number
    locations: string[]
    notes: string
    triggers: string[]
    hashtags: string[]
  }, options: { quiet?: boolean } = {}): Promise<PainEntry | null> => {
    if (!user) {
      toast.error('You must be signed in to add entries')
      return null
    }

    if (!currentTracker) {
      toast.error('Please select a tracker first')
      return null
    }

    const newEntry: PainEntry = {
      id: uuidv4(),
      user_id: user.id,
      tracker_id: currentTracker.id,
      timestamp: Date.now(),
      ...data,
    }

    // If offline, queue the entry for later sync
    if (!isOnline) {
      addToQueue(newEntry)
      setEntries(current => [newEntry, ...current])
      setShowForm(false)
      toast.info('Entry saved offline. Will sync when connected.')
      return null
    }

    const { error } = await db.insert<PainEntry>('tracker_entries', newEntry)

    if (error) {
      console.error(error)
      if (isAuthError(error)) {
        await handleAuthError()
        return null
      }
      // If online but insert failed, queue for retry
      addToQueue(newEntry)
      setEntries(current => [newEntry, ...current])
      setShowForm(false)
      toast.warning('Entry saved locally. Will retry sync.')
      return null
    }

    setEntries(current => [newEntry, ...current])
    setShowForm(false)
    if (!options.quiet) toast.success('Entry saved')
    return newEntry
  }

  /** Quick-log keys: save an entry that has only a level, and offer Undo. */
  const handleQuickLog = async (level: number) => {
    const saved = await handleAddEntry(
      { intensity: level, locations: [], notes: '', triggers: [], hashtags: [] },
      { quiet: true },
    )
    if (!saved) return
    toast.success(`Saved ${level}`, {
      action: { label: 'Undo', onClick: () => { void handleDeleteEntry(saved.id) } },
    })
  }

  const handleEditEntry = (entry: PainEntry) => {
    // Ensure we're on the tracker view — edit form only renders when currentView === 'tracker'
    const tracker = trackers.find(t => t.id === entry.tracker_id)
    if (tracker) {
      setCurrentTracker(tracker)
      navigate({ view: 'tracker', trackerId: tracker.id })
    }
    setEditingEntry(entry)
    setShowForm(true)
  }

  const handleUpdateEntry = async (data: {
    intensity: number
    locations: string[]
    notes: string
    triggers: string[]
    hashtags: string[]
    field_values?: FieldValues
  }) => {
    if (!editingEntry) return

    const updatedEntry: PainEntry = {
      ...editingEntry,
      ...data,
    }

    const { error } = await db.update<PainEntry>('tracker_entries', { id: editingEntry.id }, {
      intensity: data.intensity,
      locations: data.locations,
      notes: data.notes,
      triggers: data.triggers,
      hashtags: data.hashtags,
      field_values: data.field_values,
    })

    if (error) {
      console.error(error)
      if (isAuthError(error)) {
        await handleAuthError()
        return
      }
      toast.error('Could not update entry')
      return
    }

    setEntries(current =>
      current.map(entry =>
        entry.id === editingEntry.id ? updatedEntry : entry
      )
    )
    setShowForm(false)
    setEditingEntry(null)
    toast.success('Entry updated')
  }

  const handleDeleteEntry = async (id: string) => {
    const queued = isInQueue(id)
    if (queued) {
      // Remove from offline queue immediately so background sync cannot resurrect it
      removeFromQueue(id)
      if (!isOnline) {
        setEntries(current => current.filter(entry => entry.id !== id))
        toast.success('Entry deleted')
        return
      }
    }

    const { error } = await db.delete('tracker_entries', { id })

    if (error) {
      console.error(error)
      if (isAuthError(error)) {
        await handleAuthError()
        return
      }
      if (queued) {
        // Entry was never confirmed synced on the server; local removal already succeeded
        setEntries(current => current.filter(entry => entry.id !== id))
        toast.success('Entry deleted')
        return
      }
      toast.error('Could not delete entry')
      return
    }

    setEntries(current => current.filter(entry => entry.id !== id))
    toast.success('Entry deleted')
  }

  const filteredEntries = useMemo(() => {
    if (!entries) return []

    // Get set of pending entry IDs from offline queue
    const pendingIds = new Set(
      offlineQueue
        .filter(q => q.status === 'pending' || q.status === 'syncing' || q.status === 'failed')
        .map(q => q.entry.id)
    )

    // Mark entries that are pending sync
    let filtered: Array<PainEntry & { isPending?: boolean }> = entries.map(entry => ({
      ...entry,
      isPending: pendingIds.has(entry.id),
    }))

    if (dateFilter) {
      filtered = filterEntriesByDateRange(filtered, parseInt(dateFilter, 10))
    }

    if (locationFilter) {
      filtered = filterEntriesByLocation(filtered, locationFilter)
    }

    if (searchTerm.trim()) {
      const query = searchTerm.toLowerCase()

      filtered = filtered.filter(entry => {
        const text = [
          entry.notes,
          (entry.triggers ?? []).join(' '),
          (entry.locations ?? []).join(' '),
          (entry.hashtags ?? []).map(tag => `#${tag}`).join(' '),
          String(entry.intensity),
        ]
          .join(' ')
          .toLowerCase()

        return text.includes(query)
      })
    }

    return filtered
  }, [entries, dateFilter, locationFilter, searchTerm, offlineQueue])

  const entryCount = entries?.length ?? 0

  // Quick keys suit trackers with the standard 1-10 level. Trackers built from custom
  // fields (schema v2) have no level control, so they keep their own form.
  const hasLevel = ((currentTracker as { schema_version?: number } | null)?.schema_version ?? 1) !== 2
  const showQuickLog = logControl === 'keys' && hasLevel
  // The horizon draws the 1-10 level against the usual, so it needs a level and at least one entry.
  const showHorizon = homeView === 'horizon' && hasLevel && entryCount > 0

  const handleSignOut = async () => {
    console.log('[App] Sign out clicked');
    try {
      await signOut()
      // Reset theme to system default on logout so new users get fresh experience
      localStorage.removeItem('theme')
      // Note: Keep 'baseline-theme-onboarded' flag - once user has seen theme picker on this device,
      // they don't need the tooltip again even after logout
      // Remove theme class from document to reset to default
      document.documentElement.classList.remove(
        'dark', 'zinc-light', 'zinc-dark', 'nature-light', 'nature-dark', 'rose-light', 'rose-dark'
      )
      toast.success('Signed out')
    } catch (err) {
      console.error('[App] Sign out exception:', err);
      toast.error('Sign out failed');
    }
  }

  const handlePasswordUpdate = async () => {
    if (!newPassword || newPassword.length < 8) {
      toast.error('Password must be at least 8 characters')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match')
      return
    }
    setUpdatingPassword(true)
    const { error } = await auth.updatePassword({ password: newPassword })
    setUpdatingPassword(false)
    if (error) {
      toast.error(error.message || 'Could not update password')
      return
    }
    markSessionPersistent(true)
    toast.success('Password updated successfully')
    setPasswordRecoveryOpen(false)
    setNewPassword('')
    setConfirmPassword('')
  }

  // Navigation handlers - use navigate() to update history state (URL stays '/')
  const handleGoHome = useCallback(() => {
    if (trackers.length === 0) {
      navigate({ view: 'welcome' })
    } else {
      navigate({ view: 'dashboard' })
    }
    setCurrentTracker(null)
  }, [trackers.length, navigate])

  const handleTrackerSelect = useCallback((tracker: Tracker) => {
    setCurrentTracker(tracker)
    navigate({ view: 'tracker', trackerId: tracker.id })
  }, [navigate])

  const handleTrackerCreated = useCallback((tracker: Tracker) => {
    console.log('[App] handleTrackerCreated called for', tracker.name, tracker.id);
    setTrackers(prev => [...prev, tracker])
    setCurrentTracker(tracker)
    navigate({ view: 'tracker', trackerId: tracker.id })
  }, [navigate])

  const handleShowAnalytics = useCallback(async () => {
    await loadAllEntries()
    setAnalyticsTracker(null) // Show all trackers
    navigate({ view: 'analytics' })
  }, [loadAllEntries, navigate])

  const handleShowTrackerAnalytics = useCallback(async (tracker: Tracker) => {
    await loadAllEntries()
    setAnalyticsTracker(tracker) // Show single tracker
    navigate({ view: 'analytics', trackerId: tracker.id })
  }, [loadAllEntries, navigate])

  // Listen for manual dev tracker creation events and update UI accordingly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (e: Event) => {
      try {
        const custom = e as CustomEvent;
        if (custom?.detail) {
          handleTrackerCreated(custom.detail as any);
        }
      } catch (err) {
        console.error('[App] dev event handler error:', err);
      }
    };

    window.addEventListener('__dev:trackerCreated', handler as EventListener);
    return () => window.removeEventListener('__dev:trackerCreated', handler as EventListener);
  }, [handleTrackerCreated]);

  const handleTrackerDeleted = useCallback((deletedTrackerId: string) => {
    setTrackers(prev => prev.filter(t => t.id !== deletedTrackerId))
    // If deleted the current tracker, reset and go to dashboard
    if (currentTracker?.id === deletedTrackerId) {
      setCurrentTracker(null)
      navigate({ view: 'dashboard' })
    }
  }, [currentTracker?.id, navigate])

  // Show loading while validating auth
  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-muted-foreground gap-2">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        <span>Validating session…</span>
      </div>
    )
  }

  // Show auth form if not signed in
  if (!user) {
    return (
      <>
        <Toaster />
        <AuthForm />
      </>
    )
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Loading your data…
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Skip to main content link for keyboard users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Skip to main content
      </a>
      <Toaster />

      {/* About Dialog */}
      <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-2xl">Baseline</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm text-muted-foreground">
            <p className="text-base text-foreground">
              Know your baseline, spot the changes.
            </p>
            <p className="text-xs text-muted-foreground/70">
              Beta
            </p>
            <p>
              Baseline helps you track anything that matters to your health and wellbeing.
              Whether it's chronic pain, mood, sleep, or custom trackers powered by AI —
              understanding your patterns is the first step to feeling better.
            </p>
            <div className="space-y-2">
              <h3 className="font-medium text-foreground">Features</h3>
              <ul className="list-disc list-inside space-y-1">
                <li>Track multiple health conditions with custom trackers</li>
                <li>AI-powered context generation for personalized tracking</li>
                <li>Visual insights with calendar and list views</li>
                <li>Tag entries with locations, triggers, and hashtags</li>
                <li>Private and secure — your data stays yours</li>
              </ul>
            </div>
            <div className="flex gap-4 text-xs pt-2 border-t">
              <button
                onClick={() => { setAboutOpen(false); navigate({ view: 'help' }); }}
                className="text-primary hover:underline"
              >
                Help & FAQ
              </button>
              <a
                href="mailto:support@baseline-app.com"
                className="text-primary hover:underline"
              >
                Contact Support
              </a>
            </div>
            <p className="text-xs">
              Made with care for people managing chronic conditions.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Password Recovery Dialog */}
      <Dialog open={passwordRecoveryOpen} onOpenChange={setPasswordRecoveryOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Reset your password</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <Input
                type="password"
                placeholder="New password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
              />
              <Input
                type="password"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
              />
              <div className="flex gap-2 justify-end">
                <Button variant="ghost" onClick={() => setPasswordRecoveryOpen(false)}>Cancel</Button>
                <Button onClick={handlePasswordUpdate} disabled={updatingPassword}>
                  {updatingPassword ? 'Updating…' : 'Update password'}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

      {/* Account Settings Dialog */}
      <AccountSettings
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        user={user}
        trackers={trackers}
        onAccountDeleted={handleSignOut}
      />

      {/* Auth Expired Dialog - shown when magic link fails */}
      <AuthExpiredDialog
        open={authExpiredOpen}
        onOpenChange={setAuthExpiredOpen}
      />

      {/* Email confirmed banner */}
      {emailConfirmed && (
        <div className="bg-green-500/10 border-b border-green-500/20 px-4 py-3 text-center">
          <p className="text-sm text-green-700 dark:text-green-400">
            ✅ Email confirmed! Welcome to Baseline.
          </p>
        </div>
      )}

      <header className="border-b bg-card/50 backdrop-blur-sm sticky top-0 z-10 overflow-hidden">
        <div className="container max-w-4xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="text-left">
              <div className="inline-flex items-start">
                <button
                  onClick={handleGoHome}
                  className="group transition-opacity cursor-pointer"
                >
                  <h1 className="text-3xl font-semibold text-foreground tracking-tight group-hover:underline underline-offset-4 decoration-primary/50 decoration-2">
                    Baseline
                  </h1>
                </button>
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => setAboutOpen(true)}
                        className="-mt-0.5 ml-1 w-5 h-5 rounded-full border border-primary/40 bg-primary/10 text-primary flex items-center justify-center text-[11px] font-semibold hover:bg-primary hover:text-primary-foreground hover:border-primary transition-all cursor-pointer"
                        aria-label="About Baseline"
                      >
                        i
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="max-w-[220px] text-xs">
                      <p>Track health patterns with AI-powered insights. Click for more info.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              <p className="text-muted-foreground mt-1">
                Know your baseline, spot the changes
              </p>
            </div>
            <div className="flex items-center gap-1">
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setSettingsOpen(true)}
                      aria-label="Account settings"
                    >
                      <Gear size={20} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    <p>Account settings</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <ThemeSwitcher />
              <Button
                variant="ghost"
                size="sm"
                onClick={handleSignOut}
                className="gap-2"
              >
                <SignOut size={18} />
                Sign Out
              </Button>
            </div>
          </div>

          {/* Tracker Selector - only show when in tracker view */}
          {currentView === 'tracker' && currentTracker && (
            <div className="flex items-center justify-between gap-3 sm:gap-4 min-w-0">
              <TrackerSelector
                currentTracker={currentTracker}
                onTrackerChange={handleTrackerSelect}
                onTrackerDeleted={handleTrackerDeleted}
                className="min-w-0 flex-1 max-w-[280px] sm:max-w-[320px]"
              />
              <Button
                variant="outline"
                size="icon"
                className="shrink-0 h-9 w-9 sm:h-auto sm:w-auto sm:px-3 sm:gap-2"
                onClick={() => handleShowTrackerAnalytics(currentTracker)}
                aria-label="View your progress"
              >
                <TrendUp size={16} />
                <span className="hidden sm:inline">Progress</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      {/* Main content with view transitions */}
      <div id="main-content" tabIndex={-1} className="outline-none">
      <AnimatePresence mode="wait">
        {/* Welcome screen for new users */}
        {currentView === 'welcome' && (
          <motion.div
            key="welcome"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <WelcomeScreen onTrackerCreated={handleTrackerCreated} />
          </motion.div>
        )}

        {/* Dashboard for returning users */}
        {currentView === 'dashboard' && (
          <motion.div
            key="dashboard"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <Dashboard
              trackers={trackers}
              onTrackerSelect={handleTrackerSelect}
              onTrackerCreated={handleTrackerCreated}
              onTrackerDeleted={handleTrackerDeleted}
              onShowAnalytics={handleShowAnalytics}
            />
          </motion.div>
        )}

        {/* Analytics view */}
        {currentView === 'analytics' && (
          <motion.div
            key="analytics"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <AnalyticsDashboard
              entries={allEntries}
              trackers={trackers}
              onBack={() => analyticsTracker ? navigate({ view: 'tracker', trackerId: analyticsTracker.id }) : navigate({ view: 'dashboard' })}
              onEntryEdit={handleEditEntry}
              onEntryDelete={handleDeleteEntry}
              currentTracker={analyticsTracker}
              onViewAllTrackers={handleShowAnalytics}
            />
          </motion.div>
        )}

        {/* Tracker view */}
        {currentView === 'tracker' && currentTracker && (
          <motion.div
            key="tracker"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <main className="container max-w-4xl mx-auto px-6 py-8 space-y-8">
              {showHorizon && !showForm && (
                <HorizonView tracker={currentTracker} entries={entries} />
              )}
              <AnimatePresence mode="wait">
                {showForm ? (
                  <motion.div
                    key="form"
                    initial={{ opacity: 0, y: -20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -20 }}
                    transition={{ duration: 0.2 }}
                  >
                    <PainEntryForm
                      tracker={currentTracker}
                      editEntry={editingEntry}
                      initialIntensity={formStartLevel}
                      onSubmit={editingEntry ? handleUpdateEntry : handleAddEntry}
                      onCancel={() => {
                        setShowForm(false)
                        setEditingEntry(null)
                        setFormStartLevel(null)
                      }}
                    />
                  </motion.div>
                ) : showQuickLog ? (
                  <motion.div
                    key="quick-log"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    <QuickLog
                      tracker={currentTracker}
                      entries={entries}
                      onSave={handleQuickLog}
                      onAddDetail={(level) => {
                        setFormStartLevel(level)
                        setShowForm(true)
                      }}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="button"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.2 }}
                  >
                    <Button
                      onClick={() => { setFormStartLevel(null); setShowForm(true) }}
                      size="lg"
                      className="w-full sm:w-auto gap-2 bg-accent hover:bg-accent/90 text-accent-foreground shadow-lg"
                    >
                <Plus size={20} weight="bold" />
                {getTrackerConfig(currentTracker?.preset_id as TrackerPresetId | null, currentTracker?.generated_config).addButtonLabel}
              </Button>
            </motion.div>
          )}
        </AnimatePresence>

        {entryCount > 0 && (
          <Tabs defaultValue="all" className="space-y-6">
            <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
              <TabsList className="bg-muted">
                <TabsTrigger value="all" className="gap-2">
                  <List size={18} />
                  All Entries
                </TabsTrigger>
                <TabsTrigger value="filter" className="gap-2">
                  <Calendar size={18} />
                  Filter
                </TabsTrigger>
                <TabsTrigger value="progress" className="gap-2">
                  <TrendUp size={18} />
                  Progress
                </TabsTrigger>
              </TabsList>

              {/* Search box */}
              <div className="w-full sm:max-w-xs">
                <Input
                  placeholder="Search notes, triggers, locations…"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
            </div>

            <TabsContent value="all" className="space-y-4 mt-6">
              {filteredEntries.length === 0 ? (
                <EmptyState tracker={currentTracker} />
              ) : filteredEntries.length > 50 ? (
                <VirtualizedEntryList
                  entries={filteredEntries}
                  tracker={currentTracker}
                  onDelete={handleDeleteEntry}
                  onEdit={handleEditEntry}
                  height="calc(100vh - 380px)"
                />
              ) : (
                <SimpleEntryList
                  entries={filteredEntries}
                  tracker={currentTracker}
                  onDelete={handleDeleteEntry}
                  onEdit={handleEditEntry}
                />
              )}
            </TabsContent>

            <TabsContent value="filter" className="space-y-6 mt-6">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Time Period</label>
                  <Select
                    value={dateFilter || 'all'}
                    onValueChange={value =>
                      setDateFilter(value === 'all' ? null : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="All time" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All time</SelectItem>
                      <SelectItem value="7">Last 7 days</SelectItem>
                      <SelectItem value="14">Last 14 days</SelectItem>
                      <SelectItem value="30">Last 30 days</SelectItem>
                      <SelectItem value="90">Last 90 days</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Location</label>
                  <Select
                    value={locationFilter || 'all'}
                    onValueChange={value =>
                      setLocationFilter(value === 'all' ? null : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="All locations" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All locations</SelectItem>
                      {BODY_LOCATIONS.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {filteredEntries.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-muted-foreground">
                    No entries match your filters. Try adjusting your criteria.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Showing {filteredEntries.length}{' '}
                    {filteredEntries.length === 1 ? 'entry' : 'entries'}
                  </p>
                  {filteredEntries.length > 50 ? (
                    <VirtualizedEntryList
                      entries={filteredEntries}
                      tracker={currentTracker}
                      onDelete={handleDeleteEntry}
                      onEdit={handleEditEntry}
                      height="calc(100vh - 480px)"
                    />
                  ) : (
                    <SimpleEntryList
                      entries={filteredEntries}
                      tracker={currentTracker}
                      onDelete={handleDeleteEntry}
                      onEdit={handleEditEntry}
                    />
                  )}
                </div>
              )}
            </TabsContent>

            <TabsContent value="progress" className="mt-6">
              <AnalyticsDashboard
                entries={entries}
                trackers={trackers}
                onBack={() => {}} // No-op since we're in a tab
                onEntryEdit={handleEditEntry}
                onEntryDelete={handleDeleteEntry}
                currentTracker={currentTracker}
                onViewAllTrackers={handleShowAnalytics}
                embedded
              />
            </TabsContent>
          </Tabs>
        )}

        {entryCount === 0 && !showForm && <EmptyState tracker={currentTracker} />}
            </main>
          </motion.div>
        )}

        {/* Privacy Policy */}
        {currentView === 'privacy' && (
          <motion.div
            key="privacy"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <PrivacyPolicy onBack={() => navigate({ view: 'dashboard' })} />
          </motion.div>
        )}

        {/* Terms of Service */}
        {currentView === 'terms' && (
          <motion.div
            key="terms"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <TermsOfService onBack={() => navigate({ view: 'dashboard' })} />
          </motion.div>
        )}

        {/* Help Center */}
        {currentView === 'help' && (
          <motion.div
            key="help"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <HelpCenter onBack={() => navigate({ view: 'dashboard' })} />
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      <footer className="border-t mt-16">
        <div className="container max-w-4xl mx-auto px-6 py-6 flex flex-col sm:flex-row gap-2 justify-center items-center text-sm text-muted-foreground">
          <span>Your data is stored securely and privately.</span>
          <span className="hidden sm:inline">·</span>
          <div className="flex gap-4">
            <button
              onClick={() => navigate({ view: 'privacy' })}
              className="hover:text-foreground hover:underline transition-colors"
            >
              Privacy
            </button>
            <button
              onClick={() => navigate({ view: 'terms' })}
              className="hover:text-foreground hover:underline transition-colors"
            >
              Terms
            </button>
          </div>
        </div>
      </footer>
    </div>
  )
}

/**
 * Main App Component
 * Uses Supabase for authentication and data
 */
function App() {
  const authState = useSupabaseAuth();

  // Handle /auth/confirm route for PKCE magic link verification
  // This path is used when users click magic links from email
  if (globalThis.location.pathname === '/auth/confirm') {
    return (
      <>
        <Toaster />
        <AuthConfirm
          onReturnToApp={() => {
            globalThis.location.href = '/'
          }}
        />
      </>
    )
  }

  // Handle /reset-password route for password reset flow
  // This path is used when users click password reset links from email
  if (globalThis.location.pathname === '/reset-password') {
    return (
      <>
        <Toaster />
        <ResetPassword
          onReturnToApp={() => {
            globalThis.location.href = '/'
          }}
        />
      </>
    )
  }

  return <AppContent authState={authState} />;
}

export default App
