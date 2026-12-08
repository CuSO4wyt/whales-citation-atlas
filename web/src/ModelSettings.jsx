import React, { useEffect, useRef, useState } from "react";

export default function ModelSettings({ request }) {
  const dialog = useRef(null);
  const [current, setCurrent] = useState(null);
  const [provider, setProvider] = useState("deepseek");
  const [model, setModel] = useState("");
  const [base, setBase] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function open() {
    setError(""); setNotice(""); setKey(""); setCurrent(null);
    dialog.current.showModal();
    try {
      const config = await request("/api/model-settings");
      setCurrent(config);
      setProvider(["api", "deepseek"].includes(config.provider) ? config.provider : "startup");
      setModel(config.model); setBase(config.base_url);
      if (config.error) setError(config.error);
    } catch (err) { setError(err.message); }
  }

  function changeProvider(next) {
    setProvider(next); setKey(""); setError("");
    setModel(next === current.provider ? current.model : next === "deepseek" ? current.default_model : "");
    setBase(next === current.provider ? current.base_url : "");
  }

  async function save(selected) {
    setSaving(true); setError("");
    try {
      const values = {provider: selected, model: model.trim(), base_url: base.trim()};
      if (key.trim()) values.api_key = key.trim();
      await request("/api/model-settings", {
        method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(values),
      });
      dialog.current.close();
      setNotice(selected === "startup" ? "Startup settings restored." : "Model settings saved.");
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  const sameEndpoint = provider === current?.provider &&
    (provider === "deepseek" || base.trim().replace(/\/+$/, "") === current?.base_url);
  const hasKey = sameEndpoint && current?.has_key;
  return <>
    <button type="button" onClick={open}>Model API</button>
    {notice && <span role="status" className="settings-notice">{notice}</span>}
    <dialog ref={dialog} className="model-settings" aria-labelledby="model-settings-title"
      onCancel={e => { if (saving) e.preventDefault(); }} onClose={() => setKey("")}>
      <form onSubmit={e => { e.preventDefault(); save(provider); }}>
        <h2 id="model-settings-title">Model API</h2>
        {current ? <>
          <label>Provider
            <select value={provider} onChange={e => changeProvider(e.target.value)}>
              {provider === "startup" && <option value="startup">Startup settings · {current.provider}</option>}
              <option value="deepseek">DeepSeek</option>
              <option value="api">OpenAI-compatible API</option>
            </select>
          </label>
          {provider === "api" && <label>Base URL
            <input type="url" placeholder="https://your-provider.example/v1" value={base}
              onChange={e => { setBase(e.target.value); setKey(""); }} required />
          </label>}
          {provider !== "startup" && <>
            <label>Model ID<input value={model} onChange={e => setModel(e.target.value)} required /></label>
            <label>API key<input type="password" autoComplete="off" spellCheck={false} value={key}
              onChange={e => setKey(e.target.value)} required={provider === "deepseek" && !hasKey}
              placeholder={hasKey ? "Leave blank to keep the current key" :
                provider === "api" ? "Optional for local endpoints" : "Enter your key"} /></label>
          </>}
        </> : !error && <p role="status">Loading settings…</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="settings-actions">
          {current?.saved && <button type="button" className="restore" disabled={saving}
            onClick={() => save("startup")}>Restore startup settings</button>}
          <button type="button" disabled={saving} onClick={() => dialog.current.close()}>Cancel</button>
          <button type="submit" className="apply" disabled={!current || saving || provider === "startup"}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
