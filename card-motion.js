/* Shared, gentle scroll-reveal motion for the site's visual cards. */
(() => {
  const CARD_SELECTOR = [
    ".panel",
    ".profile-stage-panel",
    ".university-type-card",
    ".university-result",
    ".selected-university-panel",
    ".register-phone-status",
    ".classmate-card",
    ".donation-list-row",
    "#accountSessionRow",
    ".account-delete-row",
    ".directory-school",
    ".directory-panel",
    ".directory-team-summary",
    ".university-logo-wall-slot",
    ".account-bottom",
    ".group-chat-panel",
    ".group-chat-status",
    ".admin-overview-panel",
    ".admin-view-panel",
    ".admin-panel-status",
    ".admin-sidebar-role-card",
    ".stat",
    ".admin-team-card",
    ".admin-person-card",
    ".admin-review-card",
    ".backup-card",
    ".group-qr-upload-card",
    ".group-qr-asset-card",
    ".donation-admin-row",
    ".privacy"
  ].join(",");

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const shouldReduce = () => !!reducedMotion?.matches;
  let observer = null;

  function markVisible(element) {
    element.classList.add("card-reveal-visible");
    element.classList.remove("card-reveal-pending");
  }

  function revealWhenReady(element) {
    if (!(element instanceof Element) || element.dataset.cardMotionReady === "true") return;
    // Do not mark a card ready while it or one of its ancestors is hidden.
    // A hidden-attribute mutation will rescan it as soon as the section opens.
    if (element.closest("[hidden]")) return;
    element.dataset.cardMotionReady = "true";

    if (shouldReduce() || !observer) {
      markVisible(element);
      return;
    }

    const siblings = [...(element.parentElement?.children || [])]
      .filter(sibling => sibling.matches(CARD_SELECTOR));
    const index = Math.max(0, siblings.indexOf(element));
    element.style.setProperty("--card-reveal-delay", `${Math.min(index, 3) * 85}ms`);
    element.classList.add("card-reveal-item", "card-reveal-pending");
    observer.observe(element);
  }

  function scan(root) {
    if (!root) return;
    if (root instanceof Element && root.matches(CARD_SELECTOR)) revealWhenReady(root);
    root.querySelectorAll?.(CARD_SELECTOR).forEach(revealWhenReady);
  }

  let initialized = false;

  function initializeCardMotion() {
    if (initialized) return;
    initialized = true;

    if (!shouldReduce() && "IntersectionObserver" in window) {
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          markVisible(entry.target);
          observer.unobserve(entry.target);
        });
      }, {
        threshold: 0.05,
        rootMargin: "0px 0px -2% 0px"
      });
    }

    // Do not compete with the initial logo flight on the authenticated member page.
    // The initial scan happens after the route and logo animation are complete.
    scan(document);

    // Cards are also created after API responses, filters, and admin navigation.
    const mutations = new MutationObserver(records => {
      records.forEach(record => {
        if (record.type === "attributes" && record.attributeName === "hidden") {
          scan(record.target);
          return;
        }
        record.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE) scan(node);
        });
      });
    });
    if (document.documentElement) {
      mutations.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden"]
      });
    }

    // If the OS preference changes to reduced motion mid-session, reveal
    // any pending cards immediately rather than leaving them transparent.
    reducedMotion?.addEventListener?.("change", event => {
      if (!event.matches) return;
      document.querySelectorAll(".card-reveal-pending").forEach(markVisible);
      observer?.disconnect();
      observer = null;
    });
  }

  // The stage entrance animates what is already on screen and hands everything
  // below the fold back here, so it animates when the reader scrolls to it.
  // Re-arming clears the previous visit's state, otherwise a card that has been
  // seen once would stay visible forever and never replay.
  function rearm(nodes) {
    if (shouldReduce() || !observer) return;
    const reset = element => {
      delete element.dataset.cardMotionReady;
      element.classList.remove("card-reveal-item", "card-reveal-visible");
      element.style.removeProperty("--card-reveal-delay");
    };
    (Array.isArray(nodes) ? nodes : [nodes]).forEach(node => {
      if (!(node instanceof Element)) return;
      if (node.matches(CARD_SELECTOR)) reset(node);
      node.querySelectorAll?.(CARD_SELECTOR).forEach(reset);
    });
    (Array.isArray(nodes) ? nodes : [nodes]).forEach(scan);
  }

  window.cardMotion = { scan, revealWhenReady, rearm };

  if (document.body?.classList.contains("session-checking")) {
    document.addEventListener("qd58:initial-boot-complete", initializeCardMotion, { once: true });
  } else {
    initializeCardMotion();
  }
})();
