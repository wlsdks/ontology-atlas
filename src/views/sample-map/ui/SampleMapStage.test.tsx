import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import type { SampleMap } from '../model/use-sample-map';
import { SampleMapStage } from './SampleMapStage';

const mocks = vi.hoisted(() => ({ sample: { status: 'loading' } as SampleMap, mapProps: null as Record<string, unknown> | null }));

vi.mock('../model/use-sample-map', () => ({ useSampleMap: () => mocks.sample }));
vi.mock('@/widgets/ontology-map', () => ({
  adoptBodyLabelFont: async () => true,
  bodyLabelFontSettled: () => true,
  OntologyMap: (props: Record<string, unknown>) => {
    mocks.mapProps = props;
    return <div data-testid="ontology-map" />;
  },
}));

function renderStage() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <SampleMapStage />
    </IntlProvider>,
  );
}

describe('SampleMapStage', () => {
  beforeEach(() => {
    mocks.sample = { status: 'loading' };
    mocks.mapProps = null;
  });

  it("lays the map out from the sample's positions, never in the visitor's browser", () => {
    const layout = vi.fn();
    mocks.sample = { status: 'ready', graph: { nodes: [], edges: [], census: {} as never, conceptById: new Map() }, layout };
    renderStage();

    expect(screen.getByTestId('ontology-map')).toBeInTheDocument();
    expect(mocks.mapProps?.flatLayoutSource).toBe(layout);
  });

  it('says the sample did not load and asks again only when the visitor presses Try again', () => {
    const retry = vi.fn();
    mocks.sample = { status: 'failed', retry };
    renderStage();

    expect(screen.getByTestId('sample-map-failed')).toHaveTextContent(enMessages.sampleMap.loadFailed);
    expect(retry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: enMessages.sampleMap.retry }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
