import { render, screen } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { directConnection } from '../model/direct-connection';
import { SentToSentence } from './SentTo';

const t = createTranslator({ locale: 'en', messages: en, namespace: 'vaultAgentPanel.connection' });

const AT = (baseUrl: string) => directConnection('local', { baseUrl, model: 'qwen3:8b' });

it.each([
  ['a vendor key: to its host', directConnection('anthropic', null), t('noteKey', { host: 'api.anthropic.com' })],
  ['a local model on this computer: no further', AT('http://localhost:11434'), t('noteLocal', { host: 'localhost:11434' })],
  ['a model at another address: off this computer', AT('http://gpu-box.lan:11434'), t('noteAddress', { host: 'gpu-box.lan:11434' })],
  ['nothing connected: nowhere', directConnection(null, null), t('noneNote')],
])('says where what the agent reads goes, %s', (_name, connection, sentence) => {
  render(<IntlProvider locale="en" messages={en}><SentToSentence connection={connection} log={null} /></IntlProvider>);
  expect(screen.getByTestId('talk-sentence')).toHaveTextContent(sentence);
});
