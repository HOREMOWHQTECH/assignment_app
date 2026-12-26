// Optimistic logging plumbing shared by every data-logging mutation
// (messages, prayer, fasting, books, Bible, souls, goals/dashboard,
// challenge check-in): snapshot the affected caches, apply the change
// instantly, roll the snapshot back + show an error toast on failure.
// Offline creates resolve as { queued: true } from the API client —
// those keep the optimistic state (the entry is in the offline queue
// with a stable Idempotency-Key and syncs on reconnect).

import { applyReportDelta } from '../lib/optimistic.js'
import { errorMessage } from './client.js'

let toastTimer = null

// Error toast: one reusable live-region element, pure dark pill.
export function showErrorToast(message) {
  if (typeof document === 'undefined') return
  let toast = document.getElementById('app-toast')
  if (!toast) {
    toast = document.createElement('div')
    toast.id = 'app-toast'
    toast.setAttribute('role', 'alert')
    toast.setAttribute('aria-live', 'assertive')
    document.body.appendChild(toast)
  }
  toast.textContent = message
  toast.classList.add('on')
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toast.classList.remove('on'), 4200)
}

export const newClientId = () =>
  window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : `web-${Date.now()}-${Math.random().toString(36).slice(2)}`

const clone = (value) =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value))

// Snapshot every cache matching the given query-key prefixes so a
// failed mutation can restore exactly what was there.
export function snapshotCaches(queryClient, prefixes) {
  const snapshot = []
  for (const prefix of prefixes) {
    for (const [queryKey, data] of queryClient.getQueriesData({ queryKey: prefix })) {
      snapshot.push([queryKey, clone(data)])
    }
  }
  return snapshot
}

export function restoreCaches(queryClient, snapshot) {
  for (const [queryKey, data] of snapshot || []) {
    queryClient.setQueryData(queryKey, data)
  }
}

// KPI-bearing caches: report summary (detail pages) + every dashboard
// event cache (hero/conferences/assignments/goal).
export const KPI_PREFIXES = [['reports', 'summary'], ['dashboard']]

export function applyKpiDelta(queryClient, componentKey, deltaFor) {
  for (const prefix of KPI_PREFIXES) {
    queryClient.setQueriesData({ queryKey: prefix }, (old) =>
      old ? applyReportDelta(old, componentKey, deltaFor) : old,
    )
  }
}

export function invalidateKpi(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['reports', 'summary'] })
  queryClient.invalidateQueries({ queryKey: ['dashboard'] })
}

// Standard onMutate/onError pair. `apply` performs the optimistic
// cache writes; returns the rollback context. Cancel in-flight
// refetches first so a late response cannot overwrite the optimistic
// state (or resurrect it after rollback).
export async function beginOptimistic(queryClient, prefixes, apply) {
  await Promise.all(
    prefixes.map((prefix) => queryClient.cancelQueries({ queryKey: prefix })),
  )
  const snapshot = snapshotCaches(queryClient, prefixes)
  apply()
  return { snapshot }
}

export function rollbackOptimistic(queryClient, context, error, fallbackMessage) {
  restoreCaches(queryClient, context?.snapshot)
  showErrorToast(errorMessage(error) || fallbackMessage || 'Could not save. Please try again.')
}
