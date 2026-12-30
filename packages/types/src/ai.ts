import type { EntityId, IsoDateTime } from "./common";
import type { CreateCalendarEventInput } from "./event";
import type { CreateHabitInput } from "./habit";
import type { CreateReminderInput } from "./reminder";
import type { CreateTaskInput } from "./task";

/**
 * Backend-only provider abstraction (apps/api/src/modules/ai).
 * Concrete providers (OpenAI, Anthropic, Google, OpenAI-compatible, local)
 * implement this interface. No module outside apps/api's AI module may
 * depend on a specific vendor SDK (§21).
 */
export interface AIProvider {
  readonly id: string;
  generateText(input: AIGenerateTextInput): Promise<AIResponse>;
  summarize(input: AISummarizeInput): Promise<AIResponse>;
  classify(input: AIClassifyInput): Promise<AIResponse>;
}

export interface AIGenerateTextInput {
  prompt: string;
  maxTokens?: number;
  temperature?: number;
}

export interface AISummarizeInput {
  text: string;
  maxSentences?: number;
}

export interface AIClassifyInput {
  text: string;
  labels: string[];
}

export interface AIResponse {
  text: string;
  provider: string;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
}

/** GET /api/ai/config: which provider the server uses. The key is never part of it. */
export interface AIProviderStatus {
  configured: boolean;
  provider: string;
  model: string;
  baseUrl: string;
}

/** POST /api/ai/chat request/response (see docs/API_CONTRACT.md). */
export interface AIChatRequest {
  message: string;
  conversationId?: EntityId;
}

export interface AIChatResponse {
  conversationId: EntityId;
  reply: string;
  /** Structured action AI proposed from the message, if any (§23). Requires
   * explicit user confirmation via AIConfirmActionRequest before it is applied. */
  proposedAction: AIProposedAction | null;
  /** Set when `reply` is a fixed English sentence of the server instead of a model's answer, so that a client can show
   * its own text: `local` without a provider, `offline` when the provider could not be reached. */
  notice?: "local" | "offline";
}

export type AIProposedAction =
  | { type: "create_task"; input: CreateTaskInput }
  | { type: "create_calendar_event"; input: CreateCalendarEventInput }
  | { type: "create_reminder"; input: CreateReminderInput }
  | { type: "create_habit"; input: CreateHabitInput };

/** POST /api/ai/actions/confirm — required before any AIProposedAction is persisted. */
export interface AIConfirmActionRequest {
  action: AIProposedAction;
  confirmed: boolean;
}

export interface AISummarizeRequest {
  entityType: "note" | "message" | "email_message";
  entityId: EntityId;
}

export interface DailyBriefingGenerateRequest {
  date?: IsoDateTime;
  useAI?: boolean;
}
