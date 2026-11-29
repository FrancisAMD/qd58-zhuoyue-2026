import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const source = readFileSync(new URL("../button-feedback.js", import.meta.url), "utf8");
const listeners = new Map();
class FakeElement { closest(selector) { return selector === "button" ? this : null; } }
class FakeHTMLElement extends FakeElement {}
const handlers = new WeakMap();
Object.defineProperties(FakeHTMLElement.prototype, {
  onclick: { configurable: true, get() { return handlers.get(this)?.onclick || null; }, set(value) { const entry = handlers.get(this) || {}; entry.onclick = value; handlers.set(this, entry); } },
  onsubmit: { configurable: true, get() { return handlers.get(this)?.onsubmit || null; }, set(value) { const entry = handlers.get(this) || {}; entry.onsubmit = value; handlers.set(this, entry); } }
});
class FakeButton extends FakeHTMLElement {
  constructor(text="提交") {
    super(); this.disabled=false; this.dataset={}; this.style={minWidth:""};
    this.attributes=new Map(); this.classes=new Set();
    this.classList={add:v=>this.classes.add(v),remove:v=>this.classes.delete(v),contains:v=>this.classes.has(v)};
    this.textContent=text; this.isConnected=true;
  }
  getBoundingClientRect(){return {width:112}}
  getAttribute(n){return this.attributes.has(n)?this.attributes.get(n):null}
  setAttribute(n,v){this.attributes.set(n,String(v))}
  removeAttribute(n){this.attributes.delete(n)}
}
class FakeForm extends FakeHTMLElement {constructor(button){super();this.button=button}querySelector(){return this.button}}
const document={addEventListener(type,listener){const group=listeners.get(type)||[];group.push(listener);listeners.set(type,group)}};
const window={setTimeout,clearTimeout};
runInNewContext(source,{window,document,Element:FakeElement,HTMLElement:FakeHTMLElement,HTMLButtonElement:FakeButton,HTMLFormElement:FakeForm,Promise,WeakMap,Date});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const busyGuard=listeners.get("click")[0];
const button=new FakeButton("保存");let calls=0;
button.onclick=async()=>{calls++;await wait(150);return "saved"};
const running=button.onclick({target:button});
assert.equal(button.disabled,true);assert.equal(button.dataset.buttonQueued,"true");
let prevented=false,stopped=false;
busyGuard({target:button,preventDefault(){prevented=true},stopImmediatePropagation(){stopped=true}});
assert.equal(prevented,true);assert.equal(stopped,true);
await wait(120);
assert.equal(button.classList.contains("button-is-loading"),true);
assert.equal(button.getAttribute("aria-busy"),"true");
assert.equal(await running,"saved");
assert.equal(button.disabled,false);assert.equal(button.classList.contains("button-is-loading"),false);
assert.equal(button.getAttribute("aria-busy"),null);assert.equal(calls,1);
const submitButton=new FakeButton("登录"),form=new FakeForm(submitButton);
form.onsubmit=async()=>{await wait(140);return "logged-in"};
const submission=form.onsubmit({target:form,submitter:submitButton});
assert.equal(submitButton.disabled,true);await wait(110);
assert.equal(submitButton.classList.contains("button-is-loading"),true);
assert.equal(await submission,"logged-in");assert.equal(submitButton.disabled,false);
const cooldown=new FakeButton("获取验证码");
cooldown.onclick=async()=>{cooldown.dataset.buttonKeepDisabled="true";await wait(140)};
await cooldown.onclick({target:cooldown});assert.equal(cooldown.disabled,true);
const navigation=new FakeButton("返回");let navigated=false;
navigation.onclick=()=>{navigated=true};navigation.onclick({target:navigation});
assert.equal(navigated,true);assert.equal(navigation.classList.contains("button-is-loading"),false);

const staticNavigation=new FakeButton("查看同校同学");
staticNavigation.dataset.buttonFeedback="static";
let staticNavigationCalls=0;
staticNavigation.onclick=async()=>{staticNavigationCalls++;await wait(150);return "navigated"};
const staticNavigationRun=staticNavigation.onclick({target:staticNavigation});
assert.equal(staticNavigation.disabled,false,"static journey navigation must never be disabled by async feedback");
await wait(120);
assert.equal(staticNavigation.classList.contains("button-is-loading"),false,"static journey navigation must never show the spinner");
assert.equal(staticNavigation.dataset.buttonQueued,undefined,"static journey navigation must not enter the loading queue");
assert.equal(await staticNavigationRun,"navigated");
assert.equal(staticNavigation.disabled,false);
assert.equal(staticNavigationCalls,1);
console.log("Button feedback smoke tests passed: async click/form busy state, duplicate protection, restore and cooldown preservation.");
