import { createFileRoute } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';

import { DownloadFilesPage, downloadStructuredData, readReleaseRecord, RELEASE_FILES, type ReleaseNote } from '@/views/download';
import { releaseEntryAnchor } from '@/views/gateway-doc';
import { JsonLd } from '@/shared/ui';

import { loadScreenMetadata } from '../../-site/load-screen-metadata';
import { MetadataTags } from '../../-site/metadata-tags';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'page',
  path: 'download',
  title: { namespace: 'metadata', key: 'downloadTitle' },
  description: { namespace: 'metadata', key: 'descriptions.download' },
  absoluteTitle: true,
  card: 'download',
};

/** One loader per record, so the page fetches only the record of the release it names. */
const releaseRecords = import.meta.glob<string>('/docs/records/releases/*.md', { query: '?raw', import: 'default' });

async function readReleaseNote(tag: string): Promise<ReleaseNote | null> {
  const load = releaseRecords[`/docs/records/releases/${tag}.md`];
  const record = load ? readReleaseRecord(await load()) : null;
  return record ? { title: record.title, anchor: releaseEntryAnchor({ ...record, version: tag }) } : null;
}

export const Route = createFileRoute('/$locale/_site/download')({
  staticData: { head },
  loader: async ({ context, params }) => ({
    resolved: loadScreenMetadata(head, params.locale, context.siteMessages),
    releaseNote: await readReleaseNote(RELEASE_FILES.tag),
  }),
  component: DownloadRoute,
});

function DownloadRoute() {
  const { locale } = Route.useParams();
  const { resolved, releaseNote } = Route.useLoaderData();
  const t = useTranslations('metadata');
  return (
    <>
      <MetadataTags resolved={resolved} />
      <DownloadFilesPage releaseNote={releaseNote} />
      <JsonLd data={downloadStructuredData(locale, t('descriptions.download'), { reading: t('brandReading'), keywords: t('keywords') })} />
    </>
  );
}
