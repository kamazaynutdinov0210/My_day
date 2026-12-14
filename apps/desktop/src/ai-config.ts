import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { DataPaths } from './data-dir';

/** Non-secret AI settings. The API key itself lives in secure-config.ts. */
export interface AiConfig {
  provider: 'openai' | 'openai-compatible';
  model: string;
  baseUrl: string;
  temperature: number;
  maxTokens: number;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'openai-compatible',
  model: 'gpt-4o-mini',
  baseUrl: '',
  temperature: 0.3,
  maxTokens: 1024,
};

export function loadAiConfig(paths: DataPaths): AiConfig {
  if (!existsSync(paths.aiConfigFile)) return { ...DEFAULT_AI_CONFIG };
  try {
    const raw = JSON.parse(readFileSync(paths.aiConfigFile, 'utf8')) as Partial<AiConfig>;
    return {
      provider: raw.provider === 'openai' ? 'openai' : 'openai-compatible',
      model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : DEFAULT_AI_CONFIG.model,
      baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : '',
      temperature:
        typeof raw.temperature === 'number' && Number.isFinite(raw.temperature)
          ? Math.min(2, Math.max(0, raw.temperature))
          : DEFAULT_AI_CONFIG.temperature,
      maxTokens:
        typeof raw.maxTokens === 'number' && Number.isFinite(raw.maxTokens)
          ? Math.min(32000, Math.max(1, Math.floor(raw.maxTokens)))
          : DEFAULT_AI_CONFIG.maxTokens,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(paths: DataPaths, config: AiConfig): AiConfig {
  const normalized: AiConfig = {
    provider: config.provider === 'openai' ? 'openai' : 'openai-compatible',
    model: config.model.trim() || DEFAULT_AI_CONFIG.model,
    baseUrl: config.baseUrl.trim(),
    temperature: Math.min(2, Math.max(0, config.temperature)),
    maxTokens: Math.min(32000, Math.max(1, Math.floor(config.maxTokens) || DEFAULT_AI_CONFIG.maxTokens)),
  };
  writeFileSync(paths.aiConfigFile, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  return normalized;
}

/**
 * Map desktop AI config to the environment variables the existing API reads.
 * OpenAI uses its public endpoint; OpenAI-compatible requires a user-supplied
 * base URL (falls back to OpenAI's, which is also OpenAI-compatible).
 */
export function aiEnv(config: AiConfig, apiKey: string): Record<string, string> {
  const baseUrl =
    config.provider === 'openai'
      ? 'https://api.openai.com/v1'
      : config.baseUrl || 'https://api.openai.com/v1';
  return {
    OPENAI_API_KEY: apiKey,
    OPENAI_COMPATIBLE_BASE_URL: baseUrl,
    AI_MODEL: config.model,
    AI_TEMPERATURE: String(config.temperature),
    AI_MAX_TOKENS: String(config.maxTokens),
  };
}

function effectiveBaseUrl(config: AiConfig): string {
  const raw = config.provider === 'openai' ? 'https://api.openai.com/v1' : config.baseUrl || 'https://api.openai.com/v1';
  return raw.replace(/\/+$/, '');
}

/**
 * Test the provider directly from the trusted main process. The API-key is
 * used only for this request and is never logged or returned.
 */
export async function testAiProvider(config: AiConfig, apiKey: string): Promise<{ ok: boolean; message: string }> {
  if (!apiKey) return { ok: false, message: 'No API key configured. Add one first.' };
  const baseUrl = effectiveBaseUrl(config);
  const headers = { Authorization: `Bearer ${apiKey}` };
  try {
    const models = await fetch(`${baseUrl}/models`, { headers, signal: AbortSignal.timeout(10_000) });
    if (models.ok) return { ok: true, message: `Connected to ${config.model}.` };
    if (models.status === 401 || models.status === 403) {
      return { ok: false, message: `Authentication failed (HTTP ${models.status}). Check the API key.` };
    }
    const chat = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'ping' }],
        temperature: 0,
        max_tokens: 1,
      }),
    });
    if (chat.ok) return { ok: true, message: `Connected to ${config.model}.` };
    return { ok: false, message: `Provider returned HTTP ${chat.status}.` };
  } catch {
    return { ok: false, message: 'Could not reach the AI provider. Check the endpoint and your connection.' };
  }
}
