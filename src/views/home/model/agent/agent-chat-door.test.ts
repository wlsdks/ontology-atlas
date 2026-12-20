import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

import { agentChatDoor, keyBranchYieldsToRuntime, type AgentChatDoorInput } from './agent-chat-door';
import { parseHomeRouteState } from '../route-state/url-state';

const homePageSource = readFileSync('src/views/home/ui/HomePage.tsx', 'utf8');
const indexSource = readFileSync('src/views/home/model/index-panel/use-topology-index-presentation.tsx', 'utf8');
const agentSource = readFileSync('src/views/home/model/agent/use-topology-agent-orchestration.tsx', 'utf8');
const dockSource = readFileSync('src/views/home/ui/map-overlays/TopologyAgentDock.tsx', 'utf8');

function frameWidthOwners(source: string): string[] {
  const file = ts.createSourceFile('HomePage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const owners: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node)) {
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
      if (attributes.some((attribute) => attribute.name.getText(file) === 'data-agent-dock-frame')) {
        const style = attributes.find((attribute) => attribute.name.getText(file) === 'style')?.initializer;
        const value = style && ts.isJsxExpression(style) ? style.expression : null;
        const width = value && ts.isObjectLiteralExpression(value)
          ? value.properties.find((property) => ts.isPropertyAssignment(property) && property.name.getText(file) === 'width') : null;
        if (width && ts.isPropertyAssignment(width) && ts.isConditionalExpression(width.initializer)) {
          const condition = width.initializer.condition;
          const parts = ts.isBinaryExpression(condition) && condition.operatorToken.kind === ts.SyntaxKind.BarBarToken
            ? [condition.left, condition.right] : [condition];
          for (const part of parts) if (ts.isIdentifier(part)) owners.push(part.text);
          expect(width.initializer.whenFalse.getText(file)).toMatch(/^['"]0px['"]$/);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return owners.sort();
}

/** All 16 combinations of the four inputs, so the invariant holds exhaustively. */
const ALL: AgentChatDoorInput[] = [];
for (const hasRuntime of [false, true]) {
  for (const runtimeOpen of [false, true]) {
    for (const keyOpen of [false, true]) {
      for (const hasAskIntent of [false, true]) {
        ALL.push({ hasRuntime, runtimeOpen, keyOpen, hasAskIntent });
      }
    }
  }
}

describe('one chat window: which branch owns it', () => {
  it('no input combination gives both branches the window', () => {
    // The two open states must never both be true.
    for (const input of ALL) {
      const door = agentChatDoor(input);
      expect(
        door.runtime && door.key,
        `both chat windows opened: ${JSON.stringify(input)}`,
      ).toBe(false);
    }
  });

  it('open means one of the two owns the window, so the chip does not lie', () => {
    for (const input of ALL) {
      const door = agentChatDoor(input);
      expect(door.open, JSON.stringify(input)).toBe(door.runtime || door.key);
    }
  });

  it('the coding agent owns the window when one exists', () => {
    const door = agentChatDoor({
      hasRuntime: true,
      runtimeOpen: true,
      keyOpen: true,
      hasAskIntent: false,
    });
    expect(door).toEqual({ runtime: true, key: false, open: true });
  });

  it('the key branch owns the window without a coding agent', () => {
    const door = agentChatDoor({
      hasRuntime: false,
      runtimeOpen: true,
      keyOpen: true,
      hasAskIntent: false,
    });
    expect(door).toEqual({ runtime: false, key: true, open: true });
  });

  it('an ask-about-this from a node goes to the same window', () => {
    expect(
      agentChatDoor({
        hasRuntime: true,
        runtimeOpen: false,
        keyOpen: false,
        hasAskIntent: true,
      }),
    ).toEqual({ runtime: true, key: false, open: true });
    expect(
      agentChatDoor({
        hasRuntime: false,
        runtimeOpen: false,
        keyOpen: false,
        hasAskIntent: true,
      }),
    ).toEqual({ runtime: false, key: true, open: true });
  });

  it('a whole-graph flow request goes to the same window of the installed coding agent', () => {
    const route = parseHomeRouteState({ ask: 'business-flow' });

    expect(route.askBusinessFlow).toBe(true);
    expect(
      agentChatDoor({
        hasRuntime: true,
        runtimeOpen: false,
        keyOpen: false,
        hasAskIntent: route.askBusinessFlow,
      }),
    ).toEqual({ runtime: true, key: false, open: true });
    // INDEX and the first-run card yield on the arrival frame, or the door opens into a squeezed
    // map.
    expect(homePageSource).toContain("<TopologyAgentDock");
    expect(homePageSource).toContain("useTopologyAgentOrchestration({");
    expect(indexSource).toMatch(
      /const agentDockRequestedOpen\s*=\s*[\s\S]{0,260}routeState\.askBusinessFlow/,
    );
    // The route handoff enters the same open function as a button, which drives both width
    // and `Surface` open.
    expect(agentSource).toMatch(
      /const routeAskDockRequestRef[\s\S]{0,1800}openVaultAgent\(\);/,
    );
    expect(agentSource).toMatch(
      /if \(usesRuntime\)[\s\S]{0,220}setAcpDockFrameOpen\(true\)/,
    );
    expect(frameWidthOwners(dockSource)).toEqual(['acpDockFrameOpen']);
    const missingRuntime = dockSource.replace('width: acpDockFrameOpen ?', 'width: chatMounted ?');
    expect(frameWidthOwners(missingRuntime)).not.toEqual(['acpDockFrameOpen']);
  });

  it('a flow request only fills the composer in both branches and never auto-sends', () => {
    expect(
      dockSource.match(
        /prefillRequest=\{vaultAgentPrefill \?\? askPrefill\}/g,
      ),
    ).toHaveLength(2);
    expect(dockSource).not.toMatch(
      /openingRequest=\{[^}]*askPrefill[^}]*\}/,
    );
  });

  it('a key window opened before detection found the coding agent yields to it', () => {
    const openedBeforeDetection = { runtimeOpen: false, keyOpen: true, hasAskIntent: false };
    expect(keyBranchYieldsToRuntime({ ...openedBeforeDetection, hasRuntime: false })).toBe(false);
    expect(keyBranchYieldsToRuntime({ ...openedBeforeDetection, hasRuntime: true })).toBe(true);
  });

  it('nothing yields without a coding agent, while the coding agent owns the window, or with nothing open', () => {
    for (const input of ALL) {
      const door = agentChatDoor(input);
      if (!input.hasRuntime || door.runtime || !door.open) {
        expect(keyBranchYieldsToRuntime(input), JSON.stringify(input)).toBe(false);
      }
    }
  });

  it('nothing opens when nobody opened it', () => {
    expect(
      agentChatDoor({
        hasRuntime: true,
        runtimeOpen: false,
        keyOpen: false,
        hasAskIntent: false,
      }),
    ).toEqual({ runtime: false, key: false, open: false });
  });
});
