import { loadEnv } from '@/lib/env'

// The web app talks only to the coach API (CLAUDE.md rule 1). These types are written by hand
// for now; replace them with the generated client (`npm run gen:api`) once the API publishes its
// OpenAPI spec (CW-ADR-024).

export type TeamRole = 'head_coach' | 'coach'
export type Me = {
  user: { id: string; email: string; onboardedAt: string | null }
  /** The FitSphere platform admin (CW-ADR-052): no team, sees only the Gyms page. */
  admin: boolean
  team: { id: string; name: string; role: TeamRole } | null
}

/** A gym's state on the admin's Gyms page. */
export type GymStatus = 'active' | 'pending' | 'expired' | 'none'

/** One row of the admin's Gyms list (GET /v1/coach/admin/gyms). Client numbers are counts only. */
export type AdminGym = {
  id: string
  name: string
  createdAt: string
  status: GymStatus
  area: string | null
  city: string | null
  coaches: number
  clients: number
  openInvites: number
  headCoach: { userId: string; name: string | null; email: string } | null
  /** The live head coach invitation; with a head coach it is a replacement waiting to be accepted. */
  invite: { id: string; name: string | null; email: string; sentAt: string; expiresAt: string } | null
}

export type AdminGymCounts = {
  all: number
  active: number
  pending: number
  expired: number
  none: number
  coaches: number
  clients: number
  onboardedLast30Days: number
}

export type AdminGymList = { gyms: AdminGym[]; total: number; counts: AdminGymCounts }

export type AdminGymDetail = {
  gym: Omit<AdminGym, 'headCoach'> & {
    timezone: string
    phone: string | null
    email: string | null
    addressLine: string | null
    state: string | null
    pinCode: string | null
    gstin: string | null
    headCoach: { userId: string; name: string | null; email: string; phone: string | null; since: string | null; clients: number } | null
  }
  coaches: Array<{ userId: string; name: string | null; email: string; role: TeamRole; clients: number }>
  invitations: Invitation[]
}

export type GymDetailsInput = {
  name: string
  phone: string
  email?: string | undefined
  addressLine?: string | undefined
  area: string
  city: string
  state: string
  pinCode: string
  gstin?: string | undefined
}

export type PersonInput = { firstName: string; lastName: string; email: string; phone?: string | undefined }

/** POST /v1/coach/admin/gyms. A replayed request (same requestKey) returns the gym only, with no link. */
export type OnboardResult = { gym: { id: string; name: string }; replayed?: true; invitation?: Invitation; delivery?: 'link'; inviteLink?: string }

export type Summary = {
  clients: number
  /** null for a coach: only the head coach sees the team size. */
  coaches: number | null
  programs: number
  needsAttention: number
  unreadNotifications: number
}

export type Settings = {
  email: string
  displayName: string | null
  theme: 'system' | 'light' | 'dark'
  weightUnit: 'kg' | 'lb'
  timeZone: string
  photoUrl: string | null
}

export type Invitation = {
  id: string
  email: string
  invitedName: string | null
  role: string
  status: 'pending' | 'expired'
  sentAt: string
  expiresAt: string
  resendCount: number
}

/** 'email': sent. 'link' or 'failed': no email went out, so the head coach shares inviteLink. */
export type InviteResult = {
  invitation: Invitation
  delivery: 'email' | 'link' | 'failed'
  inviteLink?: string
}

export type CoachMember = {
  id: string
  userId: string
  role: TeamRole
  status: 'invited' | 'active' | 'deactivated'
  displayName: string | null
  email: string
  clientCount: number
  /** Only for a deactivated coach: the day they were deactivated. */
  deactivatedAt?: string | null
}

/** The team list. `counts` is for the Active / Deactivated filter. */
export type CoachList = { coaches: CoachMember[]; counts?: { active: number; deactivated: number } }

/** A client a coach invited who has not accepted yet (a pending or expired invitation, not a client). */
export type CoachInvitedClient = {
  invitationId: string
  name: string | null
  email: string
  status: 'pending' | 'expired'
  sentAt: string
  expiresAt: string
}

