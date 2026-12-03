(() => {
  const byId = id => document.getElementById(id);
  const form = byId("deleteAccountForm");
  const modal = byId("modal");
  const status = byId("deletePreflightMsg");
  const statusCard = byId("deleteEligibilityCard");
  const statusTitle = byId("deletePreflightTitle");
  const challenge = byId("deleteCaptcha");
  const challengeHint = byId("deleteCaptchaHint");
  const cancel = byId("cancelDeleteAccount");
  let checking = false;

  if (!form || !modal || !status || !challenge) return;

  function showDeleteDialog() {
    document.querySelectorAll("#modal .auth-form").forEach(item => {
      item.hidden = item !== form;
    });
    byId("authTabs").hidden = true;
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
    form.reset();
  }

  function setLocked(locked) {
    form.querySelectorAll("input, button").forEach(control => {
      if (control !== cancel) {
        control.disabled = locked;
        if (!locked) delete control.dataset.buttonKeepDisabled;
      }
    });
    cancel.disabled = false;
    challenge.classList.toggle("challenge-disabled", locked);
    form.dataset.preflight = locked ? "blocked" : "allowed";
  }

  function setStatus(message, state = "checking") {
    status.textContent = message;
    if (statusCard) {
      statusCard.dataset.state = state;
      statusCard.setAttribute("aria-busy", state === "checking" ? "true" : "false");
    }
    if (statusTitle) {
      statusTitle.textContent = ({
        checking: "正在核实团队资格",
        ready: "资格检查通过",
        blocked: "暂不符合删除条件",
        error: "暂时无法完成检查"
      })[state] || "账号删除资格";
    }
  }

  async function checkEligibility() {
    if (typeof window.call !== "function") throw new Error("客户端尚未完成初始化");
    return window.call("/account/delete/preflight");
  }

  function blockWithMessage(message, state = "error") {
    setLocked(true);
    const sendControl = byId("deleteSend");
    if (sendControl) sendControl.dataset.buttonKeepDisabled = "true";
    if (challengeHint) {
      challengeHint.hidden = false;
      challengeHint.textContent = "Cloudflare Challenge 暂不可用；短信验证码和密码输入已锁定。";
    }
    setStatus(message, state);
  }

  async function openDeleteAccount(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (checking) return;
    checking = true;
    const feedback = window.ButtonFeedback?.start(openButton);
    showDeleteDialog();
    setLocked(true);
    if (challengeHint) {
      challengeHint.hidden = false;
      challengeHint.textContent = "正在确认团队组长状态，确认通过后才会启用人机验证。";
    }
    setStatus("正在核实你是否仍担任有其他成员的小组组长。","checking");

    try {
      const result = await checkEligibility();
      if (result.canDelete !== true) {
        blockWithMessage("你仍是有其他成员的小组组长。请先转让组长身份，并等待对方接受后再继续。","blocked");
        return;
      }
      setLocked(false);
      if (challengeHint) challengeHint.hidden = true;
      setStatus("团队资格检查已通过。继续完成 Cloudflare 验证、短信验证码和当前密码验证即可提交删除。","ready");
      if (typeof window.auth === "function") window.auth("deleteAccount");
    } catch (error) {
      blockWithMessage("暂时无法核实团队资格。为避免误发验证码，删除流程已锁定，请稍后重新打开。","error");
    } finally {
      checking = false;
      await feedback?.();
    }
  }

  const openButton = byId("deleteAccountOpen");
  if (openButton) openButton.addEventListener("click", openDeleteAccount, true);

  // Recheck eligibility immediately before every SMS request. The Worker repeats
  // the check independently, so this is also protected against stale UI state.
  const sendButton = byId("deleteSend");
  if (sendButton) sendButton.addEventListener("click", async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (checking || sendButton.disabled) return;
    checking = true;
    const feedback = window.ButtonFeedback?.start(sendButton);
    try {
      const result = await checkEligibility();
      if (result.canDelete !== true) {
        blockWithMessage("你仍是有其他成员的小组组长。请先完成组长转让后再继续。","blocked");
        return;
      }
      setLocked(false);
      if (typeof window.sendCode === "function") await window.sendCode("deleteAccount");
    } catch (error) {
      blockWithMessage("无法重新核实团队资格，因此没有发送验证码。请稍后重新打开删除界面。","error");
    } finally {
      checking = false;
      await feedback?.();
    }
  }, true);
})();
