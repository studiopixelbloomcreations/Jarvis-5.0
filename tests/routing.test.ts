import { describe, expect, it } from 'vitest';
import { classify, startsAsQuestion } from '../src/server/core/planner.js';

describe('PLN-ROUTE — questions are answered, not executed', () => {
  it('detects interrogative phrasing', () => {
    expect(startsAsQuestion('What does my backup runbook say?')).toBe(true);
    expect(startsAsQuestion('How do I verify a backup?')).toBe(true);
    expect(startsAsQuestion('backup the database')).toBe(false);
    expect(startsAsQuestion('run npm test')).toBe(false);
  });

  it('routes a question about backups to a read-only answer, not backup.create', () => {
    const r = classify('What does my backup runbook say about verifying a backup?');
    expect(r.intent).toBe('knowledge.answer');
    expect(r.risk).toBe('READ_ONLY');
  });

  it('still routes imperative commands to their actions', () => {
    expect(classify('backup the database now').intent).toBe('backup.create');
    expect(classify('delete file notes.md').intent).toBe('fs.delete');
    expect(classify('run npm run build').intent).toBe('shell.exec');
    expect(classify('remind me to call the plumber tomorrow').intent).toBe('reminder.create');
  });

  it('keeps arithmetic and telemetry routing intact', () => {
    expect(classify('calculate 12 * 4 + 3').intent).toBe('calc.evaluate');
    expect(classify('system status').intent).toBe('system.telemetry');
  });
});
