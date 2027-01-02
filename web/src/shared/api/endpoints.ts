import { del, get, getBlob, patch, post, put, request, uploadWithProgress } from './client'
import type {
  AdminMember,
  AdminSystemConfig,
  AdminSystemOptions,
  AdminTimelineEvent,
  AdminUser,
  RosterUpdate,
  AuditLog,
  AuthResult,
  AssignedTeamInput,
  Capabilities,
  Courseware,
  DatabaseInput,
  DatabaseTestResult,
  ClassOverview,
  ClassProfile,
  ConsoleOverview,
  Invite,
  LoginRequest,
  MemberPublic,
  Page,
  PageQuery,
  Permission,
  PermissionGroup,
  PersonRef,
  RefreshResult,
  RegisterRequest,
  RegistrationApplication,
  RegistrationApplicationRequest,
  RegistrationApplicationStatus,
  PreviewTicket,
  Role,
  SessionInfo,
  SettingsEnvelope,
  SettingsGroupKey,
  SettingsGroupMap,
  SetupAdminInput,
  SetupStatus,
  SitePublic,
  SpeechEntry,
  SpeechSession,
  SpeechSessionDetail,
  SpeechSessionInput,
  SpeechSessionStatus,
  SpeechTeam,
  SystemStatus,
  TimelineEvent,
  UserSelf,
  Uuid,
} from './types'

type Q = Record<string, string | number | boolean | undefined>
type TimelineWrite = Pick<AdminTimelineEvent, 'title' | 'summary' | 'body' | 'occurredOn' | 'tags' | 'coverUrl' | 'media'>

/** One function per contract endpoint (docs/api-contract.md). Features import from here only. */
export const siteApi = {
  public: () => request<SitePublic>('GET', '/site/public', { cache: 'no-cache' }),
}

export const authApi = {
  login: (b: LoginRequest) => post<AuthResult>('/auth/login', b),
  register: (b: RegisterRequest) => post<AuthResult>('/auth/register', b),
  submitRegistrationApplication: (b: RegistrationApplicationRequest) =>
    post<{ id: Uuid; status: 'pending'; message: string }>('/auth/registration-applications', b),
  registrationApplication: (id: Uuid) => get<RegistrationApplicationStatus>(`/auth/registration-applications/${id}`),
  /** The mock also returns `user` so the auth store restores a session in one call; the real backend may omit it. */
  refresh: () => post<RefreshResult & { user?: UserSelf }>('/auth/refresh', undefined, { noRefresh: true }),
  logout: () => post<void>('/auth/logout', undefined, { noRefresh: true }),
  logoutAll: () => post<void>('/auth/logout-all'),
  me: () => get<UserSelf>('/auth/me'),
  changePassword: (b: { currentPassword?: string; newPassword: string }) => post<void>('/auth/password/change', b),
  sessions: () => get<SessionInfo[]>('/auth/sessions'),
  revokeSession: (id: Uuid) => del(`/auth/sessions/${id}`),
}

export const meApi = {
  profile: () => get<UserSelf>('/me/profile'),
  updateProfile: (b: { username?: string; displayName?: string; realName?: string; bio?: string; email?: string; roster?: RosterUpdate; version: number }) =>
    patch<UserSelf>('/me/profile', b),
  /** The backend requires the profile version (If-Match) for optimistic concurrency. */
  uploadAvatar: (file: File, version: number) => {
    const fd = new FormData()
    fd.append('file', file)
    return put<{ avatarUrl: string }>('/me/avatar', fd, { headers: { 'If-Match': String(version) } })
  },
  deleteAvatar: (version: number) => del('/me/avatar', { headers: { 'If-Match': String(version) } }),
  console: () => get<ConsoleOverview>('/me/console'),
}

export const classApi = {
  overview: (signal?: AbortSignal) => get<ClassOverview>('/class/overview', undefined, signal),
  profile: () => get<ClassProfile>('/class/profile'),
  members: (q?: PageQuery) => get<Page<MemberPublic>>('/class/members', q as Q),
  timeline: (q?: PageQuery & { year?: number }) => get<Page<TimelineEvent>>('/class/timeline', q as Q),
  timelineEvent: (id: Uuid) => get<TimelineEvent>(`/class/timeline/${id}`),
}

