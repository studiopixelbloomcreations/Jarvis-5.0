import crypto from 'node:crypto';
import type { Db, MemoryRow } from './db.js';
import { containsSecret, redact } from './logging.js';

export type MemoryClass = 'profile' | 'project' | 'episodic' | 'semantic' | 'incident';

export interface CaptureOutcome {
  status: 'CREATED' | 'DUPLICATE' | 'CONTRADICTION' | 'REJECTED_SECRET' | 'FAILED';
  memory?: MemoryRow;
  conflicting?: MemoryRow;
  reason?: string;
}

const STOPWORDS = new Set(['the', 'a', 'an', 'is', 'are', 'my', 'i', 'to', 'of', 'and', 'that', 'it', 'for', 'on', 'in', 'with', 'be']);

function deriveKey(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
  return words.slice(0, 4).join(' ');
}

/**
 * Memory service. Secrets never reach storage (KNO-011), duplicates are
 * reported rather than multiplied, and contradictions are surfaced instead of
 * silently overwriting an existing value (KNO-008 / KNO-009).
 */
export class MemoryService {
  constructor(private readonly db: Db) {}

  capture(text: string, memoryClass: MemoryClass, provenance: string, confidence = 0.9): CaptureOutcome {
    const clean = text.trim();
    if (!clean) return { status: 'FAILED', reason: 'Empty memory text.' };
    if (containsSecret(clean)) {
      this.db.audit({ actor: 'memory', action: 'MEMORY_CAPTURE_BLOCKED', target: 'secret-detected', decision: 'DENY' });
      return { status: 'REJECTED_SECRET', reason: 'That text looks like it contains a credential. Nothing was saved.' };
    }
    const duplicate = this.db.findMemoryByValue(clean);
    if (duplicate) return { status: 'DUPLICATE', memory: duplicate, reason: 'An identical memory already exists.' };

    const key = deriveKey(clean);
    const sameKey = this.db.findMemoryByKey(key).filter((m) => m.value.toLowerCase() !== clean.toLowerCase());
    if (sameKey.length > 0) {
      this.db.audit({ actor: 'memory', action: 'MEMORY_CONTRADICTION_DETECTED', target: key, decision: 'RETURN_CONFLICT' });
      return { status: 'CONTRADICTION', conflicting: sameKey[0], reason: `Conflicts with existing memory: “${sameKey[0]?.value}”` };
    }

    const id = `mem_${crypto.randomBytes(8).toString('hex')}`;
    this.db.createMemory({ id, class: memoryClass, key, value: redact(clean), confidence, provenance });
    const saved = this.db.listMemories(500).find((m) => m.id === id);
    this.db.audit({ actor: 'memory', action: 'MEMORY_CAPTURED', target: id, decision: 'ALLOW' });
    return { status: 'CREATED', memory: saved };
  }

  list(): MemoryRow[] {
    return this.db.listMemories(300);
  }

  update(id: string, patch: { value?: string; status?: string; confidence?: number }): boolean {
    if (patch.value && containsSecret(patch.value)) return false;
    const ok = this.db.updateMemory(id, patch);
    if (ok) this.db.audit({ actor: 'user', action: 'MEMORY_UPDATED', target: id, decision: 'ALLOW' });
    return ok;
  }

  remove(id: string): boolean {
    const ok = this.db.updateMemory(id, { status: 'DELETED' });
    if (ok) this.db.audit({ actor: 'user', action: 'MEMORY_DELETED', target: id, decision: 'ALLOW' });
    return ok;
  }

  exportAll(): { exportedAt: string; count: number; items: MemoryRow[] } {
    const items = this.db.listMemories(5000);
    return { exportedAt: new Date().toISOString(), count: items.length, items };
  }
}
