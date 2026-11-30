import { useOntologyInsight } from "../model/use-ontology-insight";
import { useOpenVaultRevision } from "../model/open-vault-revision";

/** Hands each loaded graph to Rust as it arrives, so a search or layout never waits for the send. */
export function OpenVaultRevisionSender() {
  const { insight } = useOntologyInsight();
  useOpenVaultRevision(insight);
  return null;
}
