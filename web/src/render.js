/* This host never executes generated code. Only the child frame receives the source. */
let runtimePromise;
const loadRuntime = () =>
  (runtimePromise ??= fetch("/atlas-runtime.js")
    .then((response) => {
      if (!response.ok)
        throw new Error("The chart runtime could not be loaded.");
      return response.text();
    })
    .catch((error) => {
      runtimePromise = undefined;
      throw error;
    }));

function frameDocument(runtime) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style>*{box-sizing:border-box}html,body{margin:0;color:#1d3033;background:#fff;font:15px/1.45 Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}#view{position:relative;width:100%;min-height:360px}svg,canvas{max-width:100%;}button,select{font:inherit;} :focus-visible{outline:2px solid #1c7666;outline-offset:2px}</style>
  </head><body><main id="view"></main><script>${runtime.replace(/<\/script/gi, "<\\/script")}<\/script></body></html>`;
}
export function mountView(container, source, datasets, onPaint) {
  let active = true;
  const frame = document.createElement("iframe");
  frame.title = "Interactive analysis result";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.style.cssText =
    "width:100%;height:470px;border:0;display:block;background:#fff";
  container.replaceChildren(frame);
  const receive = (e) => {
    if (!active || e.source !== frame.contentWindow) return;
    if (e.data?.type === "atlas-frame-ready") {
      frame.contentWindow.postMessage(
        { type: "atlas-draw", source, datasets },
        "*",
      );
    } else if (e.data?.type === "atlas-paint") {
      if (e.data.ok && Number.isFinite(e.data.height))
        frame.style.height =
          Math.max(e.data.compact ? 48 : 360, Math.min(e.data.height + 10, 900)) + "px";
      onPaint(e.data);
    }
  };
  window.addEventListener("message", receive);
  loadRuntime()
    .then((runtime) => {
      if (active) frame.srcdoc = frameDocument(runtime);
    })
    .catch((error) => {
      if (active) onPaint({ ok: false, error: error.message });
    });
  return () => {
    active = false;
    window.removeEventListener("message", receive);
    frame.remove();
  };
}
