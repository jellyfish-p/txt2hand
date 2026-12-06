import { loadUiPrefs, saveUiPrefs } from "./state.js";

export function attachWorkspaceLayout({
  workspace,
  leftHandle,
  rightHandle,
  toggleSourceBtn,
  toggleSettingsBtn,
}) {
  const root = document.documentElement;
  const prefs = loadUiPrefs();

  if (prefs.sourceWidth) {
    root.style.setProperty("--source-width", `${prefs.sourceWidth}px`);
  }
  if (prefs.settingsWidth) {
    root.style.setProperty("--settings-width", `${prefs.settingsWidth}px`);
  }

  let sourceCollapsed = false;
  let settingsCollapsed = false;

  const syncToggles = () => {
    workspace.classList.toggle("is-source-collapsed", sourceCollapsed);
    workspace.classList.toggle("is-settings-collapsed", settingsCollapsed);
    toggleSourceBtn.classList.toggle("active", !sourceCollapsed);
    toggleSourceBtn.setAttribute("aria-pressed", String(!sourceCollapsed));
    toggleSettingsBtn.classList.toggle("active", !settingsCollapsed);
    toggleSettingsBtn.setAttribute("aria-pressed", String(!settingsCollapsed));
  };

  toggleSourceBtn.addEventListener("click", () => {
    sourceCollapsed = !sourceCollapsed;
    syncToggles();
  });

  toggleSettingsBtn.addEventListener("click", () => {
    settingsCollapsed = !settingsCollapsed;
    syncToggles();
  });

  syncToggles();

  function setupHandle(handle, side) {
    handle.addEventListener("dblclick", () => {
      if (side === "left") {
        root.style.removeProperty("--source-width");
        prefs.sourceWidth = null;
      } else {
        root.style.removeProperty("--settings-width");
        prefs.settingsWidth = null;
      }
      saveUiPrefs(prefs);
    });

    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      handle.classList.add("is-active");
      workspace.classList.add("is-resizing");

      const startX = event.clientX;
      const rect =
        side === "left"
          ? workspace.querySelector(".source-panel").getBoundingClientRect()
          : workspace.querySelector(".settings-panel").getBoundingClientRect();
      const startWidth = rect.width;

      const onMove = (moveEvent) => {
        const delta = moveEvent.clientX - startX;
        if (side === "left") {
          const next = Math.round(Math.min(560, Math.max(260, startWidth + delta)));
          root.style.setProperty("--source-width", `${next}px`);
          prefs.sourceWidth = next;
        } else {
          const next = Math.round(Math.min(400, Math.max(268, startWidth - delta)));
          root.style.setProperty("--settings-width", `${next}px`);
          prefs.settingsWidth = next;
        }
      };

      const onUp = () => {
        handle.classList.remove("is-active");
        workspace.classList.remove("is-resizing");
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", onUp);
        saveUiPrefs(prefs);
      };

      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
      handle.addEventListener("pointercancel", onUp);
    });
  }

  setupHandle(leftHandle, "left");
  setupHandle(rightHandle, "right");
}
