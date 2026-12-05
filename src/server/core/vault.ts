import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Env } from './env.js';

interface VaultRecord {
  id: string;
  label: string;
  iv: string;
  tag: string;
  ciphertext: string;
  createdAt: string;
  updatedAt: string;
}

interface VaultFile {
  version: 1;
  records: Record<string, VaultRecord>;
}

/**
 * AES-256-GCM credential vault. Only opaque ids ever leave this module.
 * Plaintext is never written to the database, logs, prompts or the renderer.
 */
export class CredentialVault {
  private readonly file: string;
  private readonly key: Buffer;
  private data: VaultFile;

  constructor(private readonly env: Env) {
    this.file = path.join(env.dataDir, 'vault.json');
    this.key = env.vaultKey;
    this.data = this.load();
    // Environment variables provide a development-only bootstrap path.
    const boot: Array<[string, string, string]> = [
      ['nvidia-nim-primary', 'NVIDIA NIM (env)', process.env.NVIDIA_NIM_API_KEY ?? ''],
      ['google-gemini-primary', 'Google Gemini (env)', process.env.GOOGLE_GEMINI_API_KEY ?? '']
    ];
    for (const [id, label, value] of boot) {
      if (value.trim() && !this.data.records[id]) this.set(id, label, value.trim());
    }
  }

  private load(): VaultFile {
    if (!fs.existsSync(this.file)) return { version: 1, records: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as VaultFile;
      if (parsed.version !== 1 || typeof parsed.records !== 'object') return { version: 1, records: {} };
      return parsed;
    } catch {
      return { version: 1, records: {} };
    }
  }

  private persist(): void {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    try {
      fs.chmodSync(this.file, 0o600);
    } catch {
      /* best effort on platforms without chmod */
    }
  }

  set(id: string, label: string, value: string): void {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const now = new Date().toISOString();
    const existing = this.data.records[id];
    this.data.records[id] = {
      id,
      label,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    this.persist();
  }

  /** Resolve plaintext. Call ONLY from server-side provider adapters. */
  resolve(id: string): string | null {
    const rec = this.data.records[id];
    if (!rec) return null;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(rec.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(rec.tag, 'base64'));
      const plain = Buffer.concat([decipher.update(Buffer.from(rec.ciphertext, 'base64')), decipher.final()]);
      return plain.toString('utf8');
    } catch {
      return null;
    }
  }

  has(id: string): boolean {
    return Boolean(this.data.records[id]) && this.resolve(id) !== null;
  }

  list(): Array<{ id: string; label: string; createdAt: string; updatedAt: string; masked: string }> {
    return Object.values(this.data.records).map((r) => {
      const plain = this.resolve(r.id) ?? '';
      const masked = plain.length > 8 ? `${plain.slice(0, 3)}…${plain.slice(-3)}` : '••••';
      return { id: r.id, label: r.label, createdAt: r.createdAt, updatedAt: r.updatedAt, masked };
    });
  }

  remove(id: string): boolean {
    if (!this.data.records[id]) return false;
    delete this.data.records[id];
    this.persist();
    return true;
  }
}
