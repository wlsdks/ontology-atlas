import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Analyses } from '@/shared/contract/vault';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en/grayArea.json';
import enMessages from '../../../../messages/en.json';
import korean from '../../../../messages/ko/grayArea.json';
import { GrayAreaInspector } from './GrayAreaInspector';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { parseInvestigationPacket } from '../model/investigation-record';

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke }));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
beforeEach(() => { runtime.invoke.mockReset(); });
afterEach(cleanup);

const selection = {projectSlug:'project',uids:['node'],label:'Node',key:'node'};
const access = {code:'source-root-not-granted',sourcePath:'/fixture/source',bindingDigest:`sha256:${'a'.repeat(64)}`};
const preview = {projectSlug:'project',sourcePath:access.sourcePath,sourceId:'source',bindingDigest:access.bindingDigest,maxFiles:2000};
function inspector(locale = 'en', key = 'node') {
  return <IntlProvider locale={locale} messages={{grayArea:locale === 'ko' ? korean : messages}}>
    <GrayAreaInspector open vaultPath="/fixture/vault" selection={{...selection,key}} onClose={()=>{}} onFocus={()=>{}} onPrepare={()=>{}}/>
  </IntlProvider>;
}
it.each(['en','ko'])('offers the actual bound path and native recovery in %s', async locale => {
  runtime.invoke.mockRejectedValue(access);
  render(inspector(locale));
  const copy = locale === 'ko' ? korean : messages;
  expect(await screen.findByRole('button', {name:copy.selectSourceFolder})).toBeVisible();
  expect(screen.getByText(copy.sourceAccessHint.replace('{path}',access.sourcePath))).toBeVisible();
  expect(runtime.invoke.mock.calls.every(([command])=>command === 'preview_gray_area_scope')).toBe(true);
});
it('says a choice lasts until Atlas quits when a newer Atlas wrote the code folders', async () => {
  runtime.invoke.mockRejectedValue({...access,detail:'granted-by-newer-atlas'});
  render(inspector());
  expect(await screen.findByRole('button', {name:messages.selectSourceFolder})).toBeVisible();
  expect(screen.getByText(messages.sourceAccessNewerHint.replace('{path}',access.sourcePath))).toBeVisible();
});
it.each(['vault-root-not-granted','binding_invalid','binding_ambiguous','unsafe_path','unsupported_platform'])('keeps %s out of source recovery', async error => {
  runtime.invoke.mockRejectedValue(error);
  render(inspector());
  await screen.findByTestId('gray-area-unavailable');
  expect(screen.queryByRole('button',{name:messages.selectSourceFolder})).toBeNull();
});
it.each([null,'failure','mismatch'])('keeps %s refused without scanning', async result => {
  runtime.invoke.mockImplementation((command:string,args?:{selectedSourcePath?:string})=> {
    if(command==='pick_source_directory')return result==='failure'?Promise.reject('picker_failed'):Promise.resolve(result==='mismatch'?'/fixture/other':null);
    return Promise.reject(args?.selectedSourcePath?'source_selection_mismatch':access);
  });
  render(inspector());
  const button = await screen.findByRole('button',{name:messages.selectSourceFolder});
  fireEvent.click(button);
  await waitFor(()=>expect(runtime.invoke).toHaveBeenCalledWith('pick_source_directory',{dialogTitle:messages.sourcePickerTitle}));
  await waitFor(()=>expect(button).not.toBeDisabled());
  if(result)expect(screen.getByText(result==='failure'?messages.sourceSelectionFailed:messages.sourceSelectionMismatch)).toBeVisible();
  expect(button).toHaveFocus();
  expect(runtime.invoke.mock.calls.some(([command])=>command==='read_gray_area_evidence')).toBe(false);
});
it('pins recovery identity and waits for the separate inspection action', async()=> {
  runtime.invoke.mockImplementation((command:string,args?:{selectedSourcePath?:string})=> {
    if(command==='pick_source_directory')return Promise.resolve(access.sourcePath);
    if(command==='read_gray_area_evidence')return new Promise(()=>{});
    return args?.selectedSourcePath?Promise.resolve(preview):Promise.reject(access);
  });
  render(inspector());
  fireEvent.click(await screen.findByRole('button',{name:messages.selectSourceFolder}));
  const inspect=await screen.findByRole('button',{name:messages.inspectFolder});
  expect(screen.getByTestId('gray-area-scope-preview')).toHaveFocus();
  expect(runtime.invoke).toHaveBeenCalledWith('preview_gray_area_scope',{vaultPath:'/fixture/vault',projectSlug:'project',selectedSourcePath:access.sourcePath,expectedBindingDigest:access.bindingDigest});
  expect(runtime.invoke.mock.calls.some(([command])=>command==='read_gray_area_evidence')).toBe(false);
  fireEvent.click(inspect);
  expect(runtime.invoke).toHaveBeenCalledWith('read_gray_area_evidence',expect.objectContaining({expectedBindingDigest:access.bindingDigest,selectedUids:['node']}));
});
it('discards a picker completion after the selected scope changes', async()=> {
  let picked:(value:string)=>void=()=>{};
  runtime.invoke.mockImplementation((command:string)=>command==='pick_source_directory'?new Promise(resolve=>{picked=resolve;}):Promise.reject(access));
  const view=render(inspector());
  fireEvent.click(await screen.findByRole('button',{name:messages.selectSourceFolder}));
  view.rerender(inspector('en','other-node'));
  await waitFor(()=>expect(screen.getByRole('button',{name:messages.selectSourceFolder})).not.toBeDisabled());
  view.rerender(inspector('en','node'));
  picked(access.sourcePath);
  await waitFor(()=>expect(screen.getByRole('button',{name:messages.selectSourceFolder})).not.toBeDisabled());
  expect(runtime.invoke.mock.calls.some(([command,args])=>command==='preview_gray_area_scope'&&args.selectedSourcePath)).toBe(false);
});
it.each(['binding_changed','binding_identity_changed','source_unavailable','unsafe_path'])('keeps a new %s refusal separate from picker recovery', async error=> {
  runtime.invoke.mockImplementation((command:string,args?:{selectedSourcePath?:string})=> {
    if(command==='pick_source_directory')return Promise.resolve(access.sourcePath);
    return Promise.reject(args?.selectedSourcePath?error:access);
  });
  render(inspector());
  fireEvent.click(await screen.findByRole('button',{name:messages.selectSourceFolder}));
  await screen.findByTestId('gray-area-unavailable');
  expect(screen.queryByRole('button',{name:messages.selectSourceFolder})).toBeNull();
  expect(runtime.invoke.mock.calls.some(([command])=>command==='read_gray_area_evidence')).toBe(false);
});

