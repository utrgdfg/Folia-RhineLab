// src/client.mjs
var label = { "zh-CN": "\u83B1\u8335\u751F\u547D", en: "Rhine Lab" };
var STANDBY_TTL_MS = 5 * 60 * 1e3;
function activate(folium) {
  if (folium.env?.context && folium.env.context !== "main") return;
  let active, autoTimer, opened = false, standby = null;
  const prefs = { boot: true, dark: false, quality: "high", glass: "classic", sound: false, soundVolume: 0.35, aaStyle: "crisp", rhythm: "wave", entrance: "sea", typeface: "lab", ambient: true, spineLyric: false, keepIdleCovers: false, uiStyle: "pv", logoPreset: "default" };
  function destroyStandby() {
    if (!standby) return;
    const cur = standby;
    standby = null;
    clearTimeout(cur.idleTimer);
    if (!cur.controller.signal.aborted) cur.controller.abort();
    cur.host.remove();
  }
  function mount(container) {
    opened = true;
    clearTimeout(autoTimer);
    active?.();
    if (standby && !standby.controller.signal.aborted && standby.handle) {
      const reused = standby;
      standby = null;
      clearTimeout(reused.idleTimer);
      reused.host.style.background = prefs.dark ? "#1b1e1a" : "#e8e5e1";
      container.append(reused.host);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        reused.host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
      reused.handle.resume();
      let detached2 = false;
      const detach = () => {
        if (detached2) return;
        detached2 = true;
        if (active === detach) active = null;
        if (reused.controller.signal.aborted) {
          reused.host.remove();
          return;
        }
        reused.handle.suspend();
        reused.host.remove();
        destroyStandby();
        reused.idleTimer = setTimeout(destroyStandby, STANDBY_TTL_MS);
        standby = reused;
      };
      active = detach;
      return detach;
    }
    destroyStandby();
    const host = document.createElement("div");
    host.style.cssText = "height:100%;width:100%;position:relative;overflow:hidden;";
    host.style.background = prefs.dark ? "#1b1e1a" : "#e8e5e1";
    container.append(host);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = '<div style="display:grid;place-items:center;height:100%;font:14px Microsoft YaHei,sans-serif;color:#87877e">\u6B63\u5728\u52A0\u8F7D\u4E09\u7EF4\u6863\u6848\u2026</div>';
    const controller = new AbortController();
    let handle = null, detached = false;
    const dispose = () => {
      if (detached) return;
      detached = true;
      if (active === dispose) active = null;
      if (handle && !controller.signal.aborted) {
        handle.suspend();
        host.remove();
        destroyStandby();
        const entry = { host, controller, handle, idleTimer: 0 };
        entry.idleTimer = setTimeout(destroyStandby, STANDBY_TTL_MS);
        standby = entry;
        return;
      }
      if (!controller.signal.aborted) controller.abort();
      host.remove();
    };
    active = dispose;
    import("./terminal-f2830cd36f27.mjs").then(({ start }) => {
      if (!controller.signal.aborted) return start(root, folium, controller.signal, prefs);
    }).then((ctrl) => {
      if (controller.signal.aborted) return;
      handle = ctrl || null;
      if (detached && handle) {
        handle.suspend();
        host.remove();
        destroyStandby();
        const entry = { host, controller, handle, idleTimer: 0 };
        entry.idleTimer = setTimeout(destroyStandby, STANDBY_TTL_MS);
        standby = entry;
      }
    }).catch((err) => {
      if (controller.signal.aborted) return;
      folium.log.error("RhineLab", String(err));
      root.textContent = "\u6863\u6848\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u8FD4\u56DE\u540E\u91CD\u8BD5\u3002" + String(err);
    });
    return dispose;
  }
  folium.registries.homeTabs.register({ id: "archive", label, order: 910, mount });
  const opener = () => folium.ui.openHomeTab("archive");
  folium.registries.commands.register({ id: "open-archive", label, keywords: ["\u83B1\u8335", "rhine", "archive"], run: opener });
  let attempts = 0;
  function firstOpen() {
    if (opened) return;
    try {
      opener();
      opened = true;
    } catch (error) {
      if (++attempts < 6) autoTimer = setTimeout(firstOpen, 300);
      else folium.log.warn("\u8BF7\u901A\u8FC7\u9996\u9875\u5165\u53E3\u6253\u5F00\u83B1\u8335\u751F\u547D", String(error));
    }
  }
  autoTimer = setTimeout(firstOpen, 0);
  return () => {
    clearTimeout(autoTimer);
    active?.();
    destroyStandby();
  };
}
export {
  activate as default
};
