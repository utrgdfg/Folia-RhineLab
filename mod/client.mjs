// src/client.mjs
var label = { "zh-CN": "\u83B1\u8335\u751F\u547D", en: "Rhine Lab" };
function activate(folium) {
  if (folium.env?.context && folium.env.context !== "main") return;
  let active, autoTimer, opened = false;
  const prefs = { boot: true, dark: false, quality: "high", aaStyle: "crisp", rhythm: "wave", entrance: "sea", typeface: "lab", ambient: true, spineLyric: false, uiStyle: "pv", logoPreset: "default" };
  function mount(container) {
    opened = true;
    clearTimeout(autoTimer);
    active?.();
    const host = document.createElement("div");
    host.style.cssText = "height:100%;width:100%;position:relative;overflow:hidden;";
    host.style.background = prefs.dark ? "#1b1e1a" : "#e8e5e1";
    container.append(host);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = '<div style="display:grid;place-items:center;height:100%;font:14px Microsoft YaHei,sans-serif;color:#87877e">\u6B63\u5728\u52A0\u8F7D\u4E09\u7EF4\u6863\u6848\u2026</div>';
    const controller = new AbortController();
    const dispose = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      host.remove();
      if (active === dispose) active = null;
    };
    active = dispose;
    import("./terminal-93dbf4c0f0f4.mjs").then(({ start }) => {
      if (!controller.signal.aborted) return start(root, folium, controller.signal, prefs);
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
  };
}
export {
  activate as default
};