export const adminApi = {
  // class
  updateClassProfile: (b: Pick<ClassProfile, 'motto' | 'intro' | 'foundedOn' | 'coverUrl' | 'version'>) =>
    put<ClassProfile>('/admin/class/profile', b),
  members: (q?: PageQuery & { id?: Uuid; account?: 'unlinked' | 'linked'; listed?: boolean }) => get<Page<AdminMember>>('/admin/class/members', q as Q),
  createMember: (b: { displayName: string; listed?: boolean; avatarUrl?: string; role?: string; title?: string; joinedOn?: string; intro?: string }) =>
    post<AdminMember>('/admin/class/members', b),
  updateMember: (
    id: Uuid,
    b: { displayName: string; listed?: boolean; avatarUrl?: string; role?: string; title?: string; joinedOn?: string; intro?: string; version: number },
  ) => put<AdminMember>(`/admin/class/members/${id}`, b),
  deleteMember: (id: Uuid, version: number) => del(`/admin/class/members/${id}`, { headers: { 'If-Match': String(version) } }),
  linkMember: (id: Uuid, b: { userId: Uuid; userVersion: number; version: number; sourceVersion: number }) =>
    post<AdminMember>(`/admin/class/members/${id}/link-user`, b),
  timeline: (q?: PageQuery) => get<Page<AdminTimelineEvent>>('/admin/class/timeline', q as Q),
  createTimeline: (b: TimelineWrite) => post<AdminTimelineEvent>('/admin/class/timeline', b),
  updateTimeline: (id: Uuid, b: TimelineWrite & { version: number }) => put<AdminTimelineEvent>(`/admin/class/timeline/${id}`, b),
  deleteTimeline: (id: Uuid) => del(`/admin/class/timeline/${id}`),

  // users / roles / invites
  users: (q?: PageQuery & { id?: Uuid; role?: string; status?: string; claimable?: boolean }) => get<Page<AdminUser>>('/admin/users', q as Q),
  user: (id: Uuid) => get<AdminUser>(`/admin/users/${id}`),
  createUser: (b: { memberId?: Uuid; memberVersion?: number; roster?: Omit<RosterUpdate, 'version'>; bio?: string; username: string; displayName: string; realName?: string; password?: string; email?: string; roles?: string[] }) =>
    post<AdminUser & { temporaryPassword?: string; temporaryPasswordExpiresAt?: string; passwordChangeRequired?: boolean }>('/admin/users', b),
  updateUser: (id: Uuid, b: { username?: string; displayName?: string; realName?: string; email?: string; bio?: string; roster?: RosterUpdate; version: number }) =>
    patch<AdminUser>(`/admin/users/${id}`, b),
  disableUser: (id: Uuid, version?: number) => post<AdminUser>(`/admin/users/${id}/disable`, { version }),
  enableUser: (id: Uuid, version?: number) => post<AdminUser>(`/admin/users/${id}/enable`, { version }),
  resetPassword: (id: Uuid, version?: number) => post<{ temporaryPassword: string; temporaryPasswordExpiresAt?: string }>(`/admin/users/${id}/reset-password`, { version }),
  setUserRoles: (id: Uuid, roleIds: Uuid[], version?: number) => put<AdminUser>(`/admin/users/${id}/roles`, { roleIds, version }),
  deleteUser: (id: Uuid, version?: number) => del(`/admin/users/${id}`, version === undefined ? undefined : { headers: { 'If-Match': String(version) } }),
  roles: () => get<Role[]>('/admin/roles'),
  assignableRoles: () => get<Pick<Role, 'id' | 'name'>[]>('/admin/assignable-roles'),
  createRole: (b: { name: string; description?: string; permissions: Permission[] }) => post<Role>('/admin/roles', b),
  updateRole: (id: Uuid, b: { name: string; description?: string; permissions: Permission[]; version?: number }) =>
    put<Role>(`/admin/roles/${id}`, b),
  deleteRole: (id: Uuid, version?: number) => del(`/admin/roles/${id}`, version === undefined ? undefined : { headers: { 'If-Match': String(version) } }),
  permissions: () => get<PermissionGroup[]>('/admin/permissions'),
  invites: (q?: PageQuery) => get<Page<Invite>>('/admin/invites', q as Q),
  createInvite: (b: { role?: string; maxUses?: number; expiresAt?: string; code?: string }) =>
    post<Invite>('/admin/invites', b),
  deleteInvite: (id: Uuid) => del(`/admin/invites/${id}`),
  registrationApplications: (q?: PageQuery & { status?: RegistrationApplication['status'] | 'all' }) =>
    get<Page<RegistrationApplication>>('/admin/registration-applications', q as Q),
  approveRegistrationApplication: (id: Uuid, b: { version: number; note?: string }) =>
    post<{ application: RegistrationApplication; user: AdminUser }>(`/admin/registration-applications/${id}/approve`, b),
  rejectRegistrationApplication: (id: Uuid, b: { version: number; note?: string }) =>
    post<{ application: RegistrationApplication }>(`/admin/registration-applications/${id}/reject`, b),

  // settings / audit / system
  settings: () => get<SettingsEnvelope[]>('/admin/settings'),
  settingsGroup: <K extends SettingsGroupKey>(g: K) => get<SettingsEnvelope<K>>(`/admin/settings/${g}`),
  saveSettings: <K extends SettingsGroupKey>(g: K, values: Partial<SettingsGroupMap[K]>, version: number) =>
    put<SettingsEnvelope<K>>(`/admin/settings/${g}`, { values, version }),
  auditLogs: (q?: PageQuery & { actor?: string; action?: string; resourceType?: string; from?: string; to?: string }) =>
    get<Page<AuditLog>>('/admin/audit-logs', q as Q),
  auditLog: (id: Uuid) => get<AuditLog>(`/admin/audit-logs/${id}`),
  systemStatus: () => get<SystemStatus>('/admin/system/status'),
  clearCache: () => post<void>('/admin/system/cache/clear'),
  systemConfig: () => get<AdminSystemConfig>('/admin/system/config'),
  testSystemDatabase: (b: { provider: string; connectionString: string }) => post<{ ok: boolean; message: string; serverVersion?: string | null }>('/admin/system/config/database/test', b),
  applySystemDatabase: (b: { provider: string; connectionString: string; autoMigrate?: boolean }) => post<AdminSystemConfig>('/admin/system/config/database', b),
  saveSystemOptions: (b: AdminSystemOptions) => put<AdminSystemConfig>('/admin/system/config/options', b),
  rotateJwtKey: () => post<{ rotated: boolean }>('/admin/system/config/jwt/rotate', {}),
}

