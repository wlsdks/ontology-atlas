import { Orbit } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { OntologyMapKindGlyph } from '@/shared/ui/ontology-node/map-kind-glyph';
import styles from './constellations-starting-point.module.css';

const ROW_CLASS = cn(controlClass({ shape: 'row', size: 'sm', tone: 'secondary', hoverSurface: 'lift' }), styles.row);

/** Each row starts a set with its concept already chosen; the last one opens the same editor with none. */
export function ConstellationsStartingPoint({ title, description, action, sourceLabel, concepts, noConcepts, more, stepsLabel, steps }: {
  title: string;
  description: string;
  action: ReactNode;
  sourceLabel: string;
  concepts: readonly { id: string; name: string; kind: string; kindLabel: string; onChoose: () => void }[];
  noConcepts: string;
  /** The row that closes a list with more concepts than it shows. */
  more: { label: string; onOpen: () => void } | null;
  stepsLabel: string;
  steps: readonly { id: string; name: string; body: string }[];
}) {
  return <section className={styles.stack} data-testid="library-collections-starting-point">
    <div className={styles.layout}>
      <div className={styles.intro}>
        <Orbit size={ICON_SIZE.lg} className={styles.icon} aria-hidden />
        <h2>{title}</h2>
        <p>{description}</p>
        <div className={styles.action}>{action}</div>
      </div>
      <div className={styles.source} aria-label={sourceLabel} role="group">
        <p className={styles.sourceHead}>{sourceLabel}</p>
        {concepts.length > 0 ? <ul className={styles.concepts} data-testid="library-collections-starting-concepts">{concepts.map(concept => <li key={concept.id}>
          <button type="button" onClick={concept.onChoose} className={ROW_CLASS}>
            <span className={styles.mark}><OntologyMapKindGlyph kind={concept.kind} size={12} /></span>
            <span className={styles.name}>{concept.name}</span>
            <span className={styles.kind}>{concept.kindLabel}</span>
          </button>
        </li>)}</ul> : <p className={styles.noConcepts}>{noConcepts}</p>}
        {more ? <button type="button" data-testid="library-collections-starting-more" onClick={more.onOpen} className={ROW_CLASS}>
          <span className={styles.mark}><Orbit size={ICON_SIZE.sm} aria-hidden /></span>
          <span>{more.label}</span>
        </button> : null}
      </div>
    </div>
    <div className={styles.band} data-testid="library-collections-steps">
      <h3 className={styles.bandHead}>{stepsLabel}</h3>
      <ol className={styles.bandList} style={{ '--band-columns': steps.length } as CSSProperties}>
        {steps.map((step, index) => <li key={step.id} data-step={step.id}>
          <span className={styles.bandName}><span aria-hidden className={styles.stepNumber}>{index + 1}</span>{step.name}</span>
          <span className={styles.bandBody}>{step.body}</span>
        </li>)}
      </ol>
    </div>
  </section>;
}
