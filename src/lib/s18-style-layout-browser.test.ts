// S18 (S12 Lows 2b / 2c) in real headless Chromium with the app's Tailwind CSS: the real StylePanel at the pane widths
// 256 (minimum) and 288 (default), EN + TH, light + dark.
//  - 2c: the Font select and the Link target input stack under their caption only at ≤ 279 px, so at 256 px their value
//    is not truncated; at 288 px the one-line row is unchanged (control on the caption's line).
//  - 2b: the unlinked padding / margin sides (flush footer) start under the caption TEXT (the 12 px dot + gap inset).
// S18_SHOTS=<dir> also writes before/after-style shots (used by the shot run, with S18_TAG=before|after).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, bootBrowser, closeBrowser, openPage, sleep, type Browser } from "@/lib/cdp-kit.test";
import { s14Css } from "@/lib/s14-fixture.test";
import { s15Doc } from "@/lib/s18-doc.test";
import type { PageDocument } from "@/schema";

const SRC = join(import.meta.dir, "..");
const ENTRY = join(SRC, "components", "editor", "s15-style-browser-entry.tsx");
const BODY = `<div style="display:flex;height:760px"><div id="style" style="width:288px;height:760px;display:flex;flex-direction:column"></div></div>`;
const SHOTS = process.env.S18_SHOTS ?? "";
const TAG = process.env.S18_TAG ?? "x";

function doc(extra: Record<string, Record<string, unknown>> = {}): PageDocument {
  const d = structuredClone(s15Doc());
  for (const [id, style] of Object.entries(extra)) d.nodes[id].style = { ...(d.nodes[id].style ?? {}), ...style };
  return d;
}
function withHref(d: PageDocument, id: string, href: string): PageDocument {
  d.nodes[id].props = { ...d.nodes[id].props, href } as PageDocument["nodes"][string]["props"];
  return d;
}

let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, BODY, await s14Css());
  if (b.bundleError) throw new Error(b.bundleError);
}, 120000);
afterAll(() => closeBrowser(b));
const ev = <T,>(js: string) => b!.cdp.eval<T>(js);

async function setup(node: string, width: number, locale: "en" | "th", theme: "light" | "dark") {
  const d = doc({ b1: { padding: { t: 1, r: 2, b: 3, l: 4 }, margin: { t: 4, r: 8, b: 12, l: 16 } } });
  await openPage(b!, withHref(d, "b1", "https://example.com/pricing"), `window.__SELECT=${JSON.stringify(node)};try{localStorage.setItem("wb.locale",${JSON.stringify(locale)})}catch{}`);
  await ev(`document.getElementById('style').style.width='${width}px';document.documentElement.classList.toggle('dark',${theme === "dark"});1`);
  await sleep(400);
}

type Row = { captionText: number; captionTop: number; captionBottom: number; ctlLeft: number; ctlTop: number; ctlRight: number; truncated: boolean; value: string };
// the FieldRow of a control: caption = first child of the row's flex line
const ROW_JS = (sel: string) => `(()=>{const c=document.querySelector(${JSON.stringify(sel)});if(!c)return null;
 const line=c.closest('.space-y-1')?.firstElementChild;const cap=line?.firstElementChild;
 const tw=document.createTreeWalker(cap,NodeFilter.SHOW_TEXT);let txt=null;while(tw.nextNode()){if(tw.currentNode.textContent.trim()){txt=tw.currentNode;break}}
 const rg=document.createRange();rg.selectNode(txt);const tr=rg.getBoundingClientRect();
 const cr=c.getBoundingClientRect();const cbr=cap.getBoundingClientRect();
 const inner=c.matches('input')?c:c.querySelector('[data-slot=select-value],span')||c;
 return {captionText:tr.left,captionTop:cbr.top,captionBottom:cbr.bottom,ctlLeft:cr.left,ctlTop:cr.top,ctlRight:cr.right,truncated:inner.scrollWidth>inner.clientWidth+1,value:(inner.textContent||c.value||'').trim()}})()`;

type ShotClip = { x: number; y: number; width: number; height: number; scale: number };
async function shot(name: string, clip?: ShotClip) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const r = await b!.cdp.send("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
}
async function panelClip(scale = 2): Promise<ShotClip> {
  return ev<ShotClip>(`(()=>{const r=document.getElementById('style').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:760,scale:${scale}}})()`);
}

