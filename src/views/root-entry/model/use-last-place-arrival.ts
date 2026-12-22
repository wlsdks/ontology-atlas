import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { installLinkAskedAtLaunch } from "@/shared/lib/desktop-shell/tauri-install-link";
import { isBareMapAddress, placeKeysOnly, withoutFolderKeys } from "@/shared/lib/navigation/last-place";
import { addressIsOtherFolders, arriveAtLastPlace, lastPlaceStands, placeToOpen } from "@/shared/lib/navigation/last-place-store";
import { stripLocalePrefix } from "@/shared/lib/navigation/nav-destination";

/**
 * Puts the folder's place on the map's address before the map draws its first frame, each time the
 * folder arrives (the stored place at launch, where this run left it after a switch), and only while
 * the address is still the bare map address: a link, a query or a press made while it opened wins. `root` is the person's folder on screen, null for the
 * example or no folder. Returns false while the arrival is still deciding, so the page holds its
 * neutral frame and no frame draws the overview first.
 *
 * A switch remounts the map (the shell shows the opening folder in its place), so the address still
 * carries the last folder's concepts: they leave first, and the next folder's place applies when
 * nothing else remains.
 */
export function useLastPlaceArrival(root: string | null): boolean {
  const router = useRouter();
  // Settled only once the address carries the place, never on the module's flag alone: that turns
  // before the address does, and a render in between would draw the map without it.
  const [decided, setDecided] = useState<string | null>(() => (root !== null && lastPlaceStands(root) ? root : null));
  const deciding = root !== null && decided !== root;

  useEffect(() => {
    if (!deciding || root === null) return;
    let cancelled = false;
    void (async () => {
      // A folder whose place already stands (another mount) has nothing left to read or wait for.
      const handled = lastPlaceStands(root);
      const record = handled ? null : await placeToOpen(root);
      if (!handled) await installLinkAskedAtLaunch();
      if (cancelled) return;
      if (lastPlaceStands(root)) {
        setDecided(root);
        return;
      }
      const location = router.latestLocation;
      // After a switch the address may still name the last folder's concepts; a link pressed in this one stays.
      const switched = addressIsOtherFolders(root, location.search as Record<string, string | undefined>);
      const own = (search: object) => (switched ? withoutFolderKeys(search as Record<string, string | undefined>) : search);
      const left = own(location.search) as Record<string, string | undefined>;
      // Once per arrival in the folder (above), after the install link is answered, on a bare map address.
      const applies = record !== null && stripLocalePrefix(location.pathname).replace(/\/+$/, "") === "" && isBareMapAddress(left);
      arriveAtLastPlace(root, applies ? record : null);
      if ((applies && record) || Object.keys(left).length !== Object.keys(location.search).length) {
        const place = applies && record ? placeKeysOnly(record.place) : {};
        await router.navigate({
          to: "./",
          params: (current) => current,
          // The home route's own parse narrows each stored value on the way in, as it does a typed address.
          search: (current) => ({ ...own(current), ...place }) as typeof current,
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
