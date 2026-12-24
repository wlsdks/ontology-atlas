import { act, cleanup, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, expect, it, vi } from 'vitest';
import { useInvestigationHistory } from './use-investigation-history';

const archive=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('@/entities/analysis-record',()=>({readAnalyses:archive.read}));
afterEach(()=>{cleanup();archive.read.mockReset();});
const a={name:'A'} as FileSystemDirectoryHandle;
const b={name:'B'} as FileSystemDirectoryHandle;
const empty={kind:'absent'};
const older={kind:'read',runs:[],hasOlder:true,newer:0,damaged:0};

it('reads history once for the inspection and ignores an older read after a newer archive event',async()=>{
  let old!: (page:typeof empty)=>void;
  archive.read.mockImplementationOnce(()=>new Promise(resolve=>{old=resolve;})).mockResolvedValueOnce(older);
  const hook=renderHook(()=>useInvestigationHistory(a));
  expect(archive.read).toHaveBeenCalledExactlyOnceWith(a);
  act(()=>window.dispatchEvent(new Event('atlas-analysis-records-changed')));
  await waitFor(()=>expect(hook.result.current).toEqual(older));
  await act(async()=>{old(empty);});
  expect(hook.result.current).toEqual(older);
});
it('does not carry A into B or infer absence when history cannot be read',async()=>{
  let old!: (page:typeof empty)=>void;
  archive.read.mockImplementationOnce(()=>new Promise(resolve=>{old=resolve;})).mockResolvedValueOnce({kind:'unreadable'});
  const hook=renderHook(({handle})=>useInvestigationHistory(handle),{initialProps:{handle:a}});
  hook.rerender({handle:b});
  await waitFor(()=>expect(hook.result.current).toEqual({kind:'unreadable'}));
  await act(async()=>{old(empty);});
  expect(hook.result.current).toEqual({kind:'unreadable'});
});