it('without a local folder it says so and makes no source read', async () => {
  render(<IntlProvider locale="en" messages={{grayArea:messages}}>
    <GrayAreaInspector open vaultPath={null} selection={{projectSlug:'sample',uids:['sample'],label:'Sample',key:'sample'}} onClose={()=>{}} onFocus={()=>{}} onPrepare={()=>{}}/>
  </IntlProvider>);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(screen.getByTestId('gray-area-local-folder-required')).toBeVisible();
  expect(runtime.invoke).not.toHaveBeenCalled();
});

const nodeUid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';const projectUid='11111111-1111-4111-8111-111111111111';
const statement='src/a.ts has not been read.';
const snapshot:GrayAreaSnapshot={contract:'grayAreaEvidence:v1',snapshotId:access.bindingDigest,measuredAt:'2026-10-04T00:00:00.000Z',
  basis:{projectSlug:'project',selectedUids:[nodeUid],sourceId:'source',sourceFingerprint:access.bindingDigest,graphDigest:access.bindingDigest,bodyDigest:access.bindingDigest,bindingDigest:access.bindingDigest},
  nodes:[{uid:nodeUid,slug:'elements/a',title:'A',kind:'element',path:'src/a.ts',body:'## Uncertainty\n- '+statement,bodyDigest:access.bindingDigest}],edges:[],imports:[],drift:[],
  recordedReads:[{slug:'elements/a',kind:'unread-file',statement,paths:['src/a.ts'],ranges:[]}],witnesses:[],
  coverage:{filesScanned:1,maxFiles:2000,importsAvailable:true,importsLimited:false,unresolvedImports:0,unsupported:[],readsLimited:false,recordedReadsTotal:1,limits:[]}};
