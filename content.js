(() => {
  "use strict";

  const ROOT_CLASS = "grg-gs-dark";
  const SURFACE_CLASS = "grg-gs-dark-surface";
  const TEXT_CLASS = "grg-gs-dark-text";
  const TAB_BAR_CLASS = "grg-gs-dark-tabs-bar";
  const ROUTER_AREA_CLASS = "grg-gs-dark-router-area";
  const BEFORE_CLASS = "grg-gs-dark-pseudo-before";
  const AFTER_CLASS = "grg-gs-dark-pseudo-after";
  const ACTION_CLASS = "grg-gs-dark-match-action";
  const LEGACY_ACTION_CLASS = "grg-gs-dark-boost-turbo";
  const KOFI_PAGE_BUTTON_ID = "grg-gs-kofi-page-button";
  const KOFI_URL = "https://ko-fi.com/grgautovoter";
  const REQUIRED_CHALLENGE_TABS = ["active", "completed", "discover", "upcoming", "closed"];
  const TAB_LABELS = ["active", "completed", "discover"];
  const EXCLUDED_TAGS = new Set([
    "IMG", "VIDEO", "CANVAS", "SVG", "PATH", "PICTURE", "SOURCE",
    "IFRAME", "OBJECT", "EMBED"
  ]);
  const INTERACTIVE_SELECTOR = 'a, button, [role="tab"], [role="button"], [tabindex]';

  let enabled = true;
  let observer = null;
  let scanScheduled = false;
  const pendingRoots = new Set();

  function parseColor(value) {
    const match = value && value.match(/rgba?\(([^)]+)\)/i);
    if (!match) return null;
    const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    if (parts.length < 3 || parts.slice(0, 3).some(Number.isNaN)) return null;
    return {
      r: parts[0],
      g: parts[1],
      b: parts[2],
      a: parts.length >= 4 && !Number.isNaN(parts[3]) ? parts[3] : 1
    };
  }

  function isLightNeutralColor(color) {
    if (!color || color.a < 0.92) return false;
    const values = [color.r, color.g, color.b];
    const brightest = Math.max(...values);
    const darkest = Math.min(...values);
    const average = (color.r + color.g + color.b) / 3;
    return average >= 218 && (brightest - darkest) <= 38;
  }

  function isLightNeutralGradient(backgroundImage) {
    if (!backgroundImage || !/(?:linear|radial|conic)-gradient\(/i.test(backgroundImage)) {
      return false;
    }

    const matches = [...backgroundImage.matchAll(/rgba?\([^)]+\)/gi)];
    if (matches.length === 0) return false;

    const colors = matches.map((match) => parseColor(match[0]));
    return colors.length > 0 && colors.every(isLightNeutralColor);
  }

  function isLightNeutralBackground(style) {
    const backgroundImage = style.backgroundImage;
    if (backgroundImage && backgroundImage !== "none") {
      // Preserve photo/image backgrounds. Only flatten pale CSS gradients.
      return isLightNeutralGradient(backgroundImage);
    }
    return isLightNeutralColor(parseColor(style.backgroundColor));
  }

  function hasImageBackgroundAncestor(element) {
    let current = element;
    while (current && current !== document.body && current !== document.documentElement) {
      const image = getComputedStyle(current).backgroundImage;
      if (image && image !== "none" && !isLightNeutralGradient(image)) return true;
      current = current.parentElement;
    }
    return false;
  }

  function isDarkNeutralText(style) {
    const color = parseColor(style.color);
    if (!color || color.a < 0.5) return false;
    const values = [color.r, color.g, color.b];
    const brightest = Math.max(...values);
    const darkest = Math.min(...values);
    const average = (color.r + color.g + color.b) / 3;
    return average <= 135 && (brightest - darkest) <= 32;
  }

  function processPseudoElement(element, pseudo, className) {
    const style = getComputedStyle(element, pseudo);
    if (!style || style.content === "none" || style.content === "normal") return;
    if (isLightNeutralBackground(style)) element.classList.add(className);
  }

  // GuruShots renders the match actions as:
  // app-active-challenge-action-button-component > .action-button > i + div(label).
  // Detect only the real action surface; icon classes themselves are deliberately
  // excluded so the original Boost/Turbo artwork keeps its native appearance.
  function getMatchActionLabel(element) {
    if (!(element instanceof HTMLElement)) return "";
    if (!element.matches("app-active-challenge-action-button-component .action-button")) return "";

    const labelElement = Array.from(element.children).find((child) =>
      child.tagName === "DIV" && !child.classList.contains("action-button__status")
    );
    const label = normalizeText(labelElement?.innerText || labelElement?.textContent);
    return label === "boost" || label === "turbo" ? label : "";
  }

  function isBoostTurboIcon(element) {
    return element instanceof HTMLElement && element.matches(
      "i.icon-boost, i.icon-challenge-turbo, .icon-boost, .icon-challenge-turbo"
    );
  }

  function processElement(element) {
    if (!(element instanceof HTMLElement)) return;
    if (EXCLUDED_TAGS.has(element.tagName)) return;
    if (element.hasAttribute("data-grg-dark-mode-ignore")) return;
    if (isBoostTurboIcon(element)) {
      // Remove styling markers from older extension versions if still present.
      element.classList.remove(SURFACE_CLASS, TEXT_CLASS, LEGACY_ACTION_CLASS, ACTION_CLASS);
      return;
    }

    const isMatchActionSurface = Boolean(getMatchActionLabel(element));
    const style = getComputedStyle(element);
    if (!isMatchActionSurface && !element.classList.contains(SURFACE_CLASS) && isLightNeutralBackground(style)) {
      element.classList.add(SURFACE_CLASS);
    }

    processPseudoElement(element, "::before", BEFORE_CLASS);
    processPseudoElement(element, "::after", AFTER_CLASS);

    if (!element.classList.contains(TEXT_CLASS) && !hasImageBackgroundAncestor(element)) {
      const insideDarkSurface = Boolean(element.closest(
        `.${SURFACE_CLASS}, .${TAB_BAR_CLASS}, .${ROUTER_AREA_CLASS}, .${ACTION_CLASS}`
      ));
      if (insideDarkSurface && isDarkNeutralText(style)) {
        element.classList.add(TEXT_CLASS);
      }
    }
  }

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function isTabLabel(value, label) {
    const text = normalizeText(value);
    if (text === label) return true;
    return new RegExp(`^${label}\\s*[([]?\\d+[)\\]]?$`, "i").test(text);
  }

  function getElementText(element) {
    return normalizeText(element.innerText || element.textContent);
  }

  function findTabControl(label) {
    const interactive = Array.from(document.querySelectorAll(INTERACTIVE_SELECTOR));
    const matches = interactive.filter((element) => isTabLabel(getElementText(element), label));
    if (matches.length) {
      matches.sort((a, b) => {
        const aRect = a.getBoundingClientRect();
        const bRect = b.getBoundingClientRect();
        return (aRect.width * aRect.height) - (bRect.width * bRect.height);
      });
      return matches[0];
    }

    const fallback = Array.from(document.body ? document.body.querySelectorAll("div, li, span") : [])
      .filter((element) => isTabLabel(getElementText(element), label));
    fallback.sort((a, b) => {
      const aRect = a.getBoundingClientRect();
      const bRect = b.getBoundingClientRect();
      return (aRect.width * aRect.height) - (bRect.width * bRect.height);
    });
    return fallback[0] || null;
  }

  function getCommonAncestor(elements) {
    if (!elements.length) return null;
    let current = elements[0];
    while (current && current !== document.body && current !== document.documentElement) {
      if (elements.every((element) => current.contains(element))) return current;
      current = current.parentElement;
    }
    return null;
  }

  function isWideHorizontalElement(element) {
    const rect = element.getBoundingClientRect();
    return rect.width >= Math.max(300, window.innerWidth * 0.55) &&
      rect.height >= 18 && rect.height <= 650;
  }

  function hasPaleSurfaceOrPseudo(element) {
    const style = getComputedStyle(element);
    if (isLightNeutralBackground(style)) return true;

    const before = getComputedStyle(element, "::before");
    if (before && before.content !== "none" && before.content !== "normal" &&
        isLightNeutralBackground(before)) return true;

    const after = getComputedStyle(element, "::after");
    return Boolean(after && after.content !== "none" && after.content !== "normal" &&
      isLightNeutralBackground(after));
  }

  function markTabBar() {
    if (!enabled || !document.body) return;

    const controls = TAB_LABELS.map(findTabControl);
    if (controls.some((element) => !element)) return;

    const common = getCommonAncestor(controls);
    if (!common) return;

    let current = common;
    let marked = 0;
    for (let depth = 0; current && current !== document.body &&
         current !== document.documentElement && depth < 8; depth += 1) {
      if (isWideHorizontalElement(current)) {
        current.classList.add(TAB_BAR_CLASS);
        marked += 1;
      }
      current = current.parentElement;
    }

    if (marked === 0) common.classList.add(TAB_BAR_CLASS);

    controls.forEach((control) => {
      processElement(control);
      control.querySelectorAll("*").forEach(processElement);
    });
  }

  // Angular inserts the routed page as a sibling immediately after <router-outlet>.
  // The empty router-outlet itself is only a routing anchor, so inspect its parent,
  // the rendered route sibling, and their full-width pale ancestors.
  function markRouterOutletAreas() {
    if (!enabled || !document.body) return;

    document.querySelectorAll("router-outlet").forEach((outlet) => {
      const starts = [outlet, outlet.nextElementSibling, outlet.parentElement].filter(Boolean);
      const visited = new Set();

      starts.forEach((start) => {
        let current = start;
        for (let depth = 0; current && current !== document.body &&
             current !== document.documentElement && depth < 8; depth += 1) {
          if (visited.has(current)) break;
          visited.add(current);

          if (isWideHorizontalElement(current) && hasPaleSurfaceOrPseudo(current)) {
            current.classList.add(ROUTER_AREA_CLASS);
            processPseudoElement(current, "::before", BEFORE_CLASS);
            processPseudoElement(current, "::after", AFTER_CLASS);
          }
          current = current.parentElement;
        }
      });
    });
  }

  // Mark only the visible BOOST/TURBO action-button surface in match cards.
  // Do not style its <i> icon: the previous broad [class*=boost/turbo] approach
  // recolored icon glyphs and made them look inverted.
  function markBoostTurboControls() {
    if (!enabled || !document.body) return;

    document.querySelectorAll("app-active-challenge-action-button-component .action-button").forEach((element) => {
      if (!(element instanceof HTMLElement)) return;
      const label = getMatchActionLabel(element);
      if (!label) return;

      element.classList.add(ACTION_CLASS, `${ACTION_CLASS}-${label}`);

      const labelElement = Array.from(element.children).find((child) =>
        child.tagName === "DIV" && !child.classList.contains("action-button__status")
      );
      if (labelElement) {
        labelElement.classList.add("grg-gs-dark-match-action-label");
      }

      // Be defensive when upgrading from a version that marked the icon itself.
      const icon = element.querySelector(":scope > i.icon-boost, :scope > i.icon-challenge-turbo");
      if (icon) {
        icon.classList.remove(SURFACE_CLASS, TEXT_CLASS, LEGACY_ACTION_CLASS, ACTION_CLASS);
      }
    });
  }

  // Add the Ko-fi support link at the end of GuruShots' real challenge navigation
  // row (Active / Completed / Discover / Upcoming / Closed), not as a floating
  // page launcher. Re-create it after Angular replaces the navigation DOM.
  function ensurePageKofiButton() {
    if (!enabled || !document.body) return;

    const nav = document.querySelector(
      "ng1-challenges-page .challenges-nav-menu app-nav-menu-component .nav-menu"
    );
    if (!nav) return;

    const tabs = Array.from(nav.querySelectorAll("a.nav-menu-item"));
    const labels = new Set(tabs.map((tab) =>
      normalizeText(tab.getAttribute("title") || getElementText(tab))
    ));
    if (!REQUIRED_CHALLENGE_TABS.every((label) => labels.has(label))) return;

    let button = nav.querySelector(`#${KOFI_PAGE_BUTTON_ID}`);
    if (button) return;

    button = document.createElement("a");
    button.id = KOFI_PAGE_BUTTON_ID;
    button.className = "grg-gs-kofi-page-button";
    button.href = KOFI_URL;
    button.target = "_blank";
    button.rel = "noopener noreferrer";
    button.title = "Support GRG AutoVoter on Ko-fi";
    button.setAttribute("aria-label", "Buy me a coffee on Ko-fi");

    const cup = document.createElement("span");
    cup.className = "grg-gs-kofi-page-button__cup";
    cup.setAttribute("aria-hidden", "true");
    cup.textContent = "☕";

    const label = document.createElement("span");
    label.className = "grg-gs-kofi-page-button__label";
    label.textContent = "BUY ME A COFFEE";

    button.append(cup, label);
    nav.appendChild(button);
  }

  function scanTree(root) {
    if (!enabled || !root) return;

    if (root.nodeType === Node.ELEMENT_NODE) processElement(root);
    if (typeof root.querySelectorAll === "function") {
      root.querySelectorAll("*").forEach(processElement);
    }
  }

  function scheduleScan(root) {
    if (!enabled || !root) return;
    pendingRoots.add(root);
    if (scanScheduled) return;
    scanScheduled = true;

    requestAnimationFrame(() => {
      scanScheduled = false;
      const roots = Array.from(pendingRoots);
      pendingRoots.clear();
      roots.forEach(scanTree);
      markTabBar();
      markRouterOutletAreas();
      markBoostTurboControls();
      ensurePageKofiButton();
    });
  }

  function clearInjectedClasses() {
    document.documentElement.classList.remove(ROOT_CLASS);
    if (document.body) document.body.classList.remove(ROOT_CLASS);
    document.getElementById(KOFI_PAGE_BUTTON_ID)?.remove();
    document.querySelectorAll(
      `.${SURFACE_CLASS}, .${TEXT_CLASS}, .${TAB_BAR_CLASS}, .${ROUTER_AREA_CLASS}, .${BEFORE_CLASS}, .${AFTER_CLASS}, .${ACTION_CLASS}, .${LEGACY_ACTION_CLASS}, .grg-gs-dark-match-action-label`
    ).forEach((element) => {
      element.classList.remove(
        SURFACE_CLASS, TEXT_CLASS, TAB_BAR_CLASS, ROUTER_AREA_CLASS, BEFORE_CLASS, AFTER_CLASS,
        ACTION_CLASS, LEGACY_ACTION_CLASS, "grg-gs-dark-match-action-label"
      );
    });
  }

  function setEnabled(value) {
    enabled = Boolean(value);
    if (enabled) {
      document.documentElement.classList.add(ROOT_CLASS);
      if (document.body) document.body.classList.add(ROOT_CLASS);
      scheduleScan(document.body || document.documentElement);
    } else {
      clearInjectedClasses();
    }
  }

  function startObserver() {
    if (!document.documentElement || observer) return;

    observer = new MutationObserver((mutations) => {
      if (!enabled) return;
      for (const mutation of mutations) {
        if (mutation.type === "childList") {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) scheduleScan(node);
          });
        } else if (mutation.type === "attributes") {
          scheduleScan(mutation.target);
        } else if (mutation.type === "characterData") {
          scheduleScan(mutation.target.parentElement || document.body);
        }
      }
    });

    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "style", "role", "aria-label", "aria-selected", "tabindex"],
      characterData: true
    });
  }

  function initialize() {
    chrome.storage.local.get({ enabled: true }, (settings) => {
      setEnabled(settings.enabled !== false);
      startObserver();

      let attempts = 0;
      const retryDynamicAreas = () => {
        if (!enabled || attempts >= 30) return;
        attempts += 1;
        markTabBar();
        markRouterOutletAreas();
        markBoostTurboControls();
        ensurePageKofiButton();
        setTimeout(retryDynamicAreas, 1000);
      };
      retryDynamicAreas();
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local" && changes.enabled) {
        setEnabled(changes.enabled.newValue !== false);
      }
    });

    window.addEventListener("load", () => scheduleScan(document.body || document.documentElement));
    window.addEventListener("pageshow", () => scheduleScan(document.body || document.documentElement));
    window.addEventListener("hashchange", () => scheduleScan(document.body || document.documentElement));
    window.addEventListener("popstate", () => scheduleScan(document.body || document.documentElement));
    window.addEventListener("resize", () => scheduleScan(document.body || document.documentElement));
  }

  initialize();
})();