/** `training30` / `nutrition30`: the client's own 30-day percentages; null = nothing to measure yet (not 0). */
export type CoachClient = { userId: string; name: string | null; goal: string | null; since: string; training30: number | null; nutrition30: number | null }

/** GET /v1/coach/coaches/overview (head coach). Per coach, the average of their active clients' 30-day figures (CQ-30, option 1). */
export type CoachesOverview = {
  coaches: Record<string, { clients: number; training: number | null; nutrition: number | null }>
  compliance: { both: number | null; training: number | null; nutrition: number | null }
}
/** A client who could be given to a coach; `currentCoachUserId` is null when nobody has them yet. */
export type AssignableClient = {
  userId: string
  name: string | null
  goal: string | null
  currentCoachUserId: string | null
}

/** One row of the Clients list (GET /v1/coach/clients). No compliance numbers yet: they wait for CW-ADR-029. */
/** The three windows of a percentage; null = nothing to measure yet (not 0). */
export type Windows = { d7: number | null; d30: number | null; d90: number | null }
/** The numbers of CW-ADR-029 for one client. A part is null when that module is switched off for the client. */
export type ClientCompliance = {
  training: Windows | null
  nutrition: Windows | null
  streak: { current: number; best: number } | null
  touchpoints: { thisWeek: number; goal: number; met: boolean | null } | null
  nextDue: { type: 'workout' | 'meal'; title: string | null; day: string } | null
  due: { count: number; oldestDay: string | null } | null
  asOf: string
}
export type NeedKey = 'overdue' | 'due_soon' | 'no_plan' | 'no_touchpoint'

export type ClientListItem = {
  userId: string
  name: string | null
  goal: string | null
  status: 'active' | 'archived'
  startedAt: string
  archivedAt?: string | null
  timeZone?: string | null
  referredBy?: string | null
  coach: { userId: string; displayName: string | null; email: string } | null
  tags: Array<{ id: string; name: string }>
  /** Time of the latest coach touchpoint action (calendar, lifestyle, comment, reaction); null when none yet. Optional so older fixtures still type. */
  lastContactAt?: string | null
  /** null for an archived client. */
  compliance: ClientCompliance | null
  needs: NeedKey[]
}
/** An invited client: a pending invitation, no client row yet (userId is null until they accept). */
export type InvitedClientItem = {
  userId: null
  invitationId: string
  name: string | null
  email: string
  goal: null
  status: 'pending' | 'expired'
  startedAt: string
  expiresAt: string
  resendCount: number
  coach: ClientListItem['coach']
  tags: []
}
export type ClientListRow = ClientListItem | InvitedClientItem
export type ClientListPage = { total: number; clients: ClientListRow[] }
/** The numbers of the Clients tiles and of the NEEDS filter, over every active client the caller can see. */
export type ClientOverview = {
  compliance: { both: number | null; training: number | null; nutrition: number | null }
  touchpoints: { met: number; of: number }
  needs: Record<NeedKey, number>
}
/** The Needs-attention alert rules of the Dashboard (D09.2, CW-ADR-039), most urgent first. */
export type AlertKey =
  | 'missed_workouts_in_row'
  | 'training_due'
  | 'no_food_logged'
  | 'training_under_50'
  | 'nutrition_under_50'
  | 'protein_under_target'
  | 'no_weigh_in'
  | 'plan_ends_soon'
/**
 * One alert. `value`: workouts in a row, unmarked workouts, days without food, the percentage, protein days,
 * days since the last weigh-in (null = never weighed in) or days until the plan ends. `day`: the plan's last day.
 */
export type ClientAlert = { key: AlertKey; value: number | null; day: string | null }
/**
 * One day of the "Last 4 weeks" grid in the expanded Needs-attention row (D09.3 spec 5.7). done: every workout
 * done; missed: one missed or never marked; rest: no workout planned; coming: after today (or today, not done yet).
 */
