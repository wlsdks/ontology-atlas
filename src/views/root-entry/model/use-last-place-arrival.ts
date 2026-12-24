import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useLocalVaultState } from "@/entities/vault-session";
import { isDesktopShell } from "@/shared/lib/desktop-shell/desktop-shell";
import { installLinkAskedAtLaunch } from "@/shared/lib/desktop-shell/tauri-install-link";
import { isBareMapAddress, placeKeysOnly, withoutFolderKeys } from "@/shared/lib/navigation/last-place";
import { addressIsOtherFolders, arriveAtLastPlace, lastPlaceStands, placeToOpen } from "@/shared/lib/navigation/last-place-store";
import { stripLocalePrefix } from "@/shared/lib/navigation/nav-destination";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

/** The two addresses that draw the map: the app's first screen and the menu's Map. */
const MAP_PATHS = new Set(["", "/topology"]);

/**
 * Puts the folder's place on the map's address before the map draws its first frame, each time the
 * folder arrives (the stored place at launch, where this run left it after a switch), and only while
 * the address is still a bare map address: a link, a query or a press made while it opened wins.
 * Returns false while the folder has nothing read yet or its arrival is still deciding, so the page
 * holds its neutral frame and no frame draws the overview first. A map drawn before that would be
 * dropped for the next one, with the request to an agent it had just taken.
 *
 * A switch remounts the map (the shell shows the opening folder in its place), so the address still
 * carries the last folder's concepts: they leave first, and the next folder's place applies when
 * nothing else remains.
 */
export function useLastPlaceArrival(): boolean {
  const router = useRouter();
  const vault = useLocalVaultState("example", "manifest", "partialTotal", "shownHandle", "status");
  // The person's own folder whose contents are on screen; never the example, and never a folder
  // still being read while another one's contents are drawn.
  const root = isDesktopShell() && (vault.manifest || vault.partialTotal) && !vault.example && vault.shownHandle
    ? getTauriVaultRootPath(vault.shownHandle) ?? null
    : null;
  // Settled only once the address carries the place, never on the module's flag alone: that turns
  // before the address does, and a render in between would draw the map without it.
  const [decided, setDecided] = useState<string | null>(() => (root !== null && lastPlaceStands(root) ? root : null));
  const deciding = root !== null && decided !== root;
  const nothingRead = isDesktopShell() && vault.status === "loading" && !vault.manifest && !vault.partialTotal;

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
      const applies = record !== null && MAP_PATHS.has(stripLocalePrefix(location.pathname).replace(/\/+$/, "")) && isBareMapAddress(left);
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

  return !deciding && !nothingRead;
}
