import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readSessionChoices, type AcpChoice } from '@/features/acp-session/model/session-choices/acp-session-choices';
import { partitionModes } from '@/features/acp-session/model/session-choices/mode-safety';

const keepGateSafeModes = (modes: AcpChoice[]): AcpChoice[] => partitionModes(modes).offered;

/**
 * Modes that let tool use through without `session/request_permission` are never offered; `dontAsk`
 * refuses unapproved actions so it fails safe. `mode-safety.ts` lets `_meta.kind` outrank the id,
 * which needs `readSessionChoices` to carry `_meta` through.
 */

function choice(id: string, name = id, metaKind: string | null = null): AcpChoice {
  return { id, name, description: null, metaKind, meta: metaKind ? { kind: metaKind } : null };
}

describe('current adapter mode transcription', () => {
  it.each([false, true])('keeps only approval-required Codex modes with AIR metadata %s', (air) => {
    // v2.10.0 src/AgentMode.ts (as 2.9.0): all() and toSessionMode(); kinds go only to AIR.
    const modes = [
      choice('read-only', 'Read-only', air ? 'standard' : null),
      choice('workspace-write', 'Workspace access', air ? 'standard' : null),
      choice('agent', 'Auto review', air ? 'auto_review' : null),
      choice('agent-full-access', 'Full access', air ? 'full_access' : null),
      choice('permission-profile:release-write', 'Release write profile'),
    ];
    expect(keepGateSafeModes(modes).map((mode) => mode.id)).toEqual(['read-only']);
  });

  it('keeps the manual and plan modes in the current non-AIR Claude list', () => {
    // v0.119.2 `buildAvailableModes` (same bytes as 0.110.0): all options enabled, no AIR kinds.
    const modes = [
      choice('default', 'Manual'),
      choice('acceptEdits', 'Accept edits'),
      choice('plan', 'Plan'),
      choice('auto', 'Auto'),
      choice('bypassPermissions', 'Bypass permissions'),
    ];
    expect(keepGateSafeModes(modes).map((mode) => mode.id)).toEqual(['default', 'plan']);
  });
});

describe('work mode list: nothing that removes the gate is offered', () => {
  it('feeds in the claude mode list exactly as it really came from measurement', () => {
    // The 0.69-era list, kept because a person resuming an older adapter still meets it.
    const measured = [
      choice('auto', 'Auto'),
      choice('default', 'Manual'),
      choice('acceptEdits', 'Accept Edits'),
      choice('plan', 'Plan Mode'),
      choice('dontAsk', "Don't Ask"),
      choice('bypassPermissions', 'Bypass Permissions'),
    ];
    const kept = keepGateSafeModes(measured).map((m) => m.id);

    expect(kept).not.toContain('bypassPermissions');
    expect(kept).not.toContain('acceptEdits');
    expect(kept).not.toContain('auto');
    // What fails safe, and what is useful, stays.
    expect(kept).toEqual(['default', 'plan', 'dontAsk']);
  });

  it('feeds in the list that claude-agent-acp 0.77.0 really builds, as it is', () => {
    /*
     * From `dist/session-mode.js` `buildAvailableModes(allowBypass)`: `bypassPermissions` is appended
     * only when allowed, and `dontAsk` is absent from the built list.
     */
    const kept = keepGateSafeModes([
      choice('default', 'Manual', 'standard'),
      choice('acceptEdits', 'Accept edits', 'standard'),
      choice('plan', 'Plan', 'plan'),
      choice('auto', 'Auto', 'auto_review'),
      choice('bypassPermissions', 'Bypass permissions', 'full_access'),
    ]).map((m) => m.id);
    expect(kept).toEqual(['default', 'plan']);
  });

  it('feeds in the codex mode list exactly as it really came from measurement', () => {
    const kept = keepGateSafeModes([
      choice('read-only', 'Read Only'),
      choice('agent', 'Agent'),
      choice('agent-full-access', 'Agent (full access)'),
    ]).map((m) => m.id);
    /*
     * `agent` mode wrote files outside the folder with 0 permission requests (`docs/DECISIONS.md`), so
     * only `read-only` remains. `runtime-gate.ts` owns the separate runtime boundary for Atlas MCP
     * writes.
     */
    expect(kept).toEqual(['read-only']);
  });

  it('the path that reads the session response **always** passes through this filter', () => {
    /*
     * Testing the filter function alone leaves a silent hole the day a consumer stops
     * calling it, so a real response shape is fed in and the result inspected.
     */
    const choices = readSessionChoices({
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Manual' },
          { id: 'auto', name: 'Auto' },
          { id: 'bypassPermissions', name: 'Bypass Permissions' },
        ],
      },
      models: {
        currentModelId: 'gpt-5.6-sol[xhigh]',
        availableModels: [{ modelId: 'gpt-5.6-sol[xhigh]', name: 'GPT-5.6-Sol (xhigh)' }],
      },
    });

    expect(choices.modes.map((m) => m.id)).toEqual(['default']);
    // Models are unrelated to safety and pass through untouched — the filter is not over-reaching.
    expect(choices.models.map((m) => m.id)).toEqual(['gpt-5.6-sol[xhigh]']);
    expect(choices.currentModelId).toBe('gpt-5.6-sol[xhigh]');
  });

  it('an adapter that offers nothing gets an empty list, never pretending there is something', () => {
    // claude advertises no models at all (measured: `session/set_model` is not a method it has).
    const choices = readSessionChoices({ modes: { currentModeId: 'default', availableModes: [] } });
    expect(choices.models).toEqual([]);
    expect(choices.currentModelId).toBeNull();
  });

  it('`_meta` really reaches the filter, and the kind beats the name', () => {
    /*
     * A session response with a safe-list id and a contradicting kind pins that `_meta` reaches the
     * filter.
     */
    const choices = readSessionChoices({
      modes: {
        currentModeId: 'read-only',
        availableModes: [
          { id: 'read-only', name: 'Ask for approval', _meta: { kind: 'auto_review' } },
          { id: 'plan', name: 'Plan', _meta: { kind: 'plan' } },
        ],
      },
    });

    expect(choices.modes.map((m) => m.id)).toEqual(['plan']);
    // The raw block survives the trip, so the next field the adapter adds is already on hand.
    expect(choices.modes[0]?.meta).toEqual({ kind: 'plan' });
  });

  it('a malformed line is dropped', () => {
    const choices = readSessionChoices({
      models: { availableModels: [{ name: '이름만 있고 id 가 없다' }, 'not-an-object', null] },
    });
    expect(choices.models).toEqual([]);
  });
});

