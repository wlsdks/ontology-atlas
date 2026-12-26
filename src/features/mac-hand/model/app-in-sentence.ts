import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { josa } from '@/shared/lib/locale-text/ko-josa';

const ENDS_IN_HANGUL = /[\uAC00-\uD7A3]$/;
const ENDS_IN_APP = /(App|\bapp)$/;

/** An app's name as a sentence says it, and the particles that may follow it; empty in a language that has none. */
export interface AppInSentence {
  app: string;
  object: string;
  subject: string;
  direction: string;
}

/**
 * How a name in another script is read decides its Korean particle, and nobody can tell that from its
 * letters. So the Korean word for an app stands after it and takes the particle, unless the name already ends in it.
 */
export function appInSentence(name: string, locale: string): AppInSentence {
  if (locale !== 'ko') return { app: spelledOutInProse(name), object: '', subject: '', direction: '' };
  // macOS may hand over a name with its syllables taken apart.
  const app = spelledOutInProse(name.normalize('NFC').trim());
  const isKorean = ENDS_IN_HANGUL.test(app);
  const read = isKorean ? app : '앱';
  return {
    app: isKorean || ENDS_IN_APP.test(app) ? app : `${app} 앱`,
    object: josa(read, 'object'),
    subject: josa(read, 'subject'),
    direction: josa(read, 'direction'),
  };
}
