import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { useLocalVaultActions, useLocalVaultState, type LocalVaultActions } from "@/entities/vault-session";
import { stripLocalePrefix } from "@/shared/lib/navigation/nav-destination";

/** The step of the history the start screen stood on when the example opened; none before it did. */
let startStep: number | null = null;

/**
 * The example opens over the start screen at the same address, so it takes a step of its own: Back
 * from it, from any screen inside it, comes to the start screen's step, and that closes the example.
 */
export function useBackLeavesExample(): LocalVaultActions["openExample"] {
  const { history } = useRouter();
  const { example } = useLocalVaultState("example");
  const { close, openExample } = useLocalVaultActions();
  const [step, setStep] = useState(history.location.state.__TSR_index);
  useEffect(() => history.subscribe(({ location }) => setStep(location.state.__TSR_index)), [history]);

  useEffect(() => {
    if (!example || startStep === null || step > startStep) return;
    startStep = null;
    void close();
  }, [close, example, step]);

  return useCallback(async (pending) => {
    startStep = null;
    const opening = await openExample(pending);
    const { href, pathname, state } = history.location;
    // A person who went to another screen while it loaded stands on a step that screen already owns.
    if (opening !== "opened" || stripLocalePrefix(pathname).replace(/\/+$/, "") !== "") return opening;
    history.push(href);
    startStep = state.__TSR_index;
    return opening;
  }, [history, openExample]);
}