export type RecentDay = { day: string; mark: 'done' | 'missed' | 'rest' | 'coming'; today: boolean }
/** The last 4 gym weeks (28 days, this week last) and this week's workouts. Null when training is off. */
export type RecentWeeks = { days: RecentDay[]; thisWeek: { done: number; planned: number } }
export type AlertClient = ClientListItem & { alerts: ClientAlert[]; snoozedUntil: string | null; recent?: RecentWeeks | null }
export type DashboardAlertsPage = {
  /** Clients matching the filters (the snoozed ones when asked for those). */
  total: number
  /** Clients with any alert, not snoozed by the caller: the "All" count. */
  all: number
  /** Clients with alerts the caller has snoozed. */
  snoozed: number
  /** Clients (not snoozed) with each alert. */
  counts: Record<AlertKey, number>
  clients: AlertClient[]
}

/**
 * One row of the Dashboard's "Today's to-do" (D09.3). `manual`: the caller's own task (only theirs are returned).
 * `program_ending`: an automatic task, worked out by the API (id "program_ending:<training id>"); it can only be
 * marked done or moved back, never edited or deleted.
 */
export type DashboardTask = {
  id: string
  kind: 'manual' | 'program_ending'
  text: string
  /** "YYYY-MM-DD", or null when the task has no due date. */
  dueDate: string | null
  /** Null when no client is named, or when the client is no longer the caller's (then `formerClient` is true). */
  client: { userId: string; name: string | null } | null
  formerClient: boolean
  status: 'todo' | 'done'
  doneAt: string | null
  createdAt: string
}
export type DashboardTaskPage = {
  tasks: DashboardTask[]
  /** To do: every open task. Done: those done in the last 7 days. */
  counts: { todo: number; done: number }
  /** How many tasks the asked-for list holds, for "Show more". */
  total: number
}

/** A Live feed meal (D09.3 S3): a meal the client logged in the client app. */
export type FeedMeal = {
  id: string
  kind: 'meal'
  /** When the client logged it (ISO, UTC). */
  at: string
  client: { userId: string; name: string | null }
  /** The meal's day, "YYYY-MM-DD" in the client's own calendar. */
  day: string
  mealType: string | null
  foods: Array<{ name: string; grams: number | null }>
  kcal: number | null
  proteinG: number | null
  /** That day's totals so far, and the calorie and protein targets in force then (null when none is set). */
  dayTotals: {
    kcal: number
    proteinG: number
    kcalTarget: number | null
    proteinTarget: number | null
  } | null
}
/** A Live feed workout (D09.3 S3): a published calendar workout the client marked done, at the time they logged it. */
export type FeedWorkout = {
  id: string
  kind: 'workout'
  /** When the client logged it (ISO, UTC), from their logged workout paired as the workout results are (D07.1). */
  at: string
  client: { userId: string; name: string | null }
  /** The workout's calendar day, "YYYY-MM-DD". */
  day: string
  /** The calendar item, for its results, reactions and comments (Clients tab, D07.1 and D07.2). */
  activityId: string
  title: string | null
  /** How long the client's workout timer counted, or null when it was not used. */
  durationSeconds: number | null
}
export type FeedItem = FeedMeal | FeedWorkout
export type FeedType = 'all' | 'workout' | 'meal'
export type FeedPage = { items: FeedItem[]; nextCursor: string | null }

/** The gym's touchpoint goal (0 = no goal) and the day its week starts (0 = Sunday ... 6 = Saturday). D09.3 S2. */
export type GymSettings = { touchpointWeeklyGoal: number; weekResetDay: number }
export type ClientServices = {
  training: boolean
  nutrition: boolean
  checkins: boolean
  touchpoints: boolean
  autonomy: boolean
}
export type ClientCounts = { active: number; invited: number; archived: number }
/** 'link': share inviteLink. 'none': no link is set up yet (CLIENT_INVITE_URL), the invitation still exists. */
export type ClientInvitation = {
  id: string
  email: string
  invitedName: string | null
  coachUserId: string | null
  status: string
  sentAt: string
  expiresAt: string
  resendCount: number
  services: {
    training: boolean
    nutrition: boolean
    checkins: boolean
    touchpoints: boolean
    autonomy: boolean
  }
}
export type ClientInviteResult = {
  invitation: ClientInvitation
  delivery: 'link' | 'none'
  inviteLink?: string
}
export type ClientTag = { id: string; name: string; clientCount: number }
/** One client for the client page (GET /v1/coach/clients/:id): the list row plus the coaching services. */
export type ClientDetail = { client: ClientListItem; services: ClientServices }

