/** The questions a walk asks the page. Each is the body of a function the page runs. */

const SHOWN = `const shown=(e)=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=="hidden"};
const nameOf=(e)=>(e.getAttribute("aria-label")||e.innerText||e.value||e.placeholder||e.title||"").trim().replace(/\\s+/g," ");`;
const CONTROLS =
  'button,a,[role=button],[role=tab],[role^=menuitem],[role=option],[role=radio],[role=switch],[role=treeitem],[role=combobox],input,textarea,select,label,summary,[contenteditable=true]';

/** Finds one control by its shown name, or by `css=<selector>`, the top dialog or menu first. */
export function findControl(query) {
  return `${SHOWN}
const query=${JSON.stringify(query)};let found=[];
if(query.startsWith("css="))found=[...document.querySelectorAll(query.slice(4))].filter(shown);
else{const all=[...document.querySelectorAll(${JSON.stringify(CONTROLS)})].filter(shown);
const top=[...document.querySelectorAll("[role=dialog],[role=alertdialog],[role=menu]")].filter(shown).pop();
for(const group of top?[all.filter((e)=>top.contains(e)),all]:[all]){for(const fits of [(n)=>n===query,(n)=>n.startsWith(query),(n)=>n.includes(query)]){found=group.filter((e)=>fits(nameOf(e)));if(found.length)break}if(found.length)break}}
if(!found.length)return null;const e=found[0];e.scrollIntoView({block:"nearest",inline:"nearest"});
const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,over=document.elementFromPoint(x,y);
return {x,y,name:nameOf(e).slice(0,80),disabled:e.disabled===true||e.getAttribute("aria-disabled")==="true",
covered:over&&!e.contains(over)&&!over.contains(e)?over.outerHTML.slice(0,120):null}`;
}

/** What a person can read now: the open dialog alone, or the screen. */
export function shownText(limit) {
  return `const top=[...document.querySelectorAll("[role=dialog],[role=alertdialog]")].filter((e)=>e.getAttribute("aria-modal")!=="false"&&e.getBoundingClientRect().width>0).pop();
return location.pathname+location.search+"\\n"+(top?"[dialog] "+top.innerText:document.body.innerText).replace(/\\n{2,}/g,"\\n").slice(0,${limit})`;
}

export const CONTROL_LIST = `${SHOWN}
return [...document.querySelectorAll(${JSON.stringify(CONTROLS)})].filter(shown).map((e)=>{const r=e.getBoundingClientRect();
return nameOf(e).slice(0,60)+" @"+Math.round(r.x+r.width/2)+","+Math.round(r.y+r.height/2)+(e.disabled||e.getAttribute("aria-disabled")==="true"?" (disabled)":"")})`;

/** Changes while the page still loads, lays out or moves. */
export const STILLNESS = `return document.body.innerText.length+":"+document.querySelectorAll("*").length+":"+document.getAnimations().filter((a)=>a.playState==="running"&&a.effect.getTiming().iterations!==Infinity).length+location.href`;

/** What a return must find again: the place, the chosen things, the typed text, the scroll, the focus. */
export const SCREEN_STATE = `${SHOWN}
const inMain=(s)=>[...document.querySelectorAll(s.split(",").map((one)=>"main "+one).join(","))].filter(shown);
return {place:decodeURIComponent(location.pathname+location.search),
chosen:inMain("[aria-selected=true],[aria-pressed=true],[aria-checked=true],[aria-expanded=true],[aria-current]").map((e)=>nameOf(e).slice(0,40)).slice(0,20),
typed:inMain("input,textarea").filter((e)=>e.type!=="checkbox"&&e.type!=="radio"&&e.value).map((e)=>e.value.slice(0,60)),
scrolled:[document.querySelector("main"),...document.querySelectorAll("main *")].filter((e)=>e&&e.scrollTop>4&&shown(e)).map((e)=>(e.dataset.testid||e.tagName.toLowerCase())+":"+Math.round(e.scrollTop)).slice(0,8),
focus:document.activeElement===document.body?null:nameOf(document.activeElement).slice(0,60)}`;

/** Scrolls the widest list or document on the screen, so a return has a place to lose. */
export const SCROLL_DOWN = `const room=[...document.querySelectorAll("main,main *")].filter((e)=>e.clientHeight>200&&e.scrollHeight>e.clientHeight+120&&/auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a,b)=>b.clientWidth-a.clientWidth);
if(room[0])room[0].scrollTop=300;return room.length`;
