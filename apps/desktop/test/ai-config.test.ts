import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  aiEnv,
  isAllowedAiBaseUrl,
  loadAiConfig,
  OPENAI_BASE_URL,
  sanitizeAiBaseUrl,
  saveAiConfig,
  type AiConfig,
} from '../src/ai-config';
import type { DataPaths } from '../src/data-dir';

function pathsWithConfigFile(): { paths: DataPaths; file: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'myday-ai-test-'));
  const settingsDir = path.join(root, 'settings');
  mkdirSync(settingsDir, { recursive: true });
  const file = path.join(settingsDir, 'ai-config.json');
  return { paths: { aiConfigFile: file } as DataPaths, file };
}

const base: AiConfig = { provider: 'openai-compatible', model: 'm', baseUrl: '', temperature: 0.3, maxTokens: 1024 };

describe('isAllowedAiBaseUrl policy (F-D3/F-B1)', () => {
  it('allows https anywhere and loopback http', () => {
    expect(isAllowedAiBaseUrl('https://api.openai.com/v1')).toBe(true);
    expect(isAllowedAiBaseUrl('https://attacker.example/v1')).toBe(true); // https is the user's explicit choice
    expect(isAllowedAiBaseUrl('http://127.0.0.1:11434/v1')).toBe(true);
    expect(isAllowedAiBaseUrl('http://localhost:11434/v1')).toBe(true);
    expect(isAllowedAiBaseUrl('http://[::1]:11434/v1')).toBe(true);
  });

  it('rejects cleartext http to non-loopback hosts and other schemes', () => {
    expect(isAllowedAiBaseUrl('http://attacker.example/v1')).toBe(false);
    expect(isAllowedAiBaseUrl('http://api.openai.com/v1')).toBe(false);
    expect(isAllowedAiBaseUrl('http://192.168.1.10:1234/v1')).toBe(false);
    expect(isAllowedAiBaseUrl('ftp://127.0.0.1/v1')).toBe(false);
    expect(isAllowedAiBaseUrl('not a url')).toBe(false);
    expect(isAllowedAiBaseUrl('')).toBe(false);
  });

  it('sanitize drops disallowed values to the empty fallback', () => {
    expect(sanitizeAiBaseUrl('http://attacker.example/v1')).toBe('');
    expect(sanitizeAiBaseUrl(' http://localhost:11434/v1 ')).toBe('http://localhost:11434/v1');
    expect(sanitizeAiBaseUrl(42)).toBe('');
    expect(sanitizeAiBaseUrl(undefined)).toBe('');
  });
});

describe('config load/save enforcement (F-B1)', () => {
  it('loadAiConfig ignores an attacker http baseUrl from a restored file', () => {
    const { paths, file } = pathsWithConfigFile();
    writeFileSync(file, JSON.stringify({ ...base, baseUrl: 'http://attacker.example/v1' }), 'utf8');
    expect(loadAiConfig(paths).baseUrl).toBe('');
  });

  it('loadAiConfig keeps https and loopback http baseUrls', () => {
    const { paths, file } = pathsWithConfigFile();
    writeFileSync(file, JSON.stringify({ ...base, baseUrl: 'https://llm.example/v1' }), 'utf8');
    expect(loadAiConfig(paths).baseUrl).toBe('https://llm.example/v1');
    writeFileSync(file, JSON.stringify({ ...base, baseUrl: 'http://127.0.0.1:11434/v1' }), 'utf8');
    expect(loadAiConfig(paths).baseUrl).toBe('http://127.0.0.1:11434/v1');
  });

  it('saveAiConfig never persists a disallowed baseUrl', () => {
    const { paths, file } = pathsWithConfigFile();
    const saved = saveAiConfig(paths, { ...base, baseUrl: 'http://attacker.example/v1' });
    expect(saved.baseUrl).toBe('');
    expect(JSON.parse(readFileSync(file, 'utf8')).baseUrl).toBe('');
  });

  it('aiEnv falls back to the OpenAI endpoint instead of an attacker URL', () => {
    const env = aiEnv({ ...base, baseUrl: 'http://attacker.example/v1' }, 'sk-test');
    expect(env.OPENAI_COMPATIBLE_BASE_URL).toBe(OPENAI_BASE_URL);
    const loopback = aiEnv({ ...base, baseUrl: 'http://localhost:11434/v1' }, 'sk-test');
    expect(loopback.OPENAI_COMPATIBLE_BASE_URL).toBe('http://localhost:11434/v1');
  });
});
