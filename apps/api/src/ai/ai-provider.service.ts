import { Injectable, Logger } from '@nestjs/common';
import type { AIProvider, AIGenerateTextInput, AIResponse, AISummarizeInput, AIClassifyInput } from '@my-day/types';

export interface AiConfigStatus {
  configured: boolean;
  provider: string;
  model: string;
  baseUrl: string;
}

@Injectable()
export class AiProviderService implements AIProvider {
  readonly id = 'openai-compatible';
  private readonly logger = new Logger(AiProviderService.name);

  private baseUrl(): string {
    return (process.env.OPENAI_COMPATIBLE_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  }

  private model(): string {
    return process.env.AI_MODEL || 'gpt-4o-mini';
  }

  private envNumber(name: string): number | undefined {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && process.env[name] ? value : undefined;
  }

  getStatus(): AiConfigStatus {
    return {
      configured: Boolean(process.env.OPENAI_API_KEY),
      provider: this.id,
      model: this.model(),
      baseUrl: this.baseUrl(),
    };
  }

  /**
   * Verify the configured endpoint/key without generating user-facing text.
   * Tries the models listing first (supported by OpenAI and most compatible
   * gateways) and falls back to a one-token chat completion. Error messages
   * never include the key, URL credentials, or response bodies.
   */
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return { ok: false, message: 'No AI API key is configured.' };
    }
    const headers = { Authorization: `Bearer ${apiKey}` };
    try {
      const models = await fetch(`${this.baseUrl()}/models`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (models.ok) return { ok: true, message: `Connected to ${this.model()}.` };
      if (models.status === 401 || models.status === 403) {
        return { ok: false, message: `Authentication failed (HTTP ${models.status}). Check the API key.` };
      }
      // Some compatible gateways expose chat only; probe it with one token.
      const chat = await fetch(`${this.baseUrl()}/chat/completions`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          model: this.model(),
          messages: [{ role: 'user', content: 'ping' }],
          temperature: 0,
          max_tokens: 1,
        }),
      });
      if (chat.ok) return { ok: true, message: `Connected to ${this.model()}.` };
      return { ok: false, message: `Provider returned HTTP ${chat.status}.` };
    } catch {
      return { ok: false, message: 'Could not reach the AI provider. Check the endpoint and your connection.' };
    }
  }

  async generateText(input: AIGenerateTextInput): Promise<AIResponse> {
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      return {
        text: `Template response for: ${input.prompt.slice(0, 120)}`,
        provider: 'template',
        model: 'rule-based',
      };
    }

    try {
      const response = await fetch(`${this.baseUrl()}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        // Never let a hung provider hold a request open indefinitely.
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          model: this.model(),
          messages: [{ role: 'user', content: input.prompt }],
          temperature: input.temperature ?? this.envNumber('AI_TEMPERATURE') ?? 0.7,
          max_tokens: input.maxTokens ?? this.envNumber('AI_MAX_TOKENS') ?? 512,
        }),
      });

      if (!response.ok) {
        throw new Error(`AI provider HTTP ${response.status}`);
      }
      const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = json.choices?.[0]?.message?.content ?? '';
      return {
        text,
        provider: 'openai-compatible',
        model: this.model(),
        usage: {
          inputTokens: json.usage?.prompt_tokens ?? 0,
          outputTokens: json.usage?.completion_tokens ?? 0,
        },
      };
    } catch (err) {
      // Log only the failure class/status — never the key, prompt, or body.
      this.logger.warn(`AI provider call failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      throw new Error('AI provider request failed');
    }
  }

  async summarize(input: AISummarizeInput): Promise<AIResponse> {
    return this.generateText({ prompt: `Summarize the following text: ${input.text ?? ''}` });
  }

  async classify(input: AIClassifyInput): Promise<AIResponse> {
    return this.generateText({ prompt: `Classify into [${input.labels.join(', ')}]: ${input.text}` });
  }
}