/** A client's profile details and daily targets (CW-ADR-045, Proposed). Height in cm, weights in kg; null = not set. */
export type ClientAddress = {
  line1: string
  line2: string | null
  city: string | null
  state: string | null
  pinCode: string | null
}
export type ClientProfileDetails = {
  email: string
  profile: {
    /** The coach's own name for the client; null until the coach has typed one (CW-ADR-048). */
    firstName: string | null
    lastName: string | null
    dateOfBirth: string | null
    sex: string | null
    heightCm: number | null
    phone: string | null
    address: ClientAddress | null
  }
  targets: {
    calories: number | null
    protein: number | null
    carbs: number | null
    fat: number | null
    fibre: number | null
    steps: number | null
    weeklyWorkouts: number | null
    water: number | null
    bodyWeightKg: number | null
  }
  /** Every saved value of every target, newest first (CW-ADR-046). Weight in kg. `setBy` is the coach's name, or 'client'. */
  targetHistory: ClientTargetChange[]
  currentWeightKg: number | null
}
export type ClientTargetChange = {
  kind: keyof ClientProfileDetails['targets']
  day: string
  value: number
  setAt: string
  setBy: string
}
/** What a coach may change: only the fields given are sent, and only a value, never "empty". */
export type ClientProfileDetailsPatch = {
  profile?: {
    firstName?: string
    lastName?: string
    dateOfBirth?: string
    sex?: string
    heightCm?: number
    phone?: string
    address?: { line1: string; line2?: string; city: string; state: string; pinCode: string }
  }
  targets?: Partial<Record<keyof ClientProfileDetails['targets'], number>>
}
/** A private coach note about a client (CW-ADR-035). `author` is null when the author has left; `name` when unknown. */
export type ClientNote = {
  id: string
  body: string
  pinned: boolean
  createdAt: string
  editedAt: string | null
  author: { userId: string; name: string | null } | null
  mine: boolean
}
export type ClientNotesPage = { total: number; notes: ClientNote[] }

/** What an invitation link says (GET /v1/coach/invitations/preview), shown before the person has an account. */
export type InvitationPreview = { gymName: string; invitedName: string | null; email: string; role: string }

export type MyInvitation = { id: string; teamName: string; role: string; expiresAt: string }

export type NotificationItem = { id: string; kind: string; text: string; createdAt: string; read: boolean }

// ---- programs (D08.3, CW-ADR-036) ----

export type ProgramType = 'standard' | 'live'
export type ProgramLevel = 'beginner' | 'intermediate' | 'advanced' | 'all'

/** One card of the Programs page (GET /v1/coach/programs). */
export type ProgramCard = {
  id: string
  name: string
  description: string | null
  type: ProgramType
  level: ProgramLevel
  /** null when the owner has left the team. */
  owner: { userId: string | null; name: string | null; initials: string } | null
  /** Standard only: the number of weeks. */
  weeks: number | null
  /** Standard only, and only once it has workouts: the fewest and most workout days in a week. */
  daysPerWeek: { min: number; max: number } | null
  activeClients: number
  /** Up to 3 active clients' initials. */
  clientInitials: string[]
  /** The caller may edit, change settings of and archive it. */
  canEdit: boolean
  archived: boolean
  createdAt: string
}

export type ProgramSettings = {
  clientsCanComment: boolean
  clientsCanMessageCoach: boolean
  clientsCanUploadVideos: boolean
  /** null = all past workouts; 0 = none. */
  showPastDays: number | null
  /** null = all upcoming; 7 = this week only. */
  showUpcomingDays: number | null
}

export type ProgramDetail = ProgramCard & {
  settings: ProgramSettings
  weekList: Array<{ weekNo: number; name: string | null }>
  /** "Send my changes to assigned clients" (P4). */
  syncToClients: boolean
  /** Active clients following the program who have not been sent its latest changes. */
  pendingClients: number
}

/** A client the coach may assign a program to (GET /v1/coach/programs/:id/assignable). */
export type ProgramAssignableClient = {
  userId: string
  name: string | null
  coachUserId: string | null
  currentProgram: string | null
  plannedAfter: number
}

