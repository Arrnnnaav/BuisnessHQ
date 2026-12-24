import { useCallback, useEffect, useState } from "react";
import { api } from "../../services/api.js";

// Everything BusinessOS needs from AI can run free on this computer. The desktop app carries
// its own engine and only downloads the models; a copy without the engine uses Ollama.
// Paid keys below this section are optional upgrades, never requirements.
const TEXT_MODEL = "qwen3:4b-instruct";
const EMBED_MODEL = "embeddinggemma";
const mb = (bytes) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;

function Step({ done, title, children, action }) {
  return (
    <li className={`local-step${done ? " is-done" : ""}`}>
      <span className="local-step-mark" aria-hidden="true">{done ? "✓" : ""}</span>
      <div className="local-step-body">
        <b>{title}</b>
        <div className="muted">{children}</div>
      </div>
      {action && <div className="local-step-action">{action}</div>}
    </li>
  );
}

export function FreeLocalAi({ aiStatus, onChanged }) {
  const [voice, setVoice] = useState(null);
  const [own, setOwn] = useState(aiStatus?.builtIn ?? {});
  const [removing, setRemoving] = useState(false);
  const [pulling, setPulling] = useState("");
  const [error, setError] = useState("");
  const ollama = aiStatus?.ollama ?? {};
  const has = (name) => (ollama.models ?? []).some((model) => model.name === name || model.name.startsWith(`${name}:`));
  const ollamaReady = ollama.available && has(TEXT_MODEL);
  const ready = own.ready || ollamaReady;
  const missing = [TEXT_MODEL, EMBED_MODEL].filter((name) => !has(name));

  const refreshVoice = useCallback(() => api.voiceModelStatus().then(setVoice).catch((cause) => setError(cause.message)), []);
  useEffect(() => { refreshVoice(); }, [refreshVoice]);
  // Poll only while the server is downloading the voice model.
  useEffect(() => {
    if (!voice?.downloading) return undefined;
    const timer = setInterval(refreshVoice, 1500);
    return () => clearInterval(timer);
  }, [voice?.downloading, refreshVoice]);

  const refreshOwn = useCallback(() => api.builtInAiStatus().then(setOwn).catch((cause) => setError(cause.message)), []);
  useEffect(() => { refreshOwn(); }, [refreshOwn]);
  useEffect(() => {
    if (!own.downloading) return undefined;
    const timer = setInterval(refreshOwn, 1500);
    return () => { clearInterval(timer); onChanged(); }; // the download ended: show the new AI route
  }, [own.downloading, refreshOwn]);

  const installOwn = async () => { setError(""); try { setOwn(await api.installBuiltInAi()); } catch (cause) { setError(cause.message); } };
  const removeOwn = async () => { setError(""); setRemoving(true); try { setOwn(await api.removeBuiltInAi()); await onChanged(); } catch (cause) { setError(cause.message); } finally { setRemoving(false); } };
  const ownPercent = own.totalBytes ? Math.floor((own.bytes / own.totalBytes) * 100) : 0;

  const pullText = async () => {
    setError("");
    try {
      for (const name of missing) { setPulling(name); await api.pullAiModel(name); }
      await onChanged();
    } catch (cause) { setError(cause.message); }
    finally { setPulling(""); }
  };
  const installVoice = async () => { setError(""); try { setVoice(await api.installVoiceModel()); } catch (cause) { setError(cause.message); } };
  const removeVoice = async () => { setError(""); try { setVoice(await api.removeVoiceModel()); } catch (cause) { setError(cause.message); } };
  const percent = voice?.totalBytes ? Math.round((voice.progress.bytes / voice.totalBytes) * 100) : 0;

  return (
    <section className="card local-ai">
      <div className="local-ai-head">
        <div>
          <h2>Free AI on this computer</h2>
          <p className="muted">No account, no API bill. Your questions, voice and business data stay on this computer.</p>
        </div>
        <span className={`tag ${ready ? "green" : "warning"}`}>{ready ? "Ready" : "Set up below"}</span>
      </div>
      <ol className="local-steps">
        {own.supported ? <Step done={own.installed} title="Download the AI"
              action={own.canChange && (own.installed || own.downloading
                ? <button type="button" className="btn" disabled={removing} onClick={removeOwn}>{own.downloading ? "Cancel" : "Remove"}</button>
                : <button type="button" className="btn btn-primary" disabled={removing} onClick={installOwn}>{own.bytes > 0 ? "Continue download" : "Download AI"}</button>)}>
          {own.installed ? "Installed. It answers questions, powers the assistant, ranks leads and searches your business facts, with no internet needed."
            : `${mb(own.totalBytes ?? 0)}, once. Answers questions, powers the assistant, ranks leads and searches your business facts. Needs 8 GB of memory. You can keep working while it downloads.${ollamaReady ? " Answers already work through Ollama; after this you no longer need it." : ""}`}
          {own.downloading && <><progress className="local-progress" max="100" value={ownPercent} aria-label="AI download progress">{ownPercent}%</progress> {ownPercent}% of {mb(own.totalBytes)}</>}
          {own.error && !own.downloading && <span className="auth-error" role="alert"> {own.error}</span>}
        </Step> : <>
        <Step done={ollama.available} title="Install Ollama"
              action={!ollama.available && <>
                <a className="btn" href="https://ollama.com/download" target="_blank" rel="noreferrer">Get Ollama</a>
                <button type="button" className="btn" onClick={onChanged}>Check again</button>
              </>}>
          {ollama.available ? "Ollama is running." : "The free app that runs AI models on your computer. Install it, open it once, then press Check again."}
        </Step>
        <Step done={ollama.available && !missing.length} title="Download the AI models"
              action={ollama.available && missing.length > 0 && <button type="button" className={`btn${ready ? "" : " btn-primary"}`} disabled={Boolean(pulling)} onClick={pullText}>{pulling ? `Downloading ${pulling}…` : ready ? "Download search model" : "Download models"}</button>}>
          {!missing.length ? "Installed. They answer questions, power the assistant, rank leads and search your business facts."
            : ready ? `The main model is ready. Add the search model (about 600 MB) so answers can find related facts in your Company Brain.`
            : "About 3 GB, once. Powers answers, the assistant, lead ranking and search. Keep this page open — it can take several minutes."}
        </Step>
        </>}
        {voice?.supported && <Step done={voice.installed} title="Download the voice model"
              action={(voice.installed
                ? (voice.canRemove ? <button type="button" className="btn" onClick={removeVoice}>Remove</button> : null)
                : <button type="button" className="btn btn-primary" disabled={voice.downloading} onClick={installVoice}>{voice.downloading ? `Downloading… ${percent}%` : voice.progress.bytes > 0 ? "Continue download" : "Download voice"}</button>)}>
          {voice?.installed ? "Talk to the assistant offline. Recordings never leave this computer." : `${mb(voice.totalBytes)}, once. Lets the assistant understand English and Hindi speech without any paid key.`}
          {voice?.downloading && <progress className="local-progress" max="100" value={percent} aria-label="Voice model download progress">{percent}%</progress>}
          {voice?.error && !voice.downloading && <span className="auth-error" role="alert"> {voice.error}</span>}
        </Step>}
      </ol>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  );
}
