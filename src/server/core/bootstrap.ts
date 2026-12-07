import type { Db } from './db.js';
import type { CredentialVault } from './vault.js';
import type { AppConfig } from './config.js';
import { logger } from './logging.js';

/**
 * Applies the central configuration to persisted state exactly once per start.
 *
 * Precedence, deliberately in this order:
 *   1. an explicit credential in the encrypted vault wins (production path);
 *   2. an environment bootstrap key is stored into the vault only if the vault has
 *      no entry for that id yet (development convenience);
 *   3. model ids / base URLs supplied by configuration are written to the profiles
 *      only when they look like real ids (never a `SET_` placeholder).
 *
 * Every action is reported, so "it silently used something else" cannot happen.
 */
export function applyConfiguration(
  db: Db,
  vault: CredentialVault,
  config: AppConfig
): { applied: string[]; notes: string[] } {
  const applied: string[] = [];
  const notes: string[] = [];
  const set = (key: string, value: string) => {
    if (!value) return;
    db.setSetting(key, value);
    applied.push(key);
  };

  /* ---- voice: the voice name and the model id are separate settings ---- */
  set('voice.voiceName', config.voice.name);
  set('voice.reconnectAttempts', String(config.voice.reconnectAttempts));
  set('provider.gemini.baseUrl', config.voice.baseUrl);
  if (config.voice.liveModel && !/^SET_/.test(config.voice.liveModel)) {
    db.updateModelProfile('gemini.live', { modelId: config.voice.liveModel, baseUrl: config.voice.baseUrl });
    applied.push('model:gemini.live');
  } else {
    notes.push('gemini.live model id not provided — voice stays CONFIGURATION_REQUIRED');
  }
  set('voice.thinkingLevel', config.voice.thinkingLevel);

  /* ---- NVIDIA NIM: one brain, one credential, all roles ---- */
  set('provider.nim.baseUrl', config.nvidia.baseUrl);
  const mainModel = config.nvidia.mainModel;
  if (mainModel && !/^SET_/.test(mainModel)) {
    db.setSetting('nim.mainModel', mainModel);
    applied.push('nim.mainModel');
  } else {
    notes.push('JARVIS_NIM_MAIN_MODEL is empty — the central brain stays CONFIGURATION_REQUIRED');
  }
  const modelMap: Array<[string, string]> = [
    ['nim.fast', config.nvidia.models.fast],
    ['nim.reasoning', config.nvidia.models.reasoning],
    ['nim.coding', config.nvidia.models.coding],
    ['nim.tooluse', config.nvidia.models.tooluse],
    ['nim.vision', config.nvidia.models.vision]
  ];
  for (const [profileId, override] of modelMap) {
    // Every profile is the same brain by default; an override is opt-in and
    // still uses the same credential, so no agent ever needs its own key.
    const modelId = override && !/^SET_/.test(override) ? override : mainModel;
    if (!modelId || /^SET_/.test(modelId)) continue;
    db.updateModelProfile(profileId, {
      modelId,
      baseUrl: config.nvidia.baseUrl,
      maxConcurrency: config.nvidia.maxConcurrency,
      timeoutMs: config.nvidia.timeoutMs
    });
    applied.push(`model:${profileId}${override ? ' (explicit override)' : ' (main brain)'}`);
  }
  notes.push('specialist agents share the main brain model and the single NVIDIA credential; no per-agent key or model is required');

  /* ---- search provider ---- */
  if (config.search.provider !== 'none') {
    set('search.provider', config.search.provider);
    set('search.credentialRef', config.search.provider === 'brave' ? 'brave-search' : `${config.search.provider}-search`);
  }

  /* ---- MCP registry ---- */
  set('mcp.registryUrl', config.mcp.registryUrl);

  /* ---- development credential bootstrap (never overwrites a vault entry) ---- */
  const bootstraps: Array<[string, string, string]> = [
    ['nvidia-nim-primary', 'NVIDIA NIM (env bootstrap)', config.nvidia.apiKey],
    ['google-gemini-primary', 'Google Gemini (env bootstrap)', config.voice.apiKey],
    ['brave-search', 'Brave Search (env bootstrap)', config.search.apiKey]
  ];
  for (const [id, label, value] of bootstraps) {
    if (!value.trim()) {
      notes.push(`credential "${id}" not in environment — must come from the vault`);
      continue;
    }
    if (vault.has(id)) {
      notes.push(`credential "${id}" already in vault — environment value ignored`);
      continue;
    }
    vault.set(id, label, value.trim());
    applied.push(`credential:${id}`);
  }

  if (applied.length > 0) logger.info('configuration applied to runtime state', { applied });
  if (notes.length > 0) logger.info('configuration notes', { notes });
  return { applied, notes };
}