/** One client on a program (GET /v1/coach/programs/:id/clients). */
export type ProgramClient = {
  trainingId: string
  userId: string
  name: string | null
  startDate: string
  week: number | null
  ofWeeks: number | null
  progress: number | null
}

// ---- exercises and workouts (Programs slice P2, CW-ADR-037) ----

/** How an exercise is logged in the FitSphere app; decides which set fields the editor shows. */
export type LogType =
  | 'weight_reps'
  | 'reps'
  | 'time'
  | 'time_only'
  | 'weight_time'
  | 'distance_time'
  | 'cardio_machine'
  | 'treadmill'
  | (string & {})

/** One result of GET /v1/coach/exercises: FitSphere's library or the gym's own. */
export type ExerciseHit = {
  code: string | null
  customId: string | null
  name: string
  group: string | null
  logType: LogType | null
  equipment: string | null
  primaryMuscle: string | null
  videoUrl: string | null
  source: 'fitsphere' | 'gym'
  /** The movement pattern the gym wrote for this exercise. */
  pattern: string | null
}
export type ExerciseSearch = {
  exercises: ExerciseHit[]
  equipment: Array<{ name: string; count: number }>
  patterns: Array<{ name: string; count: number }>
}

export type WorkoutSet = {
  reps: number | null
  weightGrams: number | null
  rpe: number | null
  tempo: string | null
  restSeconds: number | null
  durationSeconds: number | null
  distanceMetres: number | null
  note: string | null
}
export type WorkoutExercise = {
  position: number
  /** Worked out by the API: A1, A2, B. */
  label: string
  block: 'main' | 'conditioning'
  exercise: {
    code: string | null
    customId: string | null
    name: string
    logType: LogType | null
    equipment: string | null
    videoUrl: string | null
  }
  pattern: string | null
  supersetGroup: number | null
  supersetWithNext: boolean
  perSide: boolean
  note: string | null
  sets: WorkoutSet[]
}
/** A workout as the API returns it. */
export type WorkoutContent = {
  name: string
  coachNote: string | null
  warmup: string | null
  cooldown: string | null
  exercises: WorkoutExercise[]
}

/** What the editor sends: exercises only by code or gym id, weight in the coach's unit. */
export type WorkoutInput = {
  name: string
  coachNote: string | null
  warmup: string | null
  cooldown: string | null
  weightUnit: 'kg' | 'lb'
  exercises: Array<{
    exercise: { code: string } | { customId: string }
    pattern: string | null
    block: 'main' | 'conditioning'
    supersetWithNext: boolean
    perSide: boolean
    note: string | null
    sets: Array<{
      reps?: number | null
      weight?: number | null
      rpe?: number | null
      tempo?: string | null
      restSeconds?: number | null
      durationSeconds?: number | null
      distanceMetres?: number | null
    }>
  }>
}

/** A workout or rest day on a client's calendar (GET /v1/coach/clients/:id/calendar). */
export type CalendarItem = {
  id: string
  day: string
  type: 'workout' | 'rest'
  position: number
  title: string
  status: 'planned' | 'done' | 'missed'
  /** draft: the client cannot see it; changed: published, with changes not yet published. */
  state: 'draft' | 'published' | 'changed'
  deleted: boolean
  updatedAt: string
  content: ({ kind: 'workout' } & WorkoutContent) | { kind: 'rest'; coachNote: string | null }
}

/** What the client logged for one calendar workout (GET /v1/coach/clients/:id/calendar/:itemId/results), read only. `logged` is null when nothing was logged. */
export type WorkoutResults = {
  logged: null | {
    recordedAt: string
    /** The counted time of the workout, when the phone sent it. */
    durationSeconds: number | null
    exercises: Array<{
      name: string
      note: string | null
      sets: Array<{ reps: number | null; weightGrams: number | null; seconds: number | null }>
    }>
  }
  /**
   * What the client did with this coach workout on the phone (marks, comments, timer), matched on the workout's own id
   * and day. Null when the phone saved nothing for it. `done` is the client app's own rule, so it agrees with the phone.
   */
  progress?: null | {
    done: boolean
    savedAt: string | null
    timerSeconds: number | null
    exercises: Array<{
      id: string
      /** The letter on the plan (A1, B…). */
      label: string | null
      name: string
      mark: 'complete' | 'skipped' | null
      comment: string | null
      /** Photos the client attached (ids only); ask for a link with `readPhoto` when one is shown. */
      photoIds?: string[]
    }>
  }
}

