import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { installLinkAskedAtLaunch } from "@/shared/lib/desktop-shell/tauri-install-link";
import { isBareMapAddress, lastPlaceApplies } from "@/shared/lib/navigation/last-place";
import { arriveAtLastPlace, lastPlaceArrivedBefore, readLastPlace } from "@/shared/lib/navigation/last-place-store";
import { stripLocalePrefix } from "@/shared/lib/navigation/nav-destination";

/**
 * Puts the folder's stored place on the map's address before the map draws its first frame, once
 * per folder per run, and only while the address is still the bare map address: a link, a query or a
 * press made while the folder opened wins. `root` is the verified folder the person opened, null for
 * the example or no folder. Returns false while the arrival is still deciding, so the page holds its
 * neutral frame and no frame draws the overview first.
 */
export function useLastPlaceArrival(root: string | null): boolean {
  const router = useRouter();
  // Settled only once the address carries the place, never on the module's flag alone: that turns
  // before the address does, and a render in between would draw the map without it.
  const [decided, setDecided] = useState<string | null>(() => (root !== null && lastPlaceArrivedBefore(root) ? root : null));
  const deciding = root !== null && decided !== root;

  useEffect(() => {
    if (!deciding || root === null) return;
    let cancelled = false;
    void (async () => {
      // A folder already handled this run (another mount) has nothing left to read or wait for.
      const handled = lastPlaceArrivedBefore(root);
      const record = handled ? null : await readLastPlace(root);
      if (!handled) await installLinkAskedAtLaunch();
      if (cancelled) return;
      if (lastPlaceArrivedBefore(root)) {
        setDecided(root);
        return;
      }
      const location = router.latestLocation;
      const applies = lastPlaceApplies({
        recorded: record !== null,
        folderVerified: true,
        bareAddress: stripLocalePrefix(location.pathname).replace(/\/+$/, "") === "" && isBareMapAddress(location.search as Record<string, string | undefined>),
        installLinkWaiting: false,
        arrivedBefore: false,
      });
      arriveAtLastPlace(root, applies ? record : null);
      if (applies && record) {
        await router.navigate({
          to: "./",
          params: (current) => current,
          // The home route's own parse narrows each stored value on the way in, as it does a typed address.
          search: (current) => ({ ...current, ...record.place }) as typeof current,
          hash: true,
          replace: true,
          resetScroll: false,
        });
      }
      if (!cancelled) setDecided(root);
    })();
    return () => {
      cancelled = true;
    };
  }, [deciding, root, router]);

  return !deciding;
}