it('keeps opening and local inspection separate from one deliberate analysis with an exact packet',async()=>{
 let release!: (value:boolean)=>void;
 runtime.invoke.mockImplementation((command:string)=>command==='preview_gray_area_scope'?Promise.resolve(preview):command==='read_gray_area_evidence'?Promise.resolve(snapshot):new Promise<boolean>(resolve=>{release=resolve;}));
 const analyze=vi.fn();
 render(<IntlProvider locale="en" messages={{grayArea:messages}}><GrayAreaInspector open vaultPath="/fixture/vault" selection={{projectSlug:'project',projectUid,uids:[nodeUid],label:'A',key:'A'}} onClose={()=>{}} onFocus={()=>{}} onPrepare={()=>{}} canAnalyze runtimeLabel="Measured agent" onAnalyze={analyze}/></IntlProvider>);
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 const action=await screen.findByRole('button',{name:messages.continuation.analyze});
 expect(screen.getByText(access.sourcePath)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:messages.continuation.requestDetails}));
 const disclosed=screen.getByTestId('gray-area-exact-request').textContent;
 expect(analyze).not.toHaveBeenCalled();expect(screen.getByText(messages.continuation.transfer.replace('{runtime}','Measured agent'))).toBeVisible();
 act(()=>{action.dispatchEvent(new MouseEvent('click',{bubbles:true}));action.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
 await waitFor(()=>expect(runtime.invoke.mock.calls.filter(([command])=>command==='check_gray_area_evidence')).toHaveLength(1));
 await act(async()=>{release(true);});
 expect(analyze).toHaveBeenCalledOnce();
 expect(analyze.mock.calls[0][0]).toBe(disclosed);
 const packet=parseInvestigationPacket(analyze.mock.calls[0][0]);
 expect(packet?.projectUid).toBe(projectUid);expect(packet?.candidate.slug).toBe('elements/a');
});

it.each(['scope_limit','scope_invalid'])('offers a narrower scope after %s without retrying or model work',async error=>{
 runtime.invoke.mockImplementation((command:string)=>command==='preview_gray_area_scope'?Promise.resolve(preview):Promise.reject(error));
 const narrow=vi.fn();const analyze=vi.fn();
 render(<IntlProvider locale="en" messages={{grayArea:messages}}><GrayAreaInspector open vaultPath="/fixture/vault" selection={selection} onClose={()=>{}} onFocus={()=>{}} onPrepare={()=>{}} onNarrowScope={narrow} onAnalyze={analyze}/></IntlProvider>);
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 await screen.findByTestId('gray-area-unavailable');
 fireEvent.click(screen.getByRole('button',{name:messages.continuation.chooseScopeAction}));
 expect(narrow).toHaveBeenCalledOnce();expect(analyze).not.toHaveBeenCalled();
 expect(runtime.invoke.mock.calls.filter(([command])=>command==='read_gray_area_evidence')).toHaveLength(1);
});

it('with no agent here offers the way to connect one, not an analysis nobody can run',async()=>{
 runtime.invoke.mockImplementation((command:string)=>Promise.resolve(command==='preview_gray_area_scope'?preview:snapshot));
 render(<IntlProvider locale="en" messages={{grayArea:messages,agentConnect:enMessages.agentConnect}}><GrayAreaInspector open vaultPath="/fixture/vault" selection={{projectSlug:'project',projectUid,uids:[nodeUid],label:'A',key:'A'}} onClose={()=>{}} onFocus={()=>{}} onPrepare={()=>{}}/></IntlProvider>);
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 expect(await screen.findByRole('link',{name:enMessages.agentConnect.title})).toBeVisible();
 expect(screen.getByText(messages.continuation.agentUnavailable)).toBeVisible();
 expect(screen.queryByRole('button',{name:messages.continuation.analyze})).toBeNull();
});

const reads=()=>runtime.invoke.mock.calls.filter(([command])=>command==='read_gray_area_evidence').length;
const broken=[{slug:'capabilities/broken',reason:'missing-uid'}];

it('checks again at one press, and asks first only for a folder the person has not agreed to',async()=>{
 let source=access.sourcePath;let answer:()=>Promise<unknown>=()=>Promise.reject('source_unavailable');
 runtime.invoke.mockImplementation((command:string)=>command==='preview_gray_area_scope'?Promise.resolve({...preview,sourcePath:source}):answer());
 render(inspector());
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 fireEvent.click(await screen.findByRole('button',{name:messages.retry}));
 await waitFor(()=>expect(reads()).toBe(2));
 answer=()=>Promise.resolve(snapshot);
 fireEvent.click(await screen.findByRole('button',{name:messages.retry}));
 expect(await screen.findByText(messages.boundary)).toBeVisible();
 expect(reads()).toBe(3);
 source='/fixture/moved';answer=()=>Promise.resolve(false);
 fireEvent.click(screen.getByRole('button',{name:messages.copy}));
 fireEvent.click(await screen.findByRole('button',{name:messages.refresh}));
 expect(await screen.findByRole('button',{name:messages.inspectFolder})).toBeVisible();
 expect(screen.getByText('/fixture/moved')).toBeVisible();
 expect(reads()).toBe(3);
});

