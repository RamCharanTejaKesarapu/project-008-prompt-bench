/**
 * PromptBench — Safe Versioned LocalStorage Adapter
 * Quota-safe, corruption-recoverable, zero secrets ever stored.
 */

import { sanitizeObject } from "./engine.js";

export const STORAGE_KEY = "promptbench_state_v1";

export function loadWorkspaceState(defaultFactory) {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return defaultFactory();
    const parsed = sanitizeObject(JSON.parse(raw));
    if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.suites) || !parsed.suites.length) {
      return defaultFactory();
    }
    return parsed;
  } catch {
    return defaultFactory();
  }
}

export function saveWorkspaceState(state) {
  try {
    if (!globalThis.localStorage) return false;
    const serialized = JSON.stringify({
      schemaVersion: 1,
      ...state,
    });
    if (serialized.length > 4_000_000) return false;
    globalThis.localStorage.setItem(STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function clearWorkspaceState() {
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage denial (private browsing modes).
  }
}
