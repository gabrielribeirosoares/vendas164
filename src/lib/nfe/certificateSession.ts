import type { ParsedA1Certificate } from "./certificateA1.ts";

// Strictly RAM-only certificate session store.
// NEVER persists to localStorage, sessionStorage, indexedDB, cookies, or logs.
export interface StoreCertificateSession {
  certificate: ParsedA1Certificate;
  // Raw bytes kept only in memory inside this browser tab for ephemeral mTLS transmission (Phase 3)
  pfxBytes: Uint8Array;
  // Password held strictly in memory inside this tab; wiped immediately on remove/unload
  password: string;
  loadedAt: number;
}

const sessions = new Map<string, StoreCertificateSession>();
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function setStoreCertificateSession(
  storeId: string,
  certificate: ParsedA1Certificate,
  pfxBytes: Uint8Array,
  password: string,
): void {
  if (!storeId) return;
  const copy = new Uint8Array(pfxBytes.byteLength);
  copy.set(pfxBytes);
  sessions.set(storeId, {
    certificate,
    pfxBytes: copy,
    password,
    loadedAt: Date.now(),
  });
  notify();
}

export function getStoreCertificateSession(storeId: string): StoreCertificateSession | null {
  if (!storeId) return null;
  const entry = sessions.get(storeId);
  if (!entry) return null;
  if (entry.certificate.validTo.getTime() <= Date.now()) {
    clearStoreCertificateSession(storeId);
    return null;
  }
  return entry;
}

export function clearStoreCertificateSession(storeId: string): void {
  const entry = sessions.get(storeId);
  if (entry) {
    entry.pfxBytes.fill(0);
    entry.password = "";
    sessions.delete(storeId);
    notify();
  }
}

export function clearAllCertificateSessions(): void {
  for (const entry of sessions.values()) {
    entry.pfxBytes.fill(0);
    entry.password = "";
  }
  sessions.clear();
  notify();
}

export function subscribeCertificateSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