/** A short signed link to one photo the client attached to a coach workout (GET .../calendar/:id/photos/:mediaId). It expires after about five minutes, so ask when the photo is shown. */
export type WorkoutPhotoLinks = { photoUrl: string; thumbnailUrl: string; expiresAt: string }

/** Search of what a client logged (GET /v1/coach/clients/:id/exercise-history, D07.4, board 02c). One call gives the counts of the three tabs and the page of the tab asked for. */
export type ExerciseHistoryTab = 'exercises' | 'workouts' | 'metrics'
export type HistorySet = { reps: number | null; weightGrams: number | null; seconds: number | null }
export type HistoryExercise = {
  day: string
  workoutTitle: string | null
  name: string
  sets: HistorySet[]
  /** The set with the highest estimated 1-rep max, when the exercise had more than one set. */
  bestSetIndex: number | null
}
export type HistoryWorkout = { day: string; title: string | null; names: string[] }
export type HistoryMetric = {
  name: string
  sessions: number
  firstDay: string
  lastDay: string
  bestSet: { weightGrams: number; reps: number; day: string } | null
  estimatedOneRepMaxGrams: number | null
  topWeightFirstGrams: number | null
  topWeightLastGrams: number | null
}
export type ExerciseHistoryPage = {
  counts: Record<ExerciseHistoryTab, number>
  hasMore: boolean
} & (
  | { tab: 'exercises'; items: HistoryExercise[] }
  | { tab: 'workouts'; items: HistoryWorkout[] }
  | { tab: 'metrics'; items: HistoryMetric[] }
)

/** A client's plans (GET /v1/coach/clients/:id/plans, D08.1, boards 02e and 02f): coach-only priorities for a stretch of days. */
export type PlanStatus = 'current' | 'upcoming' | 'completed'
export type PlanWeekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'
export type PlanUnit = 'days' | 'weeks'
export type Plan = {
  id: string
  startDate: string
  endDate: string
  lengthValue: number
  lengthUnit: PlanUnit
  /** The whole length in days, counting the start day. */
  days: number
  priorities: string[]
  /** One note per weekday that has one; it repeats every week of the plan. */
  dailyNotes: Partial<Record<PlanWeekday, string>>
  status: PlanStatus
}
export type PlansList = { today: string; timeZone: string; plans: Plan[] }
/** What the plan form sends to add a plan or change one (every field of a change is optional on the API). */
export type PlanInput = {
  startDate: string
  lengthValue: number
  lengthUnit: PlanUnit
  priorities?: string[]
  dailyNotes?: Partial<Record<PlanWeekday, string>>
}

/** The conversation on one calendar workout (GET /v1/coach/clients/:id/calendar/:itemId/conversation). A private note is seen by coaches only. */
export type ReactionKind = 'thumbs_up' | 'thumbs_down' | 'strong' | 'fire' | 'love' | 'celebrate'
export type ConversationReaction = {
  reaction: ReactionKind
  count: number
  /** I gave this reaction. */
  mine: boolean
  fromClient: boolean
  /** The coaches who gave it (never the client). */
  names: string[]
}
export type ConversationComment = {
  id: string
  body: string
  visibility: 'client' | 'private'
  createdAt: string
  editedAt: string | null
  /** null when the author has left the team. */
  author: { userId: string; name: string | null; fromClient: boolean } | null
  mine: boolean
}
export type ExerciseReactions = { exerciseId: string; reactions: ConversationReaction[] }
export type Conversation = {
  comments: ConversationComment[]
  reactions: ConversationReaction[]
  /** Reactions on single exercises (under the client's comment), only for exercises that have any. */
  exerciseReactions: ExerciseReactions[]
}

/** One item on a program day (GET /v1/coach/programs/:id/days): a workout or a rest day. */
export type ProgramDayItem = {
  id: string
  /** Standard programs: week and day 1–7. Live programs: date. */
  weekNo: number | null
  dayNo: number | null
  date: string | null
  position: number
  type: 'workout' | 'rest'
  restNote: string | null
  workout: WorkoutContent | null
}
export type ProgramWeek = { weekNo: number; name: string | null }

