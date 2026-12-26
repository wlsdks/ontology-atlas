import { describe, expect, it } from 'vitest';
import type { RecordedAnalysis } from '@/shared/contract/vault';
import { buildGrayAreaCandidates } from '../candidates';
import { buildGrayAreaInvestigation } from '../investigation';
import type { GrayAreaSnapshot } from '../tauri-gray-area';
import { answerRecordOf } from './answer-record';
import { improvementRequest } from './improvement-request';

const hash=`sha256:${'a'.repeat(64)}`;
const projectUid='11111111-1111-4111-8111-111111111111';
const uid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const statement='src/a.ts has not been read.';
const snapshot:GrayAreaSnapshot={contract:'grayAreaEvidence:v1',snapshotId:hash,measuredAt:'2026-10-04T00:00:00.000Z',
  basis:{projectSlug:'project',selectedUids:[uid],sourceId:'source',sourceFingerprint:hash,graphDigest:hash,bodyDigest:hash,bindingDigest:hash},
  nodes:[{uid,slug:'elements/a',title:'A',kind:'element',path:'src/a.ts',body:`## Uncertainty\n- ${statement}`,bodyDigest:hash}],
  edges:[],imports:[],drift:[],recordedReads:[{slug:'elements/a',kind:'unread-file',statement,paths:['src/a.ts'],ranges:[]}],witnesses:[],
  coverage:{filesScanned:1,maxFiles:2000,importsAvailable:true,importsLimited:false,unresolvedImports:0,unsupported:[],readsLimited:false,recordedReadsTotal:1, dates: 'compared', undated: 0,limits:[]}};
const text=buildGrayAreaInvestigation(snapshot,buildGrayAreaCandidates(snapshot)[0],{projectUid,explicit:true});
const asked={text,snapshot,projectUid};

describe('what the answer to an app-composed investigation is kept under',()=>{
  it('binds exact targets and source',()=>{
    expect(answerRecordOf(asked)).toEqual({projectSlug:'project',projectUid,targetSlugs:['elements/a'],sourceFingerprint:hash});
  });
  it('refuses another project or a user-edited request',()=>{
    expect(answerRecordOf({...asked,projectUid:uid})).toBeNull();
    expect(answerRecordOf({...asked,text:text+'\nEdited'})).toBeNull();
  });
  it('refuses a request whose snapshot was replaced while keeping its text',()=>{
    expect(answerRecordOf({...asked,snapshot:{...snapshot,basis:{...snapshot.basis,sourceFingerprint:'changed'}}})).toBeNull();
  });
  it('binds the request for a sentence to the same evidence and to the answer it rests on',()=>{
    const answer={id:'run',createdAt:'2026-10-04T00:00:00.000Z',answer:'It no longer holds.',origin:{runtimeId:'claude-acp'}} as RecordedAnalysis;
    const request=improvementRequest(text,answer);
    expect(answerRecordOf({...asked,text:request,answer})?.targetSlugs).toEqual(['elements/a']);
    expect(answerRecordOf({...asked,text:request,answer:{...answer,answer:'Another.'}})).toBeNull();
  });
});