for (const locale of ["en", "th"] as const) {
  test(`S18 2c ${locale}: Font select and Link target stack under the caption at 256 px (value not truncated) and stay on one line at 288 px`, async () => {
    if (!CHROME) return;
    const later: (() => void)[] = [];
    for (const theme of ["light", "dark"] as const) {
      await setup("h1", 256, locale, theme);
      const font256 = await ev<Row | null>(ROW_JS("#sf-fontFamily"));
      expect(font256, "font row at 256").not.toBeNull();
      await ev(`document.getElementById('sf-fontFamily')?.scrollIntoView({block:'center'})`);
      await sleep(150);
      await shot(`${TAG}-2c-${locale}-font-256-${theme}.png`, await panelClip());
      later.push(() => expect(font256!.ctlTop, `${locale} ${theme} font control below caption at 256`).toBeGreaterThanOrEqual(font256!.captionBottom - 1));
      later.push(() => expect(font256!.truncated, `${locale} ${theme} font value truncated at 256: ${font256!.value}`).toBe(false));

      await ev(`document.getElementById('style').style.width='288px'`);
      await sleep(300);
      const font288 = (await ev<Row>(ROW_JS("#sf-fontFamily")));
      await shot(`${TAG}-2c-${locale}-font-288-${theme}.png`, await panelClip());
      later.push(() => expect(font288.ctlTop, `${locale} ${theme} font control on the caption line at 288`).toBeLessThan(font288.captionBottom - 1));
    }
    for (const theme of ["light", "dark"] as const) {
      await setup("b1", 256, locale, theme);
      await ev(`(()=>{const e=document.querySelector('#pf-btn-href');if(e&&'value' in e){}})()`);
      const link256 = await ev<Row | null>(ROW_JS("#pf-btn-href"));
      expect(link256, "link target row at 256").not.toBeNull();
      await ev(`document.getElementById('pf-btn-href')?.scrollIntoView({block:'center'})`);
      await sleep(150);
      await shot(`${TAG}-2c-${locale}-link-256-${theme}.png`, await panelClip());
      later.push(() => expect(link256!.ctlTop, `${locale} ${theme} link control below caption at 256`).toBeGreaterThanOrEqual(link256!.captionBottom - 1));
      await ev(`document.getElementById('style').style.width='288px'`);
      await sleep(300);
      const link288 = (await ev<Row>(ROW_JS("#pf-btn-href")));
      await shot(`${TAG}-2c-${locale}-link-288-${theme}.png`, await panelClip());
      later.push(() => expect(link288.ctlTop, `${locale} ${theme} link control on the caption line at 288`).toBeLessThan(link288.captionBottom - 1));
    }
    for (const f of later) f(); // assertions after every shot is taken
  }, 180000);

  test(`S18 2b ${locale}: unlinked padding / margin sides start under the caption text at 256 px`, async () => {
    if (!CHROME) return;
    const later: (() => void)[] = [];
    for (const theme of ["light", "dark"] as const) {
      await setup("b1", 256, locale, theme);
      const m = await ev<{ rows: { label: string; captionText: number; footerLeft: number }[] }>(`(()=>{const rows=[];
        for(const id of ['sf-padding','sf-margin']){const foot=document.getElementById(id+'-label');if(!foot)continue;
          const row=foot.closest('.space-y-1');const footer=row?.lastElementChild;if(footer===row?.firstElementChild)continue;
          const tw=document.createTreeWalker(foot,NodeFilter.SHOW_TEXT);let txt=null;while(tw.nextNode()){if(tw.currentNode.textContent.trim()){txt=tw.currentNode;break}}
          const rg=document.createRange();rg.selectNode(txt);const cell=footer.querySelector('input')||footer.firstElementChild;
          rows.push({label:txt.textContent.trim(),captionText:rg.getBoundingClientRect().left,footerLeft:cell.getBoundingClientRect().left})}
        return {rows}})()`);
      expect(m.rows.length, "padding + margin rows").toBe(2);
      await ev(`document.getElementById('sf-padding-label')?.scrollIntoView({block:'center'})`);
      await sleep(150);
      await shot(`${TAG}-2b-${locale}-spacing-256-${theme}.png`, await panelClip());
      later.push(() => { for (const r of m.rows) expect(Math.abs(r.footerLeft - r.captionText), `${locale} ${theme} ${r.label}: footer ${r.footerLeft} vs caption text ${r.captionText}`).toBeLessThanOrEqual(1); });
    }
    for (const f of later) f(); // assertions after every shot is taken
  }, 180000);
}
void withHref;


test("S18.1 i18n: the Link-target missing-page message follows the UI language (EN English, TH Thai)", async () => {
  if (!CHROME) return;
  const later: (() => void)[] = [];
  for (const locale of ["en", "th"] as const) {
    for (const theme of ["light", "dark"] as const) {
      const d = doc({ b1: { padding: { t: 1, r: 2, b: 3, l: 4 } } });
      await openPage(b!, withHref(d, "b1", "/about/team/contact"), `window.__SELECT="b1";try{localStorage.setItem("wb.locale",${JSON.stringify(locale)})}catch{}`);
      await ev(`document.getElementById('style').style.width='288px';document.documentElement.classList.toggle('dark',${theme==="dark"});1`);
      await sleep(400);
      await ev(`document.getElementById('pf-btn-href')?.scrollIntoView({block:'center'})`);
      await sleep(150);
      const msg = await ev<string>(`document.getElementById('pf-btn-href-msg')?.textContent ?? ''`);
      await shot(`${TAG}-link-error-${locale}-${theme}.png`, await panelClip());
      later.push(() => {
        if (locale === "th") expect(msg).toBe("ไม่มีหน้านี้ในโปรเจกต์");
        else {
          expect(msg).not.toContain("ไม่มี");
          expect(msg).toBe("This page is not in the project");
        }
      });
    }
  }
  for (const f of later) f();
}, 180000);