it('names a document the check left out beside its answer, with the way to open it',async()=>{
 runtime.invoke.mockImplementation((command:string)=>Promise.resolve(command==='preview_gray_area_scope'?preview:{...snapshot,leftOut:broken}));
 render(inspector());
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 const notice=await screen.findByTestId('gray-area-left-out');
 expect(notice).toHaveTextContent(messages.leftOut.title);
 expect(notice).toHaveTextContent(`capabilities/broken.md${messages.leftOut.missing}`);
 expect(screen.getByRole('link',{name:'Open capabilities/broken.md'}).getAttribute('href')).toContain('capabilities');
 expect(screen.getByTestId('gray-area-recorded-gap')).toBeVisible();
});

it.each([
 [{code:'scope_invalid',leftOut:broken},messages.leftOut.blocked],
 ['reader_refused',messages.failure.ontology],
 ['vault_limit',messages.failure.tooLarge],
 ['changed_during_read',messages.failure.changed],
])('says what stopped the check, not that the code is unreadable: %o',async(error,sentence)=>{
 runtime.invoke.mockImplementation((command:string)=>command==='preview_gray_area_scope'?Promise.resolve(preview):Promise.reject(error));
 render(inspector());
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 const said=await screen.findByTestId('gray-area-unavailable');
 expect(said).toHaveTextContent(sentence);
 expect(said).not.toHaveTextContent(messages.failure.code);
});

it('offers a draft for the chat only while somebody there could answer',async()=>{
 runtime.invoke.mockImplementation((command:string)=>Promise.resolve(command==='preview_gray_area_scope'?preview:snapshot));
 const panel=(onPrepare?:()=>void)=><IntlProvider locale="en" messages={{grayArea:messages,agentConnect:enMessages.agentConnect}}><GrayAreaInspector open vaultPath="/fixture/vault" selection={selection} onClose={()=>{}} onFocus={()=>{}} onPrepare={onPrepare}/></IntlProvider>;
 const view=render(panel());
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 expect(await screen.findByRole('button',{name:messages.copy})).toBeVisible();
 expect(screen.queryByRole('button',{name:messages.prepare})).toBeNull();
 expect(screen.queryByText(messages.draftOnly)).toBeNull();
 view.rerender(panel(()=>{}));
 expect(screen.getByRole('button',{name:messages.prepare})).toBeVisible();
});

it.each<[Analyses,string[]]>([
 [{kind:'read',runs:[],hasOlder:false,newer:2,damaged:0},['2 earlier analyses were written by a newer Atlas, so a match may be missing here.']],
 [{kind:'read',runs:[],hasOlder:false,newer:1,damaged:1},[messages.continuation.historyLimited,'1 earlier analysis was written by a newer Atlas, so a match may be missing here.']],
 [{kind:'read',runs:[],hasOlder:false,newer:0,damaged:0},[]],
])('says what of the archive was not told: %o',async(told,sentences)=>{
 runtime.invoke.mockImplementation(invokeOf({vault_analyses:()=>told},(command)=>Promise.resolve(command==='preview_gray_area_scope'?preview:snapshot)));
 render(<IntlProvider locale="en" messages={{grayArea:messages}}><GrayAreaInspector open vaultPath="/fixture/vault" vaultHandle={createTauriVaultHandle('/fixture/vault')} selection={{projectSlug:'project',projectUid,uids:[nodeUid],label:'A',key:'A'}} onClose={()=>{}} onFocus={()=>{}} onPrepare={()=>{}}/></IntlProvider>);
 fireEvent.click(await screen.findByRole('button',{name:messages.inspectFolder}));
 await screen.findByTestId('gray-area-recorded-gap');
 for(const sentence of sentences)expect(await screen.findByText(sentence)).toBeVisible();
 expect(screen.queryAllByText(/^Some history was not read|written by a newer Atlas/)).toHaveLength(sentences.length);
});
