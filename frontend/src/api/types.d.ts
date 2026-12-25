// Shared API contract types (see docs/API_CONTRACT.md). Mobile mirrors these.
export interface DashboardUser {
  id: string
  name: string
  email: string
  /** Display label, e.g. "Leader"; empty for members. Use roleKey for logic. */
  role: string
  roleKey: 'member' | 'leader' | 'overseer' | 'admin'
  gender: 'female' | 'male' | ''
  chapter: string
  zone: string
  country: string
  state: string
  event: string
}

export interface ConferenceComponent {
  key: 'prayers' | 'messages' | 'souls' | 'fasting'
  label: string
  logged: number
  /** Admin-set target (event-targets/benchmarks/soul-targets/fasting-targets). 0 = unset. */
  target: number
  remaining: number
  /** Capped at 100; null when no target is configured for this component. */
  percent: number | null
  unit: string
}

export interface ConferenceProgress {
  key: 'general' | 'women' | 'ministries' | 'youth'
  label: string
  role: 'leaders' | 'members'
  /** Sum of component targets. */
  target: number
  /** Sum of component logged values. */
  logged: number
  /** Sum of component remaining values. */
  remaining: number
  /** Average of capped component percents with a target; null when none (dash). */
  percent: number | null
  completed: boolean
  components: ConferenceComponent[]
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
  /** message is '' when percent is null (no goal line to show). */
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
