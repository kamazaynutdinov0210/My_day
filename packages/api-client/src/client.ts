import type {
  ActivityLogEntry, ActivityLogFilterParams, AIChatRequest, AIChatResponse,
  AIConfirmActionRequest, AIProviderStatus, AIResponse, AISummarizeRequest, AnalyticsOverview,
  AnalyticsQueryParams, AuthLoginInput, AuthLoginResult, AuthRegisterInput, AuthRegisterResult, AuthSessionResult,
  CalendarEvent, CalendarEventFilterParams, CalendarOccurrenceOverrideInput, ConnectIntegrationInput,
  CreateCalendarEventInput, CreateHabitInput, CreateNoteInput, CreateProjectInput,
  CreateReminderInput, CreateTagInput, CreateTaskInput, CreateTimeEntryInput,
  DailyBriefing, DailyBriefingGenerateRequest, EmailFilterParams, EmailMessage,
  EntityId, ForgotPasswordInput, GoogleAuthInput, Habit, HabitLogStatus, HabitMatrixResponse,
  HabitStatsResponse, IntegrationAccount, IntegrationCatalogEntry,
  Message, MessageFilterParams, Note,
  NoteFilterParams, Notification, NotificationFilterParams, PaginationParams, Project,
  ProjectFilterParams, Reminder, ReminderStatus, ResetPasswordInput, Tag, Task,
  TaskComment, TaskFilterParams, TimeEntry, UpdateCalendarEventInput, UpdateHabitInput, UpdateNoteInput,
  UpdateProjectInput, UpdateReminderInput, UpdateTaskInput, UpdateUserSettingsInput,
  User, UserDataExport, UserSession, ChangePasswordInput, DeleteAccountInput, VerifyResetTokenResult,
  TotpCodeInput, TotpConfirmResult, TotpDisableInput, TotpLoginInput, TotpSetupResult, TotpStatusResult,
  SudoInput, SudoResult, PushSubscriptionInput, PushSubscriptionRecord, VapidPublicKeyResult,
} from "@my-day/types";
import { createHttp, type HttpOptions, type Page } from "./http";
import type { HealthStatus, SearchResults, UnreadCount } from "./types";

type Paged<F> = F & PaginationParams;
export interface ReminderFilterParams { status?: ReminderStatus[]; taskId?: EntityId; eventId?: EntityId }
export interface TimeEntryFilterParams { taskId?: EntityId; from?: string; to?: string }

