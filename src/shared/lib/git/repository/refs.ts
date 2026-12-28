import type { ListedRefs } from "@/shared/contract/git-history";
import { call } from "@/shared/lib/atlas-client/call";

/**
 * What the repository around the folder names, and where `HEAD` stands in it. `null` outside a
 * repository; throws the code of the reason when it could not be read.
 */
export async function repositoryRefs(vaultPath: string): Promise<ListedRefs | null> {
  const reply = await call("repository_refs", { vaultPath });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "read") return reply.value.refs;
  if (reply.value.why === "no-history") return null;
  throw new Error(reply.value.why);
}
