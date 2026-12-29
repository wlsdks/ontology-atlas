import { expect, test, type Page } from "@playwright/test";

import "../../atlas-map-probe";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { waitForMapSettled, waitForMapStill } from "../../settle";
import { openMapOnApp } from "../open-map-on-app";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";

/**
 * Names on Flat in a crowded folder of several projects: a mark is an obstacle to every name but its
 * own. Read from the boxes the app really draws, in Korean, whose names are short and dense.
 */
type Project = readonly [title: string, domains: readonly (readonly [title: string, capabilities: number])[]];

const VERBS = ["등록", "조회", "승인", "알림", "정산", "추천"];

function folderOf(projects: readonly Project[]): Record<string, string> {
  const files: Record<string, string> = {};
  projects.forEach(([title, domains], p) => {
    const key = `p${String(p).padStart(2, "0")}`;
    files[`${key}.md`] = `---\nkind: project\ntitle: ${title}\ndomains: [${domains.map((_, d) => `domains/${key}-d${d}`).join(", ")}]\n---\n`;
    domains.forEach(([name, count], d) => {
      const capabilities = Array.from({ length: count }, (_, c) => `capabilities/${key}-d${d}-c${c}`);
      files[`domains/${key}-d${d}.md`] = `---\nkind: domain\ntitle: ${name}\ncapabilities: [${capabilities.join(", ")}]\n---\n`;
      capabilities.forEach((id, c) => {
        files[`${id}.md`] = `---\nkind: capability\ntitle: ${name} ${VERBS[c]}\ndomain: domains/${key}-d${d}\n${c === 0 && d > 0 ? `dependencies: [capabilities/${key}-d${d - 1}-c0]\n` : ""}---\n`;
      });
    });
  });
  return files;
}

const PACKAGES = ["로그 수집", "알림 전송", "인증 토큰", "파일 저장", "결제 연동", "주소 검색", "메일 발송", "이미지 변환", "번역", "캐시", "설정 읽기"];
const PARTS = [["받기", "보내기"], ["만들기", "검증"], ["읽기", "쓰기"], ["조회", "갱신"]];
const SHOP: Project = ["매장 앱", [["주문", 6], ["결제", 5], ["회원", 5], ["재고", 4], ["배송", 4], ["상품", 6]]];
const FOLDERS = {
  "one large and eleven small": { projects: [SHOP, ...PACKAGES.map((name, k): Project => [name, PARTS[k % 4]!.slice(0, 1 + (k % 2)).map((part) => [`${name} ${part}`, 3] as const)])], named: 12 },
  "thirty alike": { projects: Array.from({ length: 30 }, (_, k): Project => [`패키지 ${k + 1}`, [[`입력 ${k + 1}`, 3], [`처리 ${k + 1}`, 3], [`출력 ${k + 1}`, 3]]]), named: 27 },
};

/** Every name that meets a disc not its own or another concept's name, and how many projects are named. */
async function readNames(page: Page, slackPx = 0.01) {
  return page.evaluate((slack) => {
    const map = window.__atlasMap!;
    const probe = map.dial!() as DialProbe;
    const texts = probe.texts.filter((t) => t.alpha > 0.5);
    // Close to one project no domain may be drawn, and then its project's own disc is out of the window too.
    const domainRadius = probe.discs.find((d) => d.id.startsWith("domain:"))?.r ?? 0;
    // The probe lists a project's name but not its disc, which draws at a domain's size.
    const projects = map.nodes().filter((n) => n.kind === "project").map((n) => ({ id: n.id, x: n.x, y: n.y, r: domainRadius }));
    const met: string[] = [];
    for (const t of texts) {
      for (const d of [...probe.discs, ...projects]) {
        const off = Math.hypot(Math.max(t.box.minX - d.x, 0, d.x - t.box.maxX), Math.max(t.box.minY - d.y, 0, d.y - t.box.maxY));
        if (d.id !== t.id && off < d.r - slack) met.push(`${t.text} on ${d.id} by ${(d.r - off).toFixed(1)} at ${probe.zoomRatio.toFixed(2)}`);
      }
      for (const o of texts) {
        if (o.id !== t.id && t.box.minX < o.box.maxX && t.box.maxX > o.box.minX && t.box.minY < o.box.maxY && t.box.maxY > o.box.minY) met.push(`${t.text} on ${o.text}`);
      }
    }
    return { met, projects: texts.filter((t) => t.role === "project").length, shown: texts.map((t) => t.id) };
  }, slackPx);
}