/** Typed REST client for docs/API_CONTRACT.md. The only place apps/web is allowed to call fetch. */
export function createApiClient(options: HttpOptions = {}) {
  const { request } = createHttp(options);

  const get = async <T>(path: string, query?: object) => (await request<T>("GET", path, { query })).data;
  const send = async <T>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown) =>
    (await request<T>(method, path, { body })).data;
  const list = async <T>(path: string, query?: object): Promise<Page<T>> => {
    const { data, meta } = await request<T[]>("GET", path, { query });
    return {
      items: data,
      pagination: meta?.pagination ?? { page: 1, pageSize: data.length, totalItems: data.length, totalPages: 1 },
    };
  };
  const crud = <T, C, U, F>(base: string) => ({
    list: (q?: Paged<F>) => list<T>(base, q),
    get: (id: EntityId) => get<T>(`${base}/${id}`),
    create: (input: C) => send<T>("POST", base, input),
    update: (id: EntityId, input: U) => send<T>("PATCH", `${base}/${id}`, input),
    remove: (id: EntityId) => send<null>("DELETE", `${base}/${id}`),
  });

  return {
    auth: {
      register: (i: AuthRegisterInput) => send<AuthRegisterResult>("POST", "/auth/register", i),
      login: (i: AuthLoginInput) => send<AuthLoginResult>("POST", "/auth/login", i),
      loginTotp: (i: TotpLoginInput) => send<AuthSessionResult>("POST", "/auth/login/totp", i),
      google: (i: GoogleAuthInput) => send<AuthLoginResult>("POST", "/auth/google", i),
      totpStatus: () => get<TotpStatusResult>("/auth/2fa/status"),
      setupTotp: () => send<TotpSetupResult>("POST", "/auth/2fa/setup"),
      confirmTotp: (i: TotpCodeInput) => send<TotpConfirmResult>("POST", "/auth/2fa/confirm", i),
      disableTotp: (i: TotpDisableInput) => send<TotpStatusResult>("POST", "/auth/2fa/disable", i),
      sudo: (i: SudoInput) => send<SudoResult>("POST", "/auth/sudo", i),
      forgotPassword: (i: ForgotPasswordInput) => send<{ message: string }>("POST", "/auth/forgot-password", i),
      resetPassword: (i: ResetPasswordInput) => send<{ message: string }>("POST", "/auth/reset-password", i),
      verifyResetToken: (token: string) => get<VerifyResetTokenResult>("/auth/verify-reset-token", { token }),
      verifyEmail: (token: string) => get<{ message: string }>("/auth/verify-email", { token }),
      resendVerification: () => send<{ message: string }>("POST", "/auth/resend-verification"),      logout: () => send<null>("POST", "/auth/logout"),
      me: () => get<User>("/auth/me"),
    },
    users: {
      me: () => get<User>("/users/me"),
      updateMe: (i: UpdateUserSettingsInput) => send<User>("PATCH", "/users/me", i),
      exportData: () => get<UserDataExport>("/users/me/export"),
      deleteMe: (i: DeleteAccountInput) => send<null>("DELETE", "/users/me", i),
      sessions: () => get<UserSession[]>("/users/me/sessions"),
      revokeSession: (id: EntityId) => send<null>("DELETE", `/users/me/sessions/${id}`),
      revokeOtherSessions: () => send<null>("DELETE", "/users/me/sessions"),
      changePassword: (i: ChangePasswordInput) => send<null>("POST", "/users/me/password", i),
    },
    tasks: {
      ...crud<Task, CreateTaskInput, UpdateTaskInput, TaskFilterParams>("/tasks"),
      complete: (id: EntityId) => send<Task>("POST", `/tasks/${id}/complete`),
    },
    projects: crud<Project, CreateProjectInput, UpdateProjectInput, ProjectFilterParams>("/projects"),
    calendar: {
      /** `from`/`to` are required by the contract (bounded range query). Not paginated. */
      events: (q: CalendarEventFilterParams) => get<CalendarEvent[]>("/calendar/events", q),
      getEvent: (id: EntityId) => get<CalendarEvent>(`/calendar/events/${id}`),
      createEvent: (i: CreateCalendarEventInput) => send<CalendarEvent>("POST", "/calendar/events", i),
      updateEvent: (id: EntityId, i: UpdateCalendarEventInput) => send<CalendarEvent>("PATCH", `/calendar/events/${id}`, i),
      removeEvent: (id: EntityId) => send<null>("DELETE", `/calendar/events/${id}`),
      /** Per-occurrence exception (V2-08), addressed by ORIGINAL occurrence start. */
      setOccurrenceOverride: (id: EntityId, occurrenceStartAt: string, i: CalendarOccurrenceOverrideInput) =>
        send<unknown>("POST", `/calendar/events/${id}/occurrences/${encodeURIComponent(occurrenceStartAt)}/override`, i),
      removeOccurrenceOverride: (id: EntityId, occurrenceStartAt: string) =>
        send<null>("DELETE", `/calendar/events/${id}/occurrences/${encodeURIComponent(occurrenceStartAt)}/override`),
    },
    notes: crud<Note, CreateNoteInput, UpdateNoteInput, NoteFilterParams>("/notes"),
    reminders: {
      list: (q?: Paged<ReminderFilterParams>) => list<Reminder>("/reminders", q),
      create: (i: CreateReminderInput) => send<Reminder>("POST", "/reminders", i),
      update: (id: EntityId, i: UpdateReminderInput) => send<Reminder>("PATCH", `/reminders/${id}`, i),
      remove: (id: EntityId) => send<null>("DELETE", `/reminders/${id}`),
    },
    habits: {
      list: (includeArchived?: boolean) => get<Habit[]>("/habits", includeArchived ? { includeArchived: true } : undefined),
      create: (i: CreateHabitInput) => send<Habit>("POST", "/habits", i),
      update: (id: EntityId, i: UpdateHabitInput) => send<Habit>("PATCH", `/habits/${id}`, i),
      remove: (id: EntityId) => send<null>("DELETE", `/habits/${id}`),
      reorder: (orderedIds: string[]) => send<Habit[]>("PATCH", "/habits/reorder", { orderedIds }),
      setLog: (habitId: EntityId, date: string, i: { status: HabitLogStatus; note?: string | null }) =>
        send<{ id: string }>("PUT", `/habits/${habitId}/logs/${date}`, i),
      clearLog: (habitId: EntityId, date: string) =>
        send<{ deleted: boolean }>("DELETE", `/habits/${habitId}/logs/${date}`),
      matrix: (month: string) => get<HabitMatrixResponse>("/habits/matrix", { month }),
      stats: (month: string) => get<HabitStatsResponse>("/habits/stats", { month }),
    },
    notifications: {
      list: (q?: Paged<NotificationFilterParams>) => list<Notification>("/notifications", q),
      unreadCount: () => get<UnreadCount>("/notifications/unread-count"),
      markRead: (id: EntityId) => send<Notification>("POST", `/notifications/${id}/read`),
      markAllRead: () => send<null>("POST", "/notifications/read-all"),
    },
    tags: {
      list: () => get<Tag[]>("/tags"),
      create: (i: CreateTagInput) => send<Tag>("POST", "/tags", i),
      remove: (id: EntityId) => send<null>("DELETE", `/tags/${id}`),
    },
    search: (q: string) => get<SearchResults>("/search", { q }),
    messages: {
      list: (q?: Paged<MessageFilterParams>) => list<Message>("/messages", q),
      markRead: (id: EntityId) => send<Message>("POST", `/messages/${id}/read`),
    },
    emails: {
      list: (q?: Paged<EmailFilterParams>) => list<EmailMessage>("/emails", q),
      markRead: (id: EntityId) => send<EmailMessage>("POST", `/emails/${id}/read`),
    },
    briefing: {
      today: () => get<DailyBriefing>("/briefing/today"),
      generate: (i: DailyBriefingGenerateRequest = {}) => send<DailyBriefing>("POST", "/briefing/generate", i),
    },
    timeEntries: {
      list: (q?: Paged<TimeEntryFilterParams>) => list<TimeEntry>("/time-entries", q),
      create: (i: CreateTimeEntryInput) => send<TimeEntry>("POST", "/time-entries", i),
      stop: (id: EntityId) => send<TimeEntry>("POST", `/time-entries/${id}/stop`),
    },
    analytics: { overview: (q?: AnalyticsQueryParams) => get<AnalyticsOverview>("/analytics/overview", q) },
    integrations: {
      catalog: () => get<IntegrationCatalogEntry[]>("/integrations"),
      accounts: () => get<IntegrationAccount[]>("/integrations/accounts"),
      connect: (provider: string, i: ConnectIntegrationInput) =>
        send<IntegrationAccount>("POST", `/integrations/${provider}/connect`, i),
      disconnect: (provider: string) => send<null>("POST", `/integrations/${provider}/disconnect`),
    },
    ai: {
      config: () => get<AIProviderStatus>("/ai/config"),
      chat: (i: AIChatRequest) => send<AIChatResponse>("POST", "/ai/chat", i),
      confirm: (i: AIConfirmActionRequest) => send<Task | CalendarEvent | Reminder | Habit>("POST", "/ai/actions/confirm", i),
      summarize: (i: AISummarizeRequest) => send<AIResponse>("POST", "/ai/summarize", i),
    },
    push: {
      vapidPublicKey: () => get<VapidPublicKeyResult>("/push/vapid-public-key"),
      subscriptions: () => get<PushSubscriptionRecord[]>("/push/subscriptions"),
      subscribe: (i: PushSubscriptionInput) => send<PushSubscriptionRecord>("POST", "/push/subscriptions", i),
      unsubscribe: (id: EntityId) => send<null>("DELETE", `/push/subscriptions/${id}`),
    },
    health: () => get<HealthStatus>("/health"),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
