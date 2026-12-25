// Shared API contract types (see docs/API_CONTRACT.md). Mobile mirrors these.
export interface DashboardUser {
  id: string
  name: string
  email: string
  /** Display label, e.g. "Leader". Use roleKey for logic. */
  role: string
  roleKey: 'member' | 'leader' | 'overseer' | 'admin'
  gender: 'female' | 'male' | ''
  chapter: string
  zone: string
  country: string
  state: string
  event: string
}

export interface ConferenceProgress {
  key: 'general' | 'women' | 'ministries' | 'youth'
  label: string
  role: 'leaders' | 'members'
  /** Required prayer minutes for the period (event-targets config). 0 = unset. */
  target: number
  /** Prayer minutes logged inside the period window. */
  logged: number
  remaining: number
  /** logged/target capped at 100; null when no target is configured (dash). */
  percent: number | null
  completed: boolean
  startDate: string
  endDate: string
  phase: 'upcoming' | 'active' | 'ended'
}

export interface DashboardAssignment {
  key: 'prayers' | 'bible-reading' | 'commentary' | 'soul-winning' | 'fasting' | 'book-reading'
  label: string
  path: string
  logged: number
  target: number
  unit: string
  percent: number | null
  statusText: string
  lastLoggedAt: string | null
}

export interface DashboardResponse {
  user: DashboardUser
  goal: { percent: number | null; grade: string; belowGoal: boolean; message: string }
  streak: number
  filters: {
    events: Array<{ value: string; label: string }>
    audiences: Array<{ value: string; label: string }>
    event: string
    audience: string
  }
  conferences: ConferenceProgress[]
  assignments: DashboardAssignment[]
  report: unknown
}
