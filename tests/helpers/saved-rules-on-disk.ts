import type { SavedRules, SavedRulesVersion, UsualRules } from '@/shared/contract/new-tasks';

import type { ActFakes, OperationFakes } from './fake-operations';

export interface RulesOnDisk {
  rules: SavedRules;
  /** Which model was given which rules, in the order it was asked. */
  taken: [string, UsualRules][];
  reads: number;
  fakes: OperationFakes & ActFakes;
}

/** The versions of one project, answered and changed as Rust does it. */
export function rulesOnDisk(rules: SavedRules, savedAtMs = 1_798_000_100_000): RulesOnDisk {
  const disk: RulesOnDisk = { rules: structuredClone(rules), taken: [], reads: 0, fakes: {} };
  const change = (patch: Partial<SavedRules>) => { disk.rules = { ...disk.rules, ...patch }; };
  let toUse: { model: string; usual: UsualRules };
  let toDelete: number;
  disk.fakes = {
    rule_versions: () => {
      disk.reads += 1;
      return { kind: 'read', rules: disk.rules };
    },
    rule_version_save: {
      offer: () => ({ shown: null }),
      press: () => {
        const { next: number, versions } = disk.rules;
        change({ versions: [{ number, savedAtMs, canBeRead: true, usualOf: [], answeredFor: [], inUseBy: null }, ...versions], next: number + 1, folder: { kind: 'same-as', number } });
        return [{ kind: 'done', did: { number } }];
      },
    },
    rule_version_use: {
      offer: (input) => { toUse = input; return { shown: null }; },
      press: () => {
        const { model, usual } = toUse;
        disk.taken.push([model, usual]);
        const isMeant = (version: SavedRulesVersion) => usual.kind !== 'folder' && usual.number === version.number;
        const without = (models: string[]) => models.filter((each) => each !== model);
        change({
          versions: disk.rules.versions.map((version) => ({
            ...version,
            answeredFor: isMeant(version) ? [...without(version.answeredFor), model] : version.answeredFor,
            usualOf: usual.kind === 'not-this-one' ? version.usualOf : [...without(version.usualOf), ...(isMeant(version) ? [model] : [])],
          })),
        });
        return [{ kind: 'done', did: {} }];
      },
    },
    rule_version_delete: {
      offer: ({ number }) => { toDelete = number; return { shown: null }; },
      press: () => {
        change({ versions: disk.rules.versions.filter(({ number }) => number !== toDelete) });
        return [{ kind: 'done', did: {} }];
      },
    },
  };
  return disk;
}
