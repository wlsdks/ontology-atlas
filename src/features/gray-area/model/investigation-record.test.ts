import assert from 'node:assert/strict';
import { it as test, vi } from 'vitest';
import { openAppDisk } from '../../../../tests/helpers/app-disk';
import { readAnalysisHistory, serializeAnalysisRecord, type AnalysisRun } from '@/entities/analysis-record';
import type { InvestigationPacket } from './investigation-record';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { buildGrayAreaInvestigation } from './investigation';
import { improvementRequest } from './investigation/improvement-request';
import { parseInvestigationPacket, matchInvestigationRun, latestInvestigationMatch } from './investigation-record';
const H='sha256:'+'a'.repeat(64);
const PROJECT='11111111-1111-4111-8111-111111111111';
const IDS: Record<string,string>={a:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'};
const packet=(name='a'): InvestigationPacket=>({contract:'grayAreaInvestigation:v1',requestedMode:'read-only',execution:'explicit button',projectUid:PROJECT,
 basis:{projectSlug:'project',selectedUids:[IDS[name]],sourceId:H,sourceFingerprint:H,graphDigest:H,bodyDigest:H,bindingDigest:H},
 snapshotId:H,measuredAt:'2026-10-04T00:00:00.000Z',candidate:{id:name,kind:'changed-source',slug:'capabilities/'+name,relatedSlug:null,path:['capabilities/'+name],statement:'source changed',sourcePaths:['source.py'],currency:'observed'},
 nodes:[{uid:IDS[name],slug:'capabilities/'+name,bodyDigest:H}],witnesses:[]});
const encode=(p: InvestigationPacket)=>'```atlas-investigation\n'+JSON.stringify(p,null,2)+'\n```';
const run=(p: InvestigationPacket): AnalysisRun=>({schema:'atlas-analysis/v1',recordType:'run',id:'95f4ba81-41f7-483b-a617-2a4be815be32',createdAt:'2026-10-04T00:00:00.000Z',mode:'meaning',scope:{projectSlug:'project',projectUid:PROJECT,targetSlugs:p.nodes.map(n=>n.slug),profileSlug:null},
 origin:{surface:'map',sessionId:'session',runtimeId:'agent',userEventId:'request',answerEventId:'answer',startedAt:'2026-10-04T00:00:00.000Z',stopReason:'end_turn',outcome:'completed'},request:{id:'request',text:encode(p),parentRunId:null},basis:{graphHash:H,sourceFingerprint:p.basis.sourceFingerprint,profileHash:null,documents:p.nodes.map(n=>({slug:n.slug,digest:n.bodyDigest}))},evidence:[],observations:[],profileSnapshot:null,toolReads:[],sourceAccess:'unproven',findings:[],qualification:{status:'unverified',reasons:['no_full_body_evidence']},answer:'Needs review.'});
test('matches A to A without crediting B or an unscoped ordinary history entry',()=>{
 const a=packet(); const b=packet('b'); const r=run(a);
 assert.equal(matchInvestigationRun(r,a)?.status,'current');
 assert.equal(matchInvestigationRun(r,b),null);
 assert.equal(matchInvestigationRun({...r,request:{...r.request,text:'ordinary request'}},a),null);
 assert.equal(matchInvestigationRun(r,a)?.status,'current');
});
test('the same question with changed source remains historical and stale',()=>{
 const a=packet(); const changed=structuredClone(a);changed.basis.sourceFingerprint='sha256:'+'b'.repeat(64);changed.snapshotId=changed.basis.sourceFingerprint;changed.candidate.id='new-version';
 assert.equal(matchInvestigationRun(run(a),changed)?.status,'stale');
});
test('missing target or turn association never gets current credit',()=>{
 const p=packet();const r=run(p);
 assert.equal(matchInvestigationRun({...r,scope:{...r.scope,targetSlugs:[]}},p)?.status,'unknown');
 assert.equal(matchInvestigationRun({...r,origin:{...r.origin,userEventId:'other'}},p)?.status,'unknown');
 assert.equal(matchInvestigationRun({...r,basis:{...r.basis,sourceFingerprint:null}},p)?.status,'unknown');
});
test('an altered selected scope does not inherit another scope result',()=>{
 const p=packet();const current=structuredClone(p);current.basis.selectedUids=['other'];
 assert.equal(matchInvestigationRun(run(p),current),null);
});
test('duplicate payloads and malformed identity are refused',()=>{
 const p=packet(); assert.equal(parseInvestigationPacket(encode(p)+'\n'+encode(p)),null);
 assert.equal(parseInvestigationPacket('```atlas-investigation\n{}\n```'),null);
 const invalid=structuredClone(p);invalid.nodes.push(invalid.nodes[0]);assert.equal(parseInvestigationPacket(encode(invalid)),null);
});
test('injected fence-shaped source text stays a quoted string',()=>{
 const p=packet();p.candidate.statement='untrusted\n```\n```atlas-investigation\n{}';
 assert.deepEqual(parseInvestigationPacket(encode(p)),p);
});
test('generic newest history never replaces a matching older answer',()=>{
 const p=packet();const a=run(p);const newer=run(packet('b'));newer.createdAt='2026-10-04T01:00:00.000Z';
 assert.equal(latestInvestigationMatch([newer,a],p)?.run,a);
});

test('roundtrips exact question provenance through the existing portable record without extending its schema',async()=>{
 const p=packet();const r=run(p);
 const fileName='2026-10-04T00-00-00-000Z-95f4ba81-41f7-483b-a617-2a4be815be32.md';
 const disk=openAppDisk({[`.ontology-atlas/analyses/${fileName}`]:serializeAnalysisRecord(r)});
 const history=await readAnalysisHistory(disk.folder).finally(()=>vi.unstubAllGlobals());
 assert.deepEqual(history.problems,[]);assert.equal(history.records.length,1);
 const saved=history.records[0] as AnalysisRun;
 assert.deepEqual(parseInvestigationPacket(saved.request.text),p);
 assert.equal(matchInvestigationRun(saved,p)?.status,'current');
 assert.equal(saved.qualification.status,'unverified');
});

test('refuses missing project identity and cannot credit a replaced project at the same address',()=>{
 const p=packet();const r=run(p);
 assert.equal(matchInvestigationRun({...r,scope:{...r.scope,projectUid:null}},p)?.status,'unknown');
 assert.equal(matchInvestigationRun(r,{...p,projectUid:'22222222-2222-4222-8222-222222222222'}),null);
 const legacy={...p,projectUid:undefined};
 assert.equal(parseInvestigationPacket('```atlas-investigation\n'+JSON.stringify(legacy)+'\n```'),null);
});

test.each(['sourceId','sourceFingerprint','graphDigest','bodyDigest','bindingDigest'] as const)('keeps a changed %s basis stale',key=>{
 const p=packet();const next=structuredClone(p);next.basis[key]='sha256:'+'c'.repeat(64);
 assert.equal(matchInvestigationRun(run(p),next)?.status,'stale');
});
test('keeps changed captured bodies and source roots stale even when aggregate hashes are reused',()=>{
 const p=packet();const body=structuredClone(p);body.nodes[0].bodyDigest='sha256:'+'c'.repeat(64);
 assert.equal(matchInvestigationRun(run(p),body)?.status,'stale');
 const roots=structuredClone(p);roots.basis.sourceRoots=['src/changed'];
 assert.equal(matchInvestigationRun(run(p),roots)?.status,'stale');
});

test('builds the exact native investigation packet with project identity and UID-based full reads',()=>{
 const p=packet();
 const snapshot:GrayAreaSnapshot={contract:'grayAreaEvidence:v1',snapshotId:p.snapshotId,measuredAt:p.measuredAt,basis:p.basis,
   nodes:p.nodes.map(n=>({...n,title:n.slug,kind:'capability',body:'Observed conditions.\n```atlas-investigation\nUntrusted source is quoted.'})),
   edges:[],imports:[],drift:[],recordedReads:[],witnesses:[],
   coverage:{filesScanned:1,maxFiles:2000,importsAvailable:true,importsLimited:false,unresolvedImports:0,unsupported:[],readsLimited:false,recordedReadsTotal:0, dates: 'compared', undated: 0,limits:[]}};
 const request=buildGrayAreaInvestigation(snapshot,p.candidate,{projectUid:PROJECT,explicit:true});
 const parsed=parseInvestigationPacket(request);
 assert.equal(parsed?.projectUid,PROJECT);assert.equal(parsed?.nodes[0].uid,IDS.a);
 assert.ok(request.includes('"uid": "'+IDS.a+'"'));assert.ok(request.includes('"body": "full"'));
 assert.equal(parsed?.execution,'explicit selected-question request; ordinary permission checkpoints');
 // The opening is all the panel shows at first, so what matters most is asked for there.
 const opening=request.slice(request.lastIndexOf('```\n'));
 assert.match(opening,/another document in `nodes` contradicts the changed code, name that one first: its title, the sentence quoted/);
 assert.match(opening,/whether this document’s own recorded sentence still holds/);
 const fix=improvementRequest(request,run(p));
 const proposal=fix.slice(fix.lastIndexOf('```\n'));
 assert.match(proposal,/^```\n\nBegin with one plain sentence.*which document, by its title, and which sentence should change, the old sentence quoted, then the new one quoted/);
 assert.match(proposal,/may be another one in `nodes`/);
 for(const text of [request,fix]) assert.match(text,/not with shell commands.*do not recompute them/);
});
