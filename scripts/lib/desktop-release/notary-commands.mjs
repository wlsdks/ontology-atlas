/**
 * What notarizes a DMG or an app, in order. Apple takes no folder, so an app is sent as the zip `archive`
 * and the ticket is stapled to the app itself: a zip cannot carry one.
 */
export function notaryCommands({ target, archive, authentication }) {
  const isApp = target.endsWith(".app");
  return [
    ...(isApp ? [["ditto", ["-c", "-k", "--keepParent", target, archive]]] : []),
    ["xcrun", ["notarytool", "submit", isApp ? archive : target, "--wait", ...authentication.args]],
    ["xcrun", ["stapler", "staple", target]],
    ["xcrun", ["stapler", "validate", target]],
  ];
}