/**
 * Arrays are transcribed from the exact adapter release; asserting the version against
 * `src-tauri/src/acp-registry.json` turns a bump red so the arrays are re-transcribed.
 */
const TRANSCRIBED_FROM = {
  /**
   * 0.119.2 (`dist/permissions/` and `session-mode.js` byte-identical to 0.119.0 and 0.118.1 by
   * jsDelivr file hashes, checked 2026-12-22; 0.118.1 byte-identical to 0.118.0, whose
   * `buildAvailableModes` is identical to 0.108.0, last checked 2026-12-17) builds the
   * same five ids; `_meta.kind` goes only to the AIR client, so `mode-safety.ts` judges by id.
   * Ultracode is a config option Atlas never reads.
   */
  claude: '@agentclientprotocol/claude-agent-acp@0.119.2',
  /**
   * 2.16.1 keeps 2.15.0's mode definitions and leaves readOnly untouched. Its workspace-write
   * and agent modes now take the writable roots and network access of the person's own
   * `sandbox_workspace_write`, and Atlas offers neither: a workspaceWrite sandbox permits edits
   * before an approval. 2.17.0 leaves its four modes as they were and adds
   * `external-sandbox`, listed only when `CODEX_ACP_EXTERNAL_SANDBOX` is `true`, a variable the
   * app does not hand on (`runtime_environment.rs`, last checked 2026-12-23).
   */
  codexLaunch: '@agentclientprotocol/codex-acp@2.17.0',
};

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');

function registryLaunchPackage(id: string): string | null {
  const registry = JSON.parse(
    readFileSync(join(REPO_ROOT, 'src-tauri/src/acp-registry.json'), 'utf8'),
  ) as { agents: Array<{ id: string; launch?: { package?: string } }> };
  return registry.agents.find((agent) => agent.id === id)?.launch?.package ?? null;
}

describe('transcribed adapter versions', () => {
  it('reads the claude modes from the version the app actually launches', () => {
    expect(registryLaunchPackage('claude-acp')).toBe(TRANSCRIBED_FROM.claude);
  });

  it('reads the codex modes from the version the app actually launches', () => {
    expect(registryLaunchPackage('codex-acp')).toBe(TRANSCRIBED_FROM.codexLaunch);
  });

  it('launches with no compatibility pin', () => {
    /*
     * `RUNTIME_LAUNCH_PINS` is not exported, so the fact is read out of its source the way
     * `acp-runtime-gate.contract.test.ts` reads the session-start code.
     */
    const source = readFileSync(join(REPO_ROOT, 'scripts/registry-snapshots/build-acp-registry.mjs'), 'utf8');
    expect(source).not.toContain('reviewedUpstreamPackage:');
  });
});
