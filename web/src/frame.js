import * as d3 from "d3";
import * as Plot from "@observablehq/plot";

const root = document.getElementById("view");
let painted = false;
let dispose;
let timer;
const send = (ok, error) =>
  parent.postMessage(
    {
      type: "atlas-paint",
      ok,
      error,
      height: Math.ceil(root.getBoundingClientRect().height),
    },
    "*",
  );
const fail = (reason) => {
  clearInterval(timer);
  send(
    false,
    String(reason?.message || reason || "Rendering failed").slice(0, 350),
  );
};

window.addEventListener("error", (event) => fail(event.message));
window.addEventListener("unhandledrejection", (event) => fail(event.reason));
window.addEventListener("pagehide", () => {
  if (typeof dispose === "function") dispose();
});
window.addEventListener("message", async (event) => {
  if (event.source !== parent || event.data?.type !== "atlas-draw") return;
  const { source, datasets } = event.data;
  // The source executes in this opaque-origin, network-restricted frame only.
  const script = document.createElement("script");
  script.textContent =
    source +
    '\n;window.__atlasRender = typeof render === "function" ? render : undefined;';
  try {
    document.body.appendChild(script);
    if (typeof window.__atlasRender !== "function")
      throw new Error(
        "The view must define render(root, datasets, {d3, Plot}).",
      );
    dispose = await window.__atlasRender(root, datasets, { d3, Plot });
    if (dispose instanceof Node && !root.contains(dispose))
      root.append(dispose);
    const start = performance.now();
    timer = setInterval(() => {
      const marks = root.querySelectorAll(
        "path,rect,circle,line,ellipse,polygon,polyline,use,image,text,canvas,table,button,div,p,h1,h2,h3,span,section,figure,details",
      );
      for (const mark of marks) {
        const b = mark.getBoundingClientRect();
        if (
          (b.width > 0 || b.height > 0) &&
          (mark instanceof SVGElement ||
            mark.tagName === "CANVAS" ||
            mark.textContent.trim())
        ) {
          clearInterval(timer);
          painted = true;
          send(true);
          return;
        }
      }
      if (performance.now() - start > 4000)
        fail("The view ran but produced no visible content.");
    }, 75);
  } catch (error) {
    fail(error);
  }
});
new ResizeObserver(() => {
  if (painted) send(true);
}).observe(root);
parent.postMessage({ type: "atlas-frame-ready" }, "*");
