/**
 * The script `index.html` runs before first paint: it picks the language of the window from the path,
 * else the stored choice, else the system list (the order `detectLocale` answers in), marks the
 * installed app, the text size and a rail with names, and sends a plain browser at a language's root on to the overview
 * page, and an old `/download#section` or `/overview#section` link on to the overview section that now holds it. It is written as text because it must run before any bundle loads, and the document's policy
 * allows it inline by its hash (`script-src 'self'` plus the hash the build computes from this text,
 * `web-content-security-policy.ts`): the root's redirect script is the only other inline script.
 */
export interface BootScriptOptions {
  /** Locale code to the `lang` value of `<html>` (`zh` is `zh-Hans`). */
  htmlLang: Readonly<Record<string, string>>;
  defaultLocale: string;
  storageKey: string;
}

const holds = (section: string, old: readonly string[]) => Object.fromEntries(old.map((id) => [id, section]));

/**
 * Sections old `/download#…` and `/overview#…` links name, and the section of today's overview that
 * holds what each carried; `''` is the top of the page, and a path is another page of the site.
 */
export const OLD_OVERVIEW_SECTIONS: Readonly<Record<string, string>> = {
  faq: '/guide/trust/',
  leaves: '/guide/trust/',
  teach: '/guide/organization-folder/',
  ...holds('', ['screens', 'demo', 'ship', 'source']),
  ...holds('tasks', ['again', 'workStatus']),
  ...holds('waiting', ['refund', 'wait', 'forYou']),
  ...holds('overlap', ['map', 'open', 'build', 'start', 'loop', 'steps', 'search', 'same-part']),
  ...holds('merge', ['git']),
  ...holds('accounts', ['agents']),
  ...holds('rest', ['review', 'stock', 'tiles', 'every-day', 'places', 'around', 'tickets', 'changes', 'architecture', 'library', 'thisComputer', 'atlasHand', 'myConstellation']),
};

export function buildBootScript({ htmlLang, defaultLocale, storageKey }: BootScriptOptions): string {
  const codes = Object.keys(htmlLang);
  return [
    'try{',
    'var d=document.documentElement;',
    `var m=${JSON.stringify(htmlLang)};`,
    'var has=function(k){return typeof k==="string"&&Object.prototype.hasOwnProperty.call(m,k);};',
    'var s=location.pathname.split("/");var c=null;',
    'for(var i=0;i<s.length;i++){if(has(s[i])){c=s[i];break;}}',
    `if(c===null){try{var t=localStorage.getItem(${JSON.stringify(storageKey)});if(has(t))c=t;}catch(e){}}`,
    'if(c===null){var l=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||""];',
    'for(var j=0;j<l.length&&c===null;j++){var p=String(l[j]).toLowerCase().split("-");var h=p[0];',
    'if(h==="zh"){var hant=false;for(var k=1;k<p.length;k++){if(p[k]==="hant"||p[k]==="tw"||p[k]==="hk"||p[k]==="mo")hant=true;}if(!hant&&has("zh"))c="zh";}',
    'else if(has(h))c=h;}}',
    `d.lang=m[c===null?${JSON.stringify(defaultLocale)}:c];`,
    'try{var z=localStorage.getItem("atlas.appearance.text-size");if(z==="large"||z==="larger")d.setAttribute("data-text-size",z);if(localStorage.getItem("atlas.appearance.rail-names")==="names")d.setAttribute("data-rail-names","names");}catch(e){}',
    'if(window.isTauri){d.setAttribute("data-shell","desktop");}',
    `else{var r=/\\/(${codes.join('|')})(\\/download|\\/overview)?\\/?$/.exec(location.pathname),f=String(location.hash||"").slice(1);`,
    `var x=${JSON.stringify(OLD_OVERVIEW_SECTIONS)},g=Object.prototype.hasOwnProperty.call(x,f)?x[f]:null;`,
    'if(r){var o=location.pathname.slice(0,r.index).replace(/^\\/+/,"/")+"/"+r[1],b=o+"/overview/";',
    'if(!r[2])location.replace(b);',
    'else if(g!==null){if(g[0]==="/")location.replace(o+g);',
    'else if(r[2]!=="/overview")location.replace(b+(g?"#"+g:""));',
    'else if(g)location.replace("#"+g);else history.replaceState(null,"",location.pathname+location.search);}}}',
    '}catch(e){}',
  ].join('');
}
