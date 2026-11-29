import { expect, test } from '@playwright/test';
import reviewLabels from '../../../messages/ko/analysisWorkbench.json' with { type: 'json' };
import { waitForAnimationsDone, waitForMapStill } from '../settle';
import { installGrayAreaHarness as install, openGrayAreaPreview as open, inspectGrayArea as inspect, waitForGrayAreaTop } from './harness';
import { AXE_PATH } from "../axe-source-path";

// The installed app's content security policy refuses the inline axe script this spec injects.
test.use({ bypassCSP: true });

test('reviews the exact folder before any scan and shows bounded actual source with preserved path focus',async({page})=>{
  await page.setViewportSize({width:1512,height:949});await install(page);await open(page);
  expect(await page.evaluate(()=> (window as unknown as {__gray:{calls:{command:string}[]}}).__gray.calls.filter(c=>c.command==='read_gray_area_evidence').length)).toBe(0);
  await page.getByRole('button',{name:'Check this folder',exact:true}).click();
  const panel=page.getByTestId('gray-area-inspector');await expect(page.getByTestId('gray-area-missing-link')).toBeVisible();
  await waitForGrayAreaTop(page);
  await page.setViewportSize({width:390,height:949});
  await waitForGrayAreaTop(page);
  await page.setViewportSize({width:1512,height:949});
  await page.getByRole('button',{name:/src\/retry\/index.ts:1/}).first().click();
  await expect(page.getByTestId('gray-area-source-witness')).toContainText('canWrite(request)');
  await expect(page.getByTestId('gray-area-source-witness')).toContainText('SHA256');
  await expect(page.getByRole('region',{name:'Code excerpt',exact:true})).toBeFocused();
  await expect.poll(()=>page.getByRole('button',{name:'Close code excerpt'}).evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
  await page.getByRole('button',{name:'Close code excerpt'}).click();
  await expect(page.getByRole('button',{name:/src\/retry\/index.ts:1/}).first()).toBeFocused();
  await page.getByRole('button',{name:'Show both concepts on map'}).first().click();
  await expect(panel).toBeVisible();await expect(page.getByTestId('gray-area-missing-link')).toBeVisible();
  await waitForAnimationsDone(panel);
  for(const width of [390,768,1040]){
    await page.setViewportSize({width,height:949});
    await expect.poll(()=>panel.evaluate(e=>{const r=e.getBoundingClientRect();return Math.max(-r.left,r.right-innerWidth,-r.top,r.bottom-innerHeight);})).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button',{name:'Scope, limits and permissions',exact:true}).click();
  await expect(page.getByRole('list',{name:'Code folders checked'}).getByRole('listitem')).toHaveText(['src/research','src/retry']);
});

test('prepares an editable investigation without sending a provider turn or writing',async({page})=>{
  await install(page);await inspect(page);
  await page.getByRole('button',{name:'Add draft to chat',exact:true}).first().click();
  const composer=page.getByRole('textbox',{name:'Message'});await expect(composer).toContainText('Retry dispatch');
  await page.getByTestId('acp-chat-seated-detail').click();
  const detail=page.getByTestId('acp-chat-seated-detail-text');await expect(detail).toContainText('grayAreaInvestigation:v1');
  await expect(detail).toContainText('Passes the request to the local write-policy decision.');
  const state=await page.evaluate(()=> (window as unknown as {__atlasLibraryWorkHarness:{snapshot:()=>{calls:{method:string}[];writes:unknown[]}}}).__atlasLibraryWorkHarness.snapshot());
  expect(state.calls.filter(c=>c.method==='session/prompt')).toHaveLength(0);expect(state.writes).toHaveLength(0);
});

test('a changed evidence version blocks source opening and copying; session folding is reversible',async({page})=>{
  await install(page);await inspect(page);
  await page.getByRole('button',{name:'Hide for now',exact:true}).first().click();
  await expect(page.getByTestId('gray-area-missing-link')).toHaveCount(0);
  await page.getByRole('button',{name:/Show 1 hidden suggestion/}).click();
  await expect(page.getByTestId('gray-area-missing-link')).toBeVisible();
  await page.evaluate(()=>{(window as unknown as {__gray:{current:boolean}}).__gray.current=false;});
  await page.getByRole('button',{name:'Copy prompt',exact:true}).first().click();
  await expect(page.getByTestId('gray-area-inspector')).toContainText('the ontology or the folder connection changed');
  await expect(page.getByRole('button',{name:'Copy prompt',exact:true}).first()).toBeDisabled();
  await expect(page.getByTestId('gray-area-source-witness')).toHaveCount(0);
});

test('distinct references from one concept control their own candidate details',async({page})=>{
  await install(page);
  await page.evaluate(()=>{
    const w=window as unknown as {__TAURI_INTERNALS__:{invoke:(command:string,args?:unknown)=>Promise<unknown>}};
    const invoke=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command,args)=>{
      const result=await invoke(command,args);
      if(command!=='read_gray_area_evidence')return result;
      const snapshot=structuredClone(result) as {imports:unknown[]};
      snapshot.imports.push({from:'src/retry/index.ts',to:'src/types/index.ts',kind:'static',sourceRole:'production',importUsage:'value'});
      return snapshot;
    };
  });
  await open(page);await page.getByRole('button',{name:'Check this folder',exact:true}).click();
  const cards=page.getByTestId('gray-area-missing-link');await expect(cards).toHaveCount(2);
  const headers=cards.locator(':scope > button[aria-controls]');
  const ids=await headers.evaluateAll(items=>items.map(e=>e.getAttribute('aria-controls')));
  expect(new Set(ids).size).toBe(2);
  await headers.nth(1).click();
  await expect.poll(()=>cards.nth(1).evaluate(article=>{
    const button=article.querySelector('button[aria-controls]')!;
    return button.getAttribute('aria-expanded')==='true'&&article.contains(document.getElementById(button.getAttribute('aria-controls')!));
  })).toBe(true);
});

test('source invalidation at a low action reveals focused recovery',async({page})=>{
  await page.setViewportSize({width:1040,height:768});await install(page);await inspect(page);
  await page.getByRole('button',{name:/src\/retry\/index.ts:1/}).first().click();
  await expect(page.getByTestId('gray-area-source-witness')).toBeVisible();
  await page.evaluate(()=>{(window as unknown as {__gray:{current:boolean}}).__gray.current=false;});
  await page.getByRole('button',{name:'Copy prompt',exact:true}).first().click();
  const recovery=page.getByTestId('gray-area-inspector').getByRole('status').filter({hasText:'the ontology or the folder connection changed'});
  await expect(recovery).toBeFocused();
  await expect.poll(()=>recovery.evaluate(e=>{
    const r=e.getBoundingClientRect();const body=e.closest('[data-testid="gray-area-body"]')!.getBoundingClientRect();
    return r.top>=body.top&&r.bottom<=body.bottom;
  })).toBe(true);
  await page.keyboard.press('Tab');
  await expect(recovery.getByRole('button')).toBeFocused();
});

test('the inspector, candidate detail, scope and source open with nonempty WCAG coverage',async({page})=>{
  await page.setViewportSize({width:1512,height:949});await install(page);await open(page);
  const receipts: unknown[]=[];
  const audit=async(state:string)=>{
    await waitForAnimationsDone(page.getByTestId('gray-area-inspector'));
    await page.addScriptTag({path:AXE_PATH});
    const result=await page.evaluate(async()=>{
      const axe=(window as unknown as {axe:{run:(root:Document,options:unknown)=>Promise<{passes:unknown[];violations:unknown[]}>}}).axe;
      const result=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
      return {rulesPassed:result.passes.length,violations:result.violations};
    });
    receipts.push({state,...result});
    expect(result.rulesPassed,state).toBeGreaterThanOrEqual(15);
    expect(result.violations,state).toEqual([]);
  };
  await audit('folder preview');
  await page.getByRole('button',{name:'Check this folder',exact:true}).click();
  await expect(page.getByTestId('gray-area-missing-link').getByText('Observed',{exact:true})).toBeVisible();
  await audit('candidate detail');
  await page.getByRole('button',{name:'Scope, limits and permissions',exact:true}).click();
  await expect(page.getByRole('list',{name:'Code folders checked'})).toBeVisible();
  await audit('scope disclosure');
  await page.getByRole('button',{name:/src\/retry\/index.ts:1/}).first().click();
  await expect(page.getByRole('region',{name:'Code excerpt',exact:true})).toBeFocused();
  await audit('code excerpt');
});

test('a comparison from the saved Hex view draws both elements on the flat recorded path',async({page})=>{
  await page.setViewportSize({width:1512,height:949});await install(page);
  await page.goto('/en/topology/?p=elements/retry-dispatch&view=hex&e2e=1&guides=off');
  await expect(page.getByTestId('hex-board-map')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('atlas.appearance.hex-board'))).toBe('on');
  await inspect(page);
  await page.getByRole('button',{name:'Show both concepts on map',exact:true}).click();
  await expect(page.getByTestId('topology-view-3d')).toHaveAttribute('data-map-view','flat');
  await expect(page.getByTestId('hex-board-map')).toHaveCount(0);
  const map=page.getByTestId('ontology-map');
  await expect(map).toHaveAttribute('data-map-lens','path');
  await expect(map).toHaveAttribute('data-path-node-count','3');
  await expect(map).toHaveAttribute('data-path-edge-count','2');
  await waitForMapStill(page);
  const endpoints=await page.evaluate(()=>{
    const probe=window.__atlasMap!;const camera=probe.camera()!;
    return probe.nodes().filter(n=>n.label==='Retry dispatch'||n.label==='Write policy').map(n=>({
      id:n.id,label:n.label,hidden:n.hidden,visible:!n.hidden&&(n.alpha??1)>0.05&&n.x-n.radius>=0&&n.x+n.radius<=camera.width&&n.y-n.radius>=0&&n.y+n.radius<=camera.height,
    }));
  });
  expect(endpoints).toHaveLength(2);expect(endpoints.every(n=>n.visible)).toBe(true);
  await expect(page.getByTestId('gray-area-inspector')).toBeVisible();
  await expect(page.getByTestId('gray-area-missing-link')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>({view:new URLSearchParams(location.search).get('view'),saved:localStorage.getItem('atlas.appearance.hex-board')}))).toEqual({view:null,saved:'off'});
});

