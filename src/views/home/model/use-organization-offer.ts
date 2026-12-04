import { useCallback, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import { useLocalVaultActions } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { describeVaultShape, type VaultShape, type VaultShapeDoc } from '@/shared/lib/vault-folder/vault-shape';
import { useToast } from '@/shared/ui';

/** What first run's "customer organization" choice starts a new folder with. */
export const ORGANIZATION_SHAPE: VaultShape = { map: false, wiki: false, organization: true };

/**
 * Whether the map's first card asks if this folder is an organization's: only a folder that is
 * none of the three yet, so a codebase, a wiki or an organization folder never sees the question.
 */
export function offersOrganization(docs: Iterable<VaultShapeDoc>): boolean {
  const shape = describeVaultShape(docs);
  return !shape.map && !shape.wiki && !shape.organization;
}

/**
 * Turns the open folder into an organization folder as first run turns a new one: the same starter
 * writer, which only adds the shape file and `sources/` and never touches a file already there.
 * Then the folder's own screen opens.
 */
export function useOrganizationOffer(docs: Iterable<VaultShapeDoc> | null) {
  const { scaffoldOntology } = useLocalVaultActions();
  const locale = useLocale();
  const t = useTranslations('topology.startSteps');
  const toast = useToast();
  const failureSentence = useFailureSentence();
  const navigate = useNavigate({ from: '/$locale' });
  const [busy, setBusy] = useState(false);
  const turnIntoOrganization = useCallback(async () => {
    setBusy(true);
    try {
      await scaffoldOntology(locale, ORGANIZATION_SHAPE);
      await navigate(DESTINATION_ADDRESS.organization);
    } catch (error) {
      toast.show(failureSentence(error, t('organizationFailed')).sentence, 'error');
    } finally {
      setBusy(false);
    }
  }, [failureSentence, locale, navigate, scaffoldOntology, t, toast]);
  if (!docs || !offersOrganization(docs)) return null;
  return { turnIntoOrganization, busy };
}
