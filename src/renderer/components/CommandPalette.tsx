import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../lib/api';
import type { SearchResponse } from '../lib/types';
import type { ActivePanel } from './CommandDock';

export type PaletteAction =
  | { kind: 'panel'; panel: ActivePanel }
  | { kind: 'learn' }
  | { kind: 'fit' }
  | { kind: 'low-power' };

interface PaletteCommand {
  key: string;
  label: string;
  hint: string;
  action: PaletteAction;
}

/** Navigation and real actions. Every entry performs something that already exists. */
export const PALETTE_COMMANDS: PaletteCommand[] = [
  { key: 'panel:workshop', label: 'Workshop — task workbench', hint: 'panel', action: { kind: 'panel', panel: 'workshop' } },
  { key: 'panel:insights', label: 'Insights — brain structure and hygiene', hint: 'panel', action: { kind: 'panel', panel: 'insights' } },
  { key: 'panel:systems', label: 'Systems — runtime and ledger telemetry', hint: 'panel', action: { kind: 'panel', panel: 'systems' } },
  { key: 'panel:evolution', label: 'Evolution — agents, skills, failures', hint: 'panel', action: { kind: 'panel', panel: 'evolution' } },
  { key: 'panel:memory', label: 'Memory', hint: 'panel', action: { kind: 'panel', panel: 'memory' } },
  { key: 'panel:incidents', label: 'Incidents and audit', hint: 'panel', action: { kind: 'panel', panel: 'incidents' } },
  { key: 'panel:apps', label: 'Apps and MCP', hint: 'panel', action: { kind: 'panel', panel: 'apps' } },
  { key: 'panel:settings', label: 'Settings — models, credentials, knowledge', hint: 'panel', action: { kind: 'panel', panel: 'settings' } },
  { key: 'action:learn', label: 'Index workspace — LEARN', hint: 'action', action: { kind: 'learn' } },
  { key: 'action:fit', label: 'Fit the galaxy to the viewport', hint: 'action', action: { kind: 'fit' } },
  { key: 'action:low-power', label: 'Toggle low-power rendering', hint: 'action', action: { kind: 'low-power' } }
];

export function matchCommands(query: string): PaletteCommand[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return PALETTE_COMMANDS;
  return PALETTE_COMMANDS.filter((command) => command.label.toLowerCase().includes(needle));
}

interface Props {
  open: boolean;
  onClose: () => void;
  onOpenNote: (id: string) => void;
  onOpenTask: (id: string) => void;
  onAction: (action: PaletteAction) => void;
}

interface Item {
  key: string;
  group: string;
  label: string;
  hint: string;
  run: () => void;
}

export default function CommandPalette({ open, onClose, onOpenNote, onOpenTask, onAction }: Props): JSX.Element | null {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults(null);
    setIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      setBusy(false);
      return;
    }
    let cancelled = false;
    setBusy(true);
    const timer = setTimeout(() => {
      api<SearchResponse>(`/api/search?q=${encodeURIComponent(trimmed)}&limit=6`)
        .then((response) => {
          if (!cancelled) setResults(response);
        })
        .catch(() => {
          if (!cancelled) setResults(null);
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  useEffect(() => {
    setIndex(0);
  }, [query, results]);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = matchCommands(query).map((command) => ({
      key: command.key,
      group: command.hint === 'panel' ? 'Go to' : 'Actions',
      label: command.label,
      hint: command.hint,
      run: () => onAction(command.action)
    }));

    if (results) {
      for (const hit of results.groups.notes) {
        list.push({ key: `note:${hit.id}`, group: 'Notes', label: hit.title, hint: hit.category, run: () => onOpenNote(hit.id) });
      }
      for (const hit of results.groups.tasks) {
        list.push({ key: `task:${hit.id}`, group: 'Tasks', label: hit.summary || hit.id, hint: hit.status, run: () => onOpenTask(hit.id) });
      }
      for (const hit of results.groups.agents) {
        list.push({ key: `agent:${hit.id}`, group: 'Agents', label: hit.name, hint: hit.status, run: () => onAction({ kind: 'panel', panel: 'evolution' }) });
      }
      for (const hit of results.groups.skills) {
        list.push({ key: `skill:${hit.id}`, group: 'Skills', label: hit.name, hint: hit.status, run: () => onAction({ kind: 'panel', panel: 'evolution' }) });
      }
      for (const hit of results.groups.artifacts) {
        list.push({ key: `artifact:${hit.id}`, group: 'Artifacts', label: hit.title, hint: hit.kind, run: () => onOpenTask(hit.taskId) });
      }
    }
    return list;
  }, [onAction, onOpenNote, onOpenTask, query, results]);

  if (!open) return null;

  const activate = (item: Item | undefined): void => {
    if (!item) return;
    onClose();
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex((current) => (items.length === 0 ? 0 : Math.min(items.length - 1, current + 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex((current) => Math.max(0, current - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      activate(items[index]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  let lastGroup = '';

  return (
    <div
      className="palette-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette panel" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-head">
          <span className="palette-badge" aria-hidden="true">⌘K</span>
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search notes, tasks, agents, skills… or jump to a panel"
            aria-label="Search JARVIS"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="btn small ghost" onClick={onClose} aria-label="Close command palette">
            ✕
          </button>
        </div>

        <div className="palette-list" role="listbox" aria-label="Palette results">
          {items.length === 0 && (
            <p className="hint palette-empty">
              {busy ? 'Searching the persisted brain…' : query.trim().length < 2 ? 'Type at least two characters to search.' : 'No note, task, agent, skill or artifact matches. Nothing is invented.'}
            </p>
          )}
          {items.map((item, position) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <div key={item.key}>
                {header && <div className="palette-group">{header}</div>}
                <button
                  type="button"
                  role="option"
                  aria-selected={position === index}
                  className={`palette-item ${position === index ? 'sel' : ''}`}
                  onMouseEnter={() => setIndex(position)}
                  onClick={() => activate(item)}
                >
                  <span className="palette-label">{item.label}</span>
                  <span className="palette-hint mono">{item.hint}</span>
                </button>
              </div>
            );
          })}
        </div>

        <div className="palette-foot">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
          {results && (
            <span className="mono">
              {results.total} hit(s) · {results.tookMs} ms
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