for (const viewport of [{ width: 1512, height: 950 }, { width: 1040, height: 720 }]) {
  test.describe(`at ${viewport.width}`, () => {
    test.use({ viewport });
    for (const [name, { projects, named }] of Object.entries(FOLDERS)) {
      test(`${name}: no name stands on another mark or name, zoomed in or out`, async ({ page }) => {
        await installDesktopRailRuntime(page, folderOf(projects), undefined, { replaceFixture: true });
        await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off&index=collapsed", { waitUntil: "domcontentloaded" });
        await waitForMapSettled(page);
        await waitForMapStill(page);
        const overview = await readNames(page);
        expect(overview.met).toEqual([]);
        expect(overview.projects).toBeGreaterThanOrEqual(named);

        // Closer and closer to the project in the middle, until its own marks have left the window.
        const key = await page.evaluate(() => {
          const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
          const off = (n: { x: number; y: number }) => Math.hypot(n.x - canvas.width / 2, n.y - canvas.height / 2);
          return window.__atlasMap!.nodes().filter((n) => n.kind === "project").sort((a, b) => off(a) - off(b))[0]!.id.slice("project:".length);
        });
        const own = (id: string) => id.includes(key);
        let closest: { marks: (string | null)[]; shown: (string | null)[] } | null = null;
        let before = overview.shown;
        for (let k = 0; k < 8; k += 1) {
          const at = await page.evaluate((id) => {
            const n = window.__atlasMap!.nodes().find((node) => node.id === id)!;
            const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
            return { x: canvas.left + n.x, y: canvas.top + n.y };
          }, `project:${key}`);
          await page.mouse.move(at.x, at.y);
          await page.mouse.wheel(0, -240);
          // A concept under the pointer always shows its name, so nothing is pointed at while it is read.
          await page.mouse.move(viewport.width - 4, viewport.height / 2);
          await waitForMapStill(page);
          // Names are placed for a zoom step, and a camera resting inside one draws them a fraction of a pixel off.
          const { met, shown } = await readNames(page, 0.5);
          expect(met, `zoom ${k}`).toEqual([]);
          const inWindow = await page.evaluate(() => window.__atlasMap!.nodes().filter((n) => n.kind !== "element" && n.x > 160 && n.x < innerWidth - 160 && n.y > 60 && n.y < document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect().height - 120).map((n) => n.id));
          expect(before.filter((id) => inWindow.includes(id!) && !shown.includes(id)), `zoom ${k} drops no name still in the window`).toEqual([]);
          before = shown;
          const marks = inWindow.filter(own);
          if (marks.length < 4) break;
          closest = { marks, shown };
        }
        expect(closest, "the project's own marks filled the window").not.toBeNull();
        expect(closest!.marks.filter((id) => !closest!.shown.includes(id)), "its names are all back").toEqual([]);
      });
    }

    test("a domain whose own capabilities stand on all four sides of it is named", async ({ page }) => {
      await installDesktopRailRuntime(page, folderOf(FOLDERS["one large and eleven small"].projects), undefined, { replaceFixture: true });
      await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off&index=collapsed", { waitUntil: "domcontentloaded" });
      await waitForMapSettled(page);
      await waitForMapStill(page);
      const { shown } = await readNames(page);
      const [orders, ...others] = SHOP[1].map((_, d) => shown.includes(`domain:p00-d${d}`));
      expect(orders).toBe(true);
      expect(others.filter(Boolean).length).toBeGreaterThanOrEqual(4);
    });
  });
}
