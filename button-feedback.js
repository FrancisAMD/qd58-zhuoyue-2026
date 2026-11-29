/* Shared async button feedback for the QD58 member and admin pages. */
(() => {
  "use strict";
  const active = new WeakMap();
  const SHOW_AFTER_MS = 90;
  const MIN_VISIBLE_MS = 420;
  const delay = milliseconds => new Promise(resolve => window.setTimeout(resolve, milliseconds));
  function findButton(element, event, type) {
    if (type === "submit") {
      if (event?.submitter instanceof HTMLButtonElement) return event.submitter;
      return element?.querySelector?.('button[type="submit"],button:not([type]),input[type="submit"]') || null;
    }
    const target = event?.target;
    if (target instanceof Element) {
      const button = target.closest("button");
      if (button) return button;
    }
    return element instanceof HTMLButtonElement ? element : null;
  }
  function start(button, options = {}) {
    if (!(button instanceof HTMLButtonElement) || button.dataset.buttonFeedback === "static" || active.has(button)) return null;
    const disabledBefore = Object.prototype.hasOwnProperty.call(options, "disabledBefore")
      ? Boolean(options.disabledBefore) : button.disabled;
    if (disabledBefore) return null;
    const rect = button.getBoundingClientRect();
    const previousMinWidth = button.style.minWidth;
    const previousAriaLabel = button.getAttribute("aria-label");
    const previousAriaBusy = button.getAttribute("aria-busy");
    const startedAt = Date.now();
    const busyLabel = previousAriaLabel || button.textContent.trim() || "当前操作";
    if (rect.width > 0) button.style.minWidth = Math.ceil(rect.width) + "px";
    delete button.dataset.buttonQueued;
    button.classList.add("button-is-loading");
    button.dataset.buttonPending = "true";
    button.setAttribute("aria-busy", "true");
    button.setAttribute("aria-label", busyLabel + "，正在处理中");
    button.disabled = true;
    let finished = false;
    const finish = async () => {
      if (finished) return;
      const remaining = Math.max(0, MIN_VISIBLE_MS - (Date.now() - startedAt));
      if (button.isConnected) await delay(remaining);
      if (finished) return;
      finished = true;
      active.delete(button);
      if (!button.isConnected) return;
      button.classList.remove("button-is-loading");
      delete button.dataset.buttonPending;
      if (previousAriaBusy === null) button.removeAttribute("aria-busy");
      else button.setAttribute("aria-busy", previousAriaBusy);
      if (previousAriaLabel === null) button.removeAttribute("aria-label");
      else button.setAttribute("aria-label", previousAriaLabel);
      if (button.style.minWidth === Math.ceil(rect.width) + "px") button.style.minWidth = previousMinWidth;
      button.disabled = button.dataset.buttonKeepDisabled === "true" ? true : disabledBefore;
    };
    active.set(button, finish);
    return finish;
  }
  function track(button, result, disabledBefore) {
    if (!button || button.dataset.buttonFeedback === "static" || !result || typeof result.then !== "function" || disabledBefore) return result;
    button.dataset.buttonQueued = "true";
    button.disabled = true;
    let settled = false, finish = null;
    const showTimer = window.setTimeout(() => {
      if (!settled) finish = start(button, { disabledBefore });
    }, SHOW_AFTER_MS);
    return Promise.resolve(result).finally(async () => {
      settled = true;
      window.clearTimeout(showTimer);
      if (finish) await finish();
      else if (button.isConnected) {
        delete button.dataset.buttonQueued;
        button.disabled = button.dataset.buttonKeepDisabled === "true" ? true : disabledBefore;
      }
    });
  }
  function wrapHandler(element, property, handler) {
    if (typeof handler !== "function" || handler.__qd58ButtonFeedbackWrapped) return handler;
    const wrapped = function (event) {
      const button = findButton(element, event, property === "onsubmit" ? "submit" : "click");
      const disabledBefore = button ? button.disabled : false;
      const result = handler.apply(this, arguments);
      return track(button, result, disabledBefore);
    };
    Object.defineProperty(wrapped, "__qd58ButtonFeedbackWrapped", { value: true });
    return wrapped;
  }
  function patchHandlerProperty(property, prototype) {
    let owner = prototype, descriptor = null;
    while (owner && !descriptor) {
      descriptor = Object.getOwnPropertyDescriptor(owner, property);
      if (!descriptor) owner = Object.getPrototypeOf(owner);
    }
    if (!owner || !descriptor || typeof descriptor.set !== "function" || typeof descriptor.get !== "function") return;
    Object.defineProperty(owner, property, {
      configurable: descriptor.configurable,
      enumerable: descriptor.enumerable,
      get() { return descriptor.get.call(this); },
      set(handler) { descriptor.set.call(this, wrapHandler(this, property, handler)); }
    });
  }
  function run(button, action) {
    if (!(button instanceof HTMLButtonElement) || button.disabled || active.has(button)) return Promise.resolve(undefined);
    if (button.dataset.buttonFeedback === "static") return Promise.resolve().then(action);
    const finish = start(button);
    if (!finish) return Promise.resolve(undefined);
    return Promise.resolve().then(action).finally(finish);
  }
  patchHandlerProperty("onclick", HTMLElement.prototype);
  patchHandlerProperty("onsubmit", HTMLElement.prototype);
  if (typeof HTMLFormElement !== "undefined") patchHandlerProperty("onsubmit", HTMLFormElement.prototype);
  document.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (!button || (!active.has(button) && button.dataset.buttonQueued !== "true")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  document.addEventListener("submit", event => {
    const button = findButton(event.target, event, "submit");
    if (!button || (!active.has(button) && button.dataset.buttonQueued !== "true")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  window.ButtonFeedback = Object.freeze({ start, run });
})();
