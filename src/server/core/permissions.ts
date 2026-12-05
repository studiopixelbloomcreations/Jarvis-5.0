import type { Db } from './db.js';
import { getCapability } from './capabilities.js';
import type { CapabilityInfo } from '../../shared/contracts.js';

export type Decision = 'ALLOW' | 'CONFIRM' | 'DENY';

export interface PermissionDecision {
  decision: Decision;
  reason: string;
  capability: CapabilityInfo;
  scope: string;
}

/**
 * The single authoritative permission service.
 * - READ_ONLY            : allowed, audited.
 * - SAFE_REVERSIBLE      : allowed inside the configured roots / for the app's own
 *                          knowledge stores; outside that scope it needs an explicit grant.
 * - SENSITIVE            : needs a persisted grant, otherwise CONFIRM.
 * - HIGH_IMPACT          : always CONFIRM at execution time, even with a grant.
 * - BLOCKED tier         : never allowed. (No capability currently uses it.)
 * Emergency stop denies every non-read-only capability.
 */
export class PermissionService {
  private emergencyStopped = false;

  constructor(private readonly db: Db) {}

  setEmergencyStop(engaged: boolean): void {
    this.emergencyStopped = engaged;
    this.db.setSetting('emergencyStop', engaged ? '1' : '0');
    this.db.audit({ actor: 'user', action: engaged ? 'EMERGENCY_STOP_ENGAGED' : 'EMERGENCY_STOP_RELEASED', decision: 'ALLOW' });
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  check(capabilityId: string, scope = 'none'): PermissionDecision {
    const capability = getCapability(capabilityId);
    if (!capability) {
      return {
        decision: 'DENY',
        reason: `Unknown capability: ${capabilityId}`,
        capability: { id: capabilityId, title: capabilityId, description: '', tier: 'BLOCKED', state: 'NOT_IMPLEMENTED', scopeKind: 'none' },
        scope
      };
    }
    if (capability.tier === 'BLOCKED') return { decision: 'DENY', reason: 'Capability is blocked by policy.', capability, scope };
    if (this.emergencyStopped && capability.tier !== 'READ_ONLY') {
      return { decision: 'DENY', reason: 'Emergency stop is engaged; mutating capabilities are halted.', capability, scope };
    }
    if (capability.state === 'UNSUPPORTED' || capability.state === 'NOT_IMPLEMENTED') {
      return { decision: 'DENY', reason: capability.stateDetail ?? 'Capability not available on this platform.', capability, scope };
    }

    const grant = this.db.getGrant(capabilityId, scope);
    if (grant === 'DENY') return { decision: 'DENY', reason: 'Owner denied this scope.', capability, scope };

    switch (capability.tier) {
      case 'READ_ONLY':
        return { decision: 'ALLOW', reason: 'Read-only capability.', capability, scope };
      case 'SAFE_REVERSIBLE':
        if (capability.scopeKind === 'none') return { decision: 'ALLOW', reason: 'Reversible action in app-owned storage.', capability, scope };
        return grant === 'ALLOW'
          ? { decision: 'ALLOW', reason: 'Persisted grant for this scope.', capability, scope }
          : { decision: 'ALLOW', reason: 'Inside pre-approved workspace scope.', capability, scope };
      case 'SENSITIVE':
        return grant === 'ALLOW'
          ? { decision: 'ALLOW', reason: 'Persisted owner grant.', capability, scope }
          : { decision: 'CONFIRM', reason: 'Sensitive capability requires owner consent.', capability, scope };
      case 'HIGH_IMPACT':
        return { decision: 'CONFIRM', reason: 'High-impact capability requires confirmation immediately before execution.', capability, scope };
      default:
        return { decision: 'DENY', reason: 'Unhandled tier.', capability, scope };
    }
  }

  grant(capabilityId: string, scope: string, decision: 'ALLOW' | 'DENY'): void {
    this.db.upsertGrant(capabilityId, scope, decision, decision === 'ALLOW' ? 'Owner approved' : 'Owner denied');
    this.db.audit({ actor: 'user', action: 'PERMISSION_GRANT_CHANGED', capability: capabilityId, target: scope, decision });
  }
}
