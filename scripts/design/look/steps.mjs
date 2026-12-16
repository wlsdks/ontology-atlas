/** The steps `pnpm ui:look --do=` runs once a route's screen is ready, such as opening a palette with a query. */

const STEP_TIMEOUT_MS = 10_000;

const ACTIONS = {
  press: (page, key) => page.keyboard.press(key),
  type: (page, text) => page.keyboard.type(text),
  click: (page, selector) => page.locator(selector).click({ timeout: STEP_TIMEOUT_MS }),
};

/** Reads `press:<key>` (Playwright's key names), `type:<text>` or `click:<selector>`. */
export function parseStep(step) {
  const [, action, value] = /^(\w+):([\s\S]+)$/.exec(step) ?? [];
  if (!action || !Object.hasOwn(ACTIONS, action)) throw new Error(`--do takes press:<key>, type:<text> or click:<selector>, got "${step}"`);
  return { action, value };
}

/** Runs `steps` in order; `type` types into whatever has the focus. A step that fails ends the look, named. */
export async function runSteps(page, steps) {
  for (const { action, value } of steps) {
    try {
      await ACTIONS[action](page, value);
    } catch (error) {
      throw new Error(`--do=${action}:${value} failed: ${error.message}`, { cause: error });
    }
  }
}
