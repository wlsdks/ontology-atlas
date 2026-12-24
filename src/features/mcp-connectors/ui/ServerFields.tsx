import { useTranslations } from 'use-intl';

import { connectorProblems, type ConnectorProblem, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import type { ConnectorWriteResult } from '@/shared/lib/connectors/connector-store';

import { lineOf, lineProblem, secretsGiven } from '../model/connector-line';
import type { KeychainAnswer } from '../model/use-connector-secret-presence';
import { useOneSave } from '../model/use-one-save';
import type { MovesToken } from '../model/variable-keychain';
import { SavedField } from './SavedField';
import { VariableFields } from './VariableFields';

const isOfName = (problem: ConnectorProblem): problem is 'name-empty' | 'name-not-unique' =>
  problem === 'name-empty' || problem === 'name-not-unique';

export interface ServerFieldsProps extends MovesToken {
  siblings: readonly ConnectorRecord[];
  /** Opened from a sentence that asks for another one of these. */
  askedFor: 'name' | 'line' | null;
  keychain: ReadonlyMap<string, KeychainAnswer>;
  /** This computer already allowed it as it stands. */
  isAllowed: boolean;
  onRename: (connector: ConnectorRecord, name: string) => Promise<ConnectorWriteResult | null>;
  /** Saves another command or address, which this computer then has not allowed. */
  onChangeLine: (connector: ConnectorRecord, line: string) => Promise<ConnectorWriteResult | null>;
  testIdPrefix: string;
}

/** What of a server a person can change here. */
export function ServerFields({
  connector, siblings, askedFor, keychain, isAllowed, onRename, onChangeLine, testIdPrefix, ...moves
}: ServerFieldsProps & { connector: ConnectorRecord }) {
  const t = useTranslations('connectors');
  const saves = useOneSave();
  const secrets = secretsGiven(connector, keychain).join(', ');
  const lineHints = [
    ...(secrets ? [t(connector.transport === 'stdio' ? 'changeCarriesToCommand' : 'changeCarriesToUrl', { names: secrets })] : []),
    ...(isAllowed ? [t('changeAsksAgain')] : []),
  ];
  return (
    <>
      <SavedField
        label={t('fieldName')}
        saved={connector.name}
        problemOf={(name) => {
          const problem = connectorProblems({ ...connector, name }, siblings).find(isOfName);
          return problem ? t(`problem.${problem}`) : null;
        }}
        isAskedFor={askedFor === 'name'}
        control="name"
        saves={saves}
        onSave={(name) => onRename(connector, name)}
        testId={`${testIdPrefix}-item-name`}
        className="mt-4"
      />
      <SavedField
        label={t(connector.transport === 'stdio' ? 'fieldCommand' : 'fieldUrl')}
        saved={lineOf(connector)}
        problemOf={(line) => {
          const problem = lineProblem(connector, line);
          return problem ? t(`problem.${problem}`) : null;
        }}
        isAskedFor={askedFor === 'line'}
        hint={lineHints.join(' ') || null}
        control="line"
        saves={saves}
        onSave={(line) => onChangeLine(connector, line)}
        testId={`${testIdPrefix}-item-line`}
        className="mt-4"
      />
      <VariableFields connector={connector} keychain={keychain} isAllowed={isAllowed} saves={saves} testIdPrefix={testIdPrefix} {...moves} />
    </>
  );
}
