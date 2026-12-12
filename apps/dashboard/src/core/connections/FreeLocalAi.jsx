import { useCallback, useEffect, useState } from "react";
import { api } from "../../services/api.js";

// Everything BusinessOS needs from AI can run free on this computer: Ollama for answers,
// the assistant and lead ranking; a small open Whisper model for voice. Paid keys below
// this section are optional upgrades, never requirements.
const TEXT_MODEL = "qwen3:4b-instruct";
const EMBED_MODEL = "embeddinggemma";
const mb = (bytes) => `${Math.round(bytes / 1_000_000)} MB`;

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
  const [pulling, setPulling] = useState("");
  const [error, setError] = useState("");
  const ollama = aiStatus?.ollama ?? {};
  const has = (name) => (ollama.models ?? []).some((model) => model.name === name || model.name.startsWith(`${name}:`));
  const ready = ollama.available && has(TEXT_MODEL);
  const missing = [TEXT_MODEL, EMBED_MODEL].filter((name) => !has(name));

  const refreshVoice = useCallback(() => api.voiceModelStatus().then(setVoice).catch((cause) => setError(cause.message)), []);
  useEffect(() => { refreshVoice(); }, [refreshVoice]);
  // Poll only while the server is downloading the voice model.
  useEffect(() => {
    if (!voice?.downloading) return undefined;
    const timer = setInterval(refreshVoice, 1500);
    return () => clearInterval(timer);
  }, [voice?.downloading, refreshVoice]);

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
        <Step done={voice?.installed} title="Download the voice model"
              action={voice && (voice.installed
                ? (voice.canRemove ? <button type="button" className="btn" onClick={removeVoice}>Remove</button> : null)
                : <button type="button" className="btn btn-primary" disabled={voice.downloading} onClick={installVoice}>{voice.downloading ? `Downloading… ${percent}%` : "Download voice"}</button>)}>
          {voice?.installed ? "Talk to the assistant offline. Recordings never leave this computer." : `${voice ? mb(voice.totalBytes) : "About 80 MB"}, once. Lets the assistant understand speech without any paid key.`}
          {voice?.downloading && <progress className="local-progress" max="100" value={percent} aria-label="Voice model download progress">{percent}%</progress>}
          {voice?.error && !voice.downloading && <span className="auth-error" role="alert"> {voice.error}</span>}
        </Step>
      </ol>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  );
}
