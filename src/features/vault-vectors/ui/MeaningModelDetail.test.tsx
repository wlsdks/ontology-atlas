import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it } from 'vitest';

import type { VectorProbe } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import enMessages from '../../../../messages/en.json';
import { modelChoices, type ModelChoice } from '../model/model-choices';
import { MeaningModelDetail } from './MeaningModelDetail';

/** The model not yet on this computer, as the setup dialog first reads it. */
const PROBE: VectorProbe = {
  files: 2000,
  builtin: {
    onDisk: false,
    modelBytes: 0,
    downloadBytes: 2_288_243_938,
    keptBytes: 1_150_553_036,
    neededFreeBytes: 2_312_000_000,
    freeBytes: 182_000_000_000,
    memoryBytes: 1_800_000_000,
    accelerated: true,
    modelDir: '/models/bge-m3',
  },
  runner: { state: 'reachable', address: 'http://localhost:11434', models: ['bge-m3:latest'] },
};

const ignore = () => undefined;

function detail(probe: VectorProbe, pick: (choices: ModelChoice[]) => ModelChoice = (choices) => choices[0]!) {
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <MeaningModelDetail
        choice={pick(modelChoices(probe, null))}
        probe={probe}
        rootPath="/vault"
        current={null}
        working={false}
        recommended={false}
        guided={false}
        notice={null}
        deleting={false}
        onStartBuiltin={ignore}
        onStartRunner={ignore}
        onDelete={ignore}
        onShowFolder={ignore}
      />
    </IntlProvider>,
  );
}

const withBuiltin = (builtin: Partial<VectorProbe['builtin']>): VectorProbe => ({ ...PROBE, builtin: { ...PROBE.builtin, ...builtin } });

afterEach(cleanup);

describe('what the setup dialog says for each model choice', () => {
  it('states the download, its hosts and what stays when the built-in model is not here', () => {
    detail(PROBE);
    expect(screen.getByTestId('meaning-model-maker').textContent).toBe('Built into Atlas · BAAI · MIT licence');
    expect(screen.getByTestId('meaning-setup-fact-download').textContent).toContain('2.3 GB from huggingface.co, hf.co, once. 1.2 GB stays on this computer.');
    expect(screen.getByTestId('meaning-setup-fact-memory').textContent).toContain('About 1.8 GB while preparing, in the background.');
    expect(screen.getByTestId('meaning-setup-primary').textContent).toBe('Download and prepare');
    expect(screen.getByTestId<HTMLButtonElement>('meaning-setup-primary').disabled).toBe(false);
    expect(screen.queryByTestId('meaning-setup-disk-short')).toBeNull();
  });

  it('offers no download when the model is already here', () => {
    detail(withBuiltin({ onDisk: true, modelBytes: 1_210_000_000 }));
    expect(screen.queryByTestId('meaning-setup-fact-download')).toBeNull();
    expect(screen.getByTestId('meaning-setup-primary').textContent).toBe('Prepare 2,000 files');
  });

  it('says how much room a short disk lacks and holds the start', () => {
    detail(withBuiltin({ freeBytes: 900_000_000 }));
    expect(screen.getByTestId('meaning-setup-disk-short').textContent).toBe('Preparing needs 2.3 GB free on this disk; 900 MB is free.');
    expect(screen.getByTestId<HTMLButtonElement>('meaning-setup-primary').disabled).toBe(true);
  });

  it('says a processor without acceleration prepares on the processor', () => {
    detail(withBuiltin({ accelerated: false }));
    expect(screen.getByTestId('meaning-setup-fact-memory').textContent).toContain('this computer prepares on the processor');
  });

  it('names where an Ollama model runs and downloads nothing for it', () => {
    detail(PROBE, (choices) => choices.find((choice) => choice.kind === 'runner')!);
    expect(screen.getByTestId('meaning-setup-fact-runner-where').textContent).toContain('Ollama on this computer, http://localhost:11434');
    expect(screen.queryByTestId('meaning-setup-fact-download')).toBeNull();
    expect(screen.getByTestId('meaning-setup-primary').textContent).toBe('Prepare 2,000 files');
  });
});