test('a prepared pair draft leads with its localized topic, retains folded evidence and retires its topic when cleared',async({page})=>{
  await page.setViewportSize({width:1512,height:949});await install(page,{runtimeIds:['claude-acp','codex-acp']});await page.goto('/ko/topology/?p=elements/retry-dispatch&guides=off');
  await page.getByTestId('map-detail-panel-more-menu-trigger').click();await page.getByTestId('map-detail-panel-action-gray-area').click();
  await page.getByRole('button',{name:'이 폴더에서 검사',exact:true}).click();
  await page.getByRole('button',{name:'지도에서 두 개념 보기',exact:true}).click();
  await page.getByRole('button',{name:'대화에 초안 넣기',exact:true}).first().click();
  const dock=page.getByTestId('analysis-workbench');const heading=dock.getByRole('heading',{level:2});
  await expect(heading).toContainText('재시도 전달');await expect(heading).toContainText('쓰기 권한 규칙');
  const composer=page.getByRole('textbox',{name:'메시지',exact:true});
  await expect(composer).toContainText('재시도 전달');await expect(composer).toContainText('쓰기 권한 규칙');
  await expect(composer).not.toContainText('grayAreaInvestigation:v1');
  await expect(page.getByTestId('acp-chat-suggestions')).toHaveCount(0);await expect(page.getByTestId('acp-starting-suggestions')).toHaveCount(0);
  await waitForAnimationsDone(dock);  await page.getByTestId('acp-chat-seated-detail').click();
  const detail=page.getByTestId('acp-chat-seated-detail-text');await expect(detail).toContainText('grayAreaInvestigation:v1');await expect(detail).toContainText('bodyDigest');await expect(detail).toContainText('requestedMode');
  await composer.fill('제가 고친 조사 질문이에요');
  await page.getByTestId('acp-chat-runtime').click();await page.getByRole('option',{name:'Codex',exact:true}).click();
  await expect(composer).toHaveText('제가 고친 조사 질문이에요');await expect(heading).toContainText('재시도 전달');
  await dock.getByRole('tab',{name:reviewLabels.history,exact:true}).click();await expect(heading).not.toContainText('재시도 전달');
  await dock.getByRole('tab',{name:'대화',exact:true}).click();await expect(heading).toContainText('재시도 전달');
  await composer.fill('');await expect(heading).not.toContainText('재시도 전달');
  await page.getByTestId('acp-chat-runtime').click();await page.getByRole('option',{name:'Claude Agent',exact:true}).click();
  await expect(composer).toHaveText('');await expect(heading).not.toContainText('재시도 전달');
  await composer.fill('다른 질문을 준비해요');await expect(heading).not.toContainText('재시도 전달');
  const state=await page.evaluate(()=> (window as unknown as {__atlasLibraryWorkHarness:{snapshot:()=>{calls:{method:string}[];writes:unknown[]}}}).__atlasLibraryWorkHarness.snapshot());
  expect(state.calls.filter(c=>c.method==='session/prompt')).toHaveLength(0);expect(state.writes).toHaveLength(0);
});


test('a new explicit investigation restores its topic after an ordinary draft was retired',async({page})=>{
  await page.setViewportSize({width:1512,height:949});await install(page);
  await page.getByTestId('map-detail-panel-more-menu-trigger').click();await page.getByTestId('map-detail-panel-action-meaning').click();
  await page.getByTestId('analysis-workbench').getByRole('tab',{name:'Conversation',exact:true}).click();
  const composer=page.getByRole('textbox',{name:'Message',exact:true});
  await expect(composer).toBeVisible();await composer.fill('An ordinary draft');await composer.fill('');
  await page.getByTestId('analysis-workbench').getByRole('button',{name:/close/i}).click();
  await inspect(page);
  await page.getByRole('button',{name:'Run analysis',exact:true}).click();
  await expect(page.getByTestId('analysis-workbench').getByRole('heading',{level:2})).toContainText('Retry dispatch');
  await expect(page.getByTestId('analysis-workbench').getByRole('heading',{level:2})).toContainText('Write policy');
  await composer.fill('A new editable follow-up');await composer.fill('');
  await expect(page.getByTestId('analysis-workbench').getByRole('heading',{level:2})).toHaveText('Retry dispatch');
});