export type ProgramCounts = { all: number; standard: number; live: number }
export type ProgramListPage = { programs: ProgramCard[]; total: number; counts: ProgramCounts }

export class ApiRequestError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number) {
    super(code)
    this.code = code
    this.status = status
  }
}

export type GetToken = () => Promise<string | null>

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Read the answer as text (a CSV file) instead of JSON. */ as?: 'text'
}

export async function apiFetch<T>(getToken: GetToken, path: string, options: Options = {}): Promise<T> {
  const token = await getToken()
  if (!token) throw new ApiRequestError('AUTH_REQUIRED', 401)
  return send<T>(path, options, token)
}

/** A call to a public API route, for someone who is not signed in (for example the invitation preview). */
export function apiFetchPublic<T>(path: string): Promise<T> {
  return send<T>(path, {}, null)
}

async function send<T>(path: string, options: Options, token: string | null): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${loadEnv().VITE_API_BASE_URL.replace(/\/+$/, '')}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    // The browser could not reach the coach API at all (it is not running, wrong address, or blocked).
    throw new ApiRequestError('NETWORK', 0)
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null
    const code = typeof body?.error?.code === 'string' ? body.error.code : 'SERVICE_UNAVAILABLE'
    throw new ApiRequestError(code, response.status)
  }
  // 204: the call worked and there is nothing to read (archive, delete a note...)
  if (response.status === 204) return undefined as T
  if (options.as === 'text') return (await response.text()) as T
  return (await response.json()) as T
}

/** One client's calendar for a date range, merged from the calendar API and the overview (features/calendar/calendar-data.ts). Days are YYYY-MM-DD in the client's time zone. */
export type CalendarExercise = {
  id: string
  label: string | null
  block: 'main' | 'conditioning'
  name: string
  supersetGroup: number | null
  setCount: number
  /** null when the sets differ. */
  reps: number | null
  /** null when the sets differ or have no weight. */
  weightKg: number | null
}
export type CalendarActivity = {
  id: string
  day: string
  type: 'workout' | 'meal' | 'rest' | 'lifestyle'
  position: number
  title: string | null
  status: 'planned' | 'done' | 'missed'
  movedFromDay: string | null
  coachNote: string | null
  trainingId: string | null
  commentCount: number
  /** Workouts and rest days: draft (the client cannot see it), published, or published with changes not yet published. Others: published. */
  state: 'draft' | 'published' | 'changed'
  exercises: CalendarExercise[]
}
export type CalendarTraining = { id: string; programName: string; startDate: string }

// A client's habits (D08.2, CW-D-42): extra daily targets such as water or mobility (api/src/routes/habits.ts).
export type HabitRepeat = 'none' | 'daily' | 'every_other_day' | 'weekly' | 'weekdays'
export type HabitStatus = 'met' | 'under' | 'over' | 'missed' | 'due' | 'planned'
export type Habit = {
  id: string
  name: string
  icon: string | null
  note: string | null
  targetValue: number
  unit: string
  tolerance: number
  /** The values that count as met: target ± tolerance. */
  metMin: number
  metMax: number
  startDate: string
  endDate: string | null
  reminderTime: string | null
  repeatRule: HabitRepeat
  repeatWeeks: number | null
}
export type HabitEntry = { habitId: string; day: string; value: number | null; status: HabitStatus }
export type HabitsRange = {
  from: string
  to: string
  today: string
  timeZone: string
  habits: Habit[]
  entries: HabitEntry[]
}
/** What the habit form sends to add a habit or to change one (every field of an edit is optional on the API). */
export type HabitInput = {
  name: string
  note: string | null
  targetValue: number
  unit: string
  tolerance: number
  startDate: string
  reminderTime: string | null
  repeatRule: HabitRepeat
  repeatWeeks: number | null
}
export type ClientCalendar = {
  from: string
  to: string
  today: string
  timeZone: string
  /** The days the client app can see (CW-D-41); null on a side means no limit on that side. */
  visibleFrom: string | null
  visibleTo: string | null
  activities: CalendarActivity[]
  trainings: CalendarTraining[]
}
