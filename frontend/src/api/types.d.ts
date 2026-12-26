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
  key: 'prayers' | 'fasting' | 'books' | 'messages' | 'bible' | 'souls'
  label: string
  logged: number
  /** 2027 milestone target (Admin-editable targets-2027 config). */
  target: number
  remaining: number
  /** Capped at 100; null when the milestone target is 0. */
  percent: number | null
  unit: string
  // prayers only
  hoursPrayed?: number
  rawHoursPrayed?: number
  targetHours?: number
  hoursLeft?: number
  dailyMinutes?: number
  days?: number
  // books only
  requiredTitles?: string[]
  missingRequired?: string[]
  listTotal?: number
  // bible only
  rangeLabel?: string
  commentaryForLeaders?: boolean
  commentaryNote?: string
  books?: BibleBookProgress[]
  /** Leaders only: separate commentary progress, never mirrored. */
  commentary?: {
    logged: number
    target: number
    remaining: number
    percent: number | null
    books: BibleBookProgress[]
  } | null
  // books + bible
  audioNote?: string
  listenRepeats?: number
  // souls only
  abiding?: number
}

export interface Assignment2027Summary {
  periodStart: string
  dailyMinutes: number
  prayerRole: 'leaders' | 'members'
  audience: 'adults' | 'youth'
  fastingPerMonth: number
  soulsPerYear: number
  soulPeriodMonths: number
  commentaryForLeaders: boolean
  commentaryNote: string
  audio: { listenRepeats: number; note: string }
  requiredBooks: string[]
  requiredBeforeWomen: string[]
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
  /** Equal-weighted mean of the six capped component percents; null when none targeted. */
  percent: number | null
  completed: boolean
  components: ConferenceComponent[]
  prayer: {
    hoursPrayed: number
    rawHoursPrayed: number
    targetHours: number
    hoursLeft: number
    percent: number | null
    dailyMinutes: number
    days: number
  }
  startDate: string
  endDate: string
  phase: 'upcoming' | 'active' | 'ended'
}

export interface DashboardAssignment {
  key: 'prayers' | 'fasting' | 'book-reading' | 'messages' | 'bible-reading' | 'commentary' | 'soul-winning'
  label: string
  path: string
  logged: number
  target: number
  unit: string
  percent: number | null
  /** Dashboard summary only: "Not logged" or capped percent. */
  statusText: string
  lastLoggedAt: string | null
}

export interface DashboardResponse {
  user: DashboardUser
  /** Hero overall (General-period six components). message is
   *  "Goal score below 50%" only when percent < 50, else ''. */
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
  assignment2027: Assignment2027Summary
  report: unknown
}

export interface BibleBook {
  id: string
  name: string
  chapters: number
  testament: 'ot' | 'nt' | 'custom'
  custom: boolean
}

export interface BibleBookProgress {
  name: string
  chapters: number
  done: number
  remaining: number
  percent: number
  complete: boolean
}

export interface BibleMilestone {
  key: 'women' | 'ministries' | 'youth' | 'general'
  label: string
  from: string
  to: string
  rangeLabel: string
  logged: number
  target: number
  remaining: number
  percent: number | null
  books: BibleBookProgress[]
  commentary: {
    logged: number
    target: number
    remaining: number
    percent: number | null
    books: BibleBookProgress[]
  } | null
}

/** GET /bible/books + /bible/progress assignment (Admin 2027 ranges). */
export interface BibleAssignment {
  from: string
  to: string
  rangeLabel: string
  totalChapters: number
  logged: number
  remaining: number
  percent: number | null
  books: BibleBookProgress[]
  booksComplete: number
  /** Visible conferences only — a man never receives Women. */
  milestones: BibleMilestone[]
  commentaryForLeaders: boolean
  commentaryNote: string
  commentary: BibleMilestone['commentary']
  audio: { listenRepeats: number; note: string }
}
