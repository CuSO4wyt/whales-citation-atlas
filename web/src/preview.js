import { mountView } from "./render.js";
let unmount;
addEventListener("message", (e) => {
  if (e.source !== parent || e.data?.type !== "render-preview") return;
  unmount?.();
  let reported = false;
  unmount = mountView(
    document.querySelector("#stage"),
    e.data.source,
    e.data.datasets,
    (result) => {
      if (reported && result.ok) return;
      reported = true;
      parent.postMessage(
        { type: "preview-result", ok: result.ok, error: result.error },
        "*",
      );
    },
  );
});