/** Class meeting queue (docs/api-contract-speech-setup.md §S1). */
export const speechApi = {
  capabilities: () => get<Capabilities>('/speech/capabilities'),
  sessions: (q?: PageQuery & { status?: SpeechSessionStatus }) => get<Page<SpeechSession>>('/speech/sessions', q as Q),
  session: (id: Uuid, signal?: AbortSignal) => get<SpeechSessionDetail>(`/speech/sessions/${id}`, undefined, signal),
  signUp: (sessionId: Uuid, b: { topic: string; teamId?: Uuid }) => post<SpeechEntry>(`/speech/sessions/${sessionId}/entries`, b),
  updateEntry: (id: Uuid, b: { topic: string; version: number }) => patch<SpeechEntry>(`/speech/entries/${id}`, b),
  deleteEntry: (id: Uuid) => del(`/speech/entries/${id}`),
  createTeam: (sessionId: Uuid, b: { name: string }) => post<SpeechTeam>(`/speech/sessions/${sessionId}/teams`, b),
  joinTeam: (b: { code: string }) => post<SpeechTeam>('/speech/teams/join', b),
  removeMember: (teamId: Uuid, userId: Uuid) => del(`/speech/teams/${teamId}/members/${userId}`),
  disbandTeam: (teamId: Uuid) => del(`/speech/teams/${teamId}`),
  /** Upload or replace; `onProgress` receives bytes sent / total. */
  uploadCourseware: (entryId: Uuid, file: File, onProgress: (loaded: number, total: number) => void, signal?: AbortSignal) =>
    uploadWithProgress<Courseware>(`/speech/entries/${entryId}/courseware`, file, onProgress, signal),
  courseware: (id: Uuid) => get<Courseware>(`/speech/courseware/${id}`),
  downloadCourseware: (id: Uuid) => getBlob(`/speech/courseware/${id}/download`),
  previewCourseware: (id: Uuid, signal?: AbortSignal) => getBlob(`/speech/courseware/${id}/preview`, signal),
  /** Short-lived signed URL so PDF previews can stream in the iframe (Range) instead of buffering the whole file. */
  previewTicket: (id: Uuid, signal?: AbortSignal) => post<PreviewTicket>(`/speech/courseware/${id}/preview-ticket`, undefined, { signal }),
  deleteCourseware: (id: Uuid) => del(`/speech/courseware/${id}`),

  // speech.manage
  adminSessions: (q?: PageQuery & { status?: SpeechSessionStatus }) => get<Page<SpeechSession>>('/admin/speech/sessions', q as Q),
  createSession: (b: SpeechSessionInput) => post<SpeechSession>('/admin/speech/sessions', b),
  updateSession: (id: Uuid, b: SpeechSessionInput & { submissionsOpen: boolean; version: number }) =>
    put<SpeechSession>(`/admin/speech/sessions/${id}`, b),
  deleteSession: (id: Uuid) => del(`/admin/speech/sessions/${id}`),
  setStatus: (id: Uuid, status: SpeechSessionStatus) => post<SpeechSession>(`/admin/speech/sessions/${id}/status`, { status }),
  setOrder: (id: Uuid, entryIds: Uuid[]) => put<SpeechSessionDetail>(`/admin/speech/sessions/${id}/order`, { entryIds }),
  startEntry: (id: Uuid) => post<SpeechEntry>(`/admin/speech/entries/${id}/start`),
  reviewEntry: (id: Uuid, body: { status: 'approved' | 'returned'; note?: string; version: number }) => put<SpeechEntry>(`/admin/speech/entries/${id}/review`, body),
  startDisplay: (id: Uuid) => post<PreviewTicket>(`/admin/speech/courseware/${id}/display`),
  stopDisplay: (id: Uuid) => del(`/admin/speech/entries/${id}/display`),
  groupCandidates: (id: Uuid, query: PageQuery) => get<Page<PersonRef>>(`/admin/speech/sessions/${id}/group-candidates`, query as Q),
  assignTeam: (id: Uuid, body: AssignedTeamInput, teamId?: Uuid) => teamId
    ? put<SpeechTeam>(`/admin/speech/sessions/${id}/teams/${teamId}`, body)
    : post<SpeechTeam>(`/admin/speech/sessions/${id}/teams`, body),
  finishEntry: (id: Uuid) => post<SpeechEntry>(`/admin/speech/entries/${id}/finish`),
  skipEntry: (id: Uuid) => post<SpeechEntry>(`/admin/speech/entries/${id}/skip`),
  signUpFor: (sessionId: Uuid, b: { topic: string; ownerId: Uuid; teamId?: Uuid }) =>
    post<SpeechEntry>(`/admin/speech/sessions/${sessionId}/entries`, b),
}

/** First-run wizard (§S3). Everything except `complete` is anonymous and guarded by the setup token. */
const tok = (token?: string) => (token ? { headers: { 'X-Setup-Token': token } } : undefined)
export const setupApi = {
  status: () => get<SetupStatus>('/setup/status'),
  testDatabase: (b: DatabaseInput, token?: string) => post<DatabaseTestResult>('/setup/database/test', b, tok(token)),
  applyDatabase: (b: DatabaseInput, token?: string) => post<SetupStatus>('/setup/database', b, tok(token)),
  createAdmin: (b: SetupAdminInput, token?: string) => post<AuthResult>('/setup/admin', b, tok(token)),
  complete: () => post<void>('/setup/complete'),
}
