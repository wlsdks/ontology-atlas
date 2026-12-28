import { between, easeInOut, easeOut, mix, pressed, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say, show } from '../../../opening/scenes/element';
import { FILE_LEFT_OUT } from '../../../opening/scenes/window/example';
import { icons } from '../shared/icons';
import { carry, code, dot, layOnStage, light, placeIn, readPlaces, travelling } from '../shared/pieces';
import shared from '../shared/shared.module.css';
import styles from './again.module.css';

/** When the words leave the report and reach the reply, and when the reply is sent and read. */
const LIFTED = 0.55;
const IN_REPLY = 1.3;
const SENT = 2.35;
const READ = 2.85;
/** The size of the words in the reply over their size in the report, and how much lower the reply's line sets them. */
const REPLY_SIZE = 18 / 27;
const REPLY_LOWER = (28 - 38 * REPLY_SIZE) / 2;

/**
 * The words the agent wrote about what it left out travel into the reply and become the first words
 * of the next request. Two pieces of the window only: the report above, the conversation below.
 */
export const mount: MountScene = (stage, { text }) => {
  const words = text('taken');
  // The sentence begins with the words that travel, in every language.
  const line = text('leftOutWhat').replace(words, '');
  const request = text('request').replace(words, '');

  const taken = element('span', undefined, words);
  const went = element('span', styles.went, text('went'));
  const more = element('p', styles.more, text('more'), ' ', code(FILE_LEFT_OUT));
  const leftOut = element(
    'div',
    styles.leftOut,
    element('h4', undefined, element('b', undefined, text('leftOut')), '1'),
    element('p', styles.line, taken, line),
    more,
  );
  const report = element(
    'div',
    `${shared.surface} ${styles.report}`,
    element('p', styles.how, element('span', undefined, element('b', undefined, text('ended')), text('report')), went),
    leftOut,
  );

  const said = element('p', styles.words, text('said'));
  const sentWords = element('span', undefined, words, request);
  const sent = element('p', styles.sent, sentWords);
  const file = code(FILE_LEFT_OUT);
  const does = element('p', styles.does, dot(), text('working'), file);
  const hint = element('span', undefined, text('reply'));
  const slot = element('i', styles.slot);
  const sendReady = element('i', `${shared.paper} ${styles.sendReady}`, icons.up());
  const send = element('i', styles.send, icons.up(), sendReady);
  const talk = element('div', `${shared.surface} ${styles.talk}`, said, sent, does, element('div', styles.reply, hint, slot, send));

  const traveller = travelling(words, styles.taken);
  const typedWords = element('span', undefined);
  const caret = element('i', `${shared.caret} ${styles.caret}`);
  const typed = element('span', styles.typed, typedWords, caret);
  const amber = light('amber', styles.amber);
  const scene = layOnStage(stage, styles.root, [amber], report, talk, traveller, typed);
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', text('alt'));

  const places = readPlaces(scene, () => ({ line: placeIn(scene, taken), slot: placeIn(scene, slot), sent: placeIn(scene, sentWords) }));

  return {
    total: 4300,
    ignoresPointer: true,
    draw(ms) {
      const t = ms / 1000;
      const at = places();

      const lifted = t >= LIFTED;
      const flight = easeInOut(between(t, LIFTED, IN_REPLY));
      const inReply = flight >= 1;
      taken.style.opacity = (lifted ? mix(0.22, 1, smooth(between(t, 1.5, 2.1))) : 1).toFixed(3);
      // The words pass over the line under them on their way down.
      more.style.opacity = (mix(1, 0.15, between(t, 0.45, 0.58)) + 0.85 * between(t, 0.95, 1.2)).toFixed(3);
      show(traveller, lifted && !inReply ? 1 : 0);
      carry(traveller, at.line, { x: at.slot.x, y: at.slot.y + REPLY_LOWER }, flight, { size: REPLY_SIZE, lift: 18 });

      const sending = easeInOut(between(t, SENT, READ));
      const read = sending >= 1;
      show(typed, inReply && !read ? 1 : 0);
      say(typedWords, words + request.slice(0, Math.round(request.length * between(t, 1.45, 1.85))));
      carry(typed, at.slot, at.sent, sending);
      caret.style.opacity = t < 2.3 ? '1' : '0';
      hint.style.opacity = (t < 1.1 ? 1 - between(t, 0.95, 1.1) : between(t, 3, 3.25)).toFixed(3);
      sendReady.style.opacity = (between(t, 1.75, 1.9) * (1 - between(t, 2.45, 2.65))).toFixed(3);
      send.style.transform = `scale(${pressed(between(t, 2.12, 2.36))})`;
      show(sent, smooth(between(t, 2.6, 2.85)));
      sentWords.style.opacity = read ? '1' : '0';

      // Handed back, it no longer waits for the person, so its light sinks; the report still lists it, so it stays lit.
      const lit = (mix(0.6, 1, smooth(between(t, 0, 0.5))) * (1 - 0.55 * smooth(between(t, 2.8, 3.5)))).toFixed(3);
      leftOut.style.setProperty('--lit', lit);
      amber.style.opacity = lit;
      said.style.opacity = (mix(1, 0.5, smooth(between(t, 0.2, 0.55))) + 0.5 * smooth(between(t, 2.9, 3.4))).toFixed(3);
      const works = easeOut(between(t, 3.05, 3.4));
      show(does, works, 8 * (1 - works));
      file.style.opacity = between(t, 3.6, 3.8).toFixed(3);
      show(went, easeOut(between(t, 3.35, 3.7)));
    },
  };
};
