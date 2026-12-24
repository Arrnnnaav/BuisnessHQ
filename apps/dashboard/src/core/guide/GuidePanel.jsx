import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../../services/api.js";
import { extractElements } from "../../pointai/extract.js";
import { HighlightOverlay } from "../../pointai/HighlightOverlay.jsx";
import { NO, YES } from "./confirm-words.js";

// Floating Guide (adopted guide spec sections 5, 6, 54, 55) — the central assistant. It is
// core and always present, so it works on a workspace with nothing installed.
//
// Guardrails, in order:
//  1. The panel never acts on its own initiative. Every action came back from the server
//     as a validated proposal with a risk tier, and /api/guide/action validates it again.
//  2. Only `safe` actions (opening a screen) run without a click or a spoken "yes".
//  3. Owner-only work (paying, sending, publishing, deleting, approving) is refused by the
//     server; the assistant shows where the owner does it instead.

const SpeechRecognition = typeof window !== "undefined" ? window.SpeechRecognition ?? window.webkitSpeechRecognition : undefined;
const canRecord = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";
const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
const EXAMPLES = ["What can I do here?", "Who do I need to follow up with?", "What appointments do I have today?", "Open invoices", "Remind me to call the printer on Friday", "Where is the save button?"];

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

// Offline Whisper, run in a worker. One worker per page load; the model loads on first use.
let voiceWorker;
let voiceRequest = 0;
async function transcribeLocally(blob, language) {
  const context = new AudioContext({ sampleRate: 16000 });
  let audio;
  try { audio = (await context.decodeAudioData(await blob.arrayBuffer())).getChannelData(0); }
  finally { context.close(); }
  voiceWorker ??= new Worker(new URL("./voice-worker.js", import.meta.url), { type: "module" });
  const worker = voiceWorker;
  const id = (voiceRequest += 1);
  return new Promise((resolve, reject) => {
    const finish = (error, text) => {
      clearTimeout(timer);
      worker.removeEventListener("message", onMessage); worker.removeEventListener("error", onFailure); worker.removeEventListener("messageerror", onFailure);
      if (error) { worker.terminate(); if (voiceWorker === worker) voiceWorker = undefined; reject(error); } else resolve(text);
    };
    const onMessage = ({ data }) => { if (data.id !== id) return; if (data.error) finish(new Error(`Local voice recognition failed: ${data.error}`)); else finish(null, data.text); };
    const onFailure = () => finish(new Error("The offline voice model could not start. Reinstall it under AI & Connections, or type instead."));
    // The first run loads about 80 MB of model; later runs take a few seconds.
    const timer = setTimeout(() => finish(new Error("Offline voice took too long. Try a shorter message, or type instead.")), 120_000);
    worker.addEventListener("message", onMessage); worker.addEventListener("error", onFailure); worker.addEventListener("messageerror", onFailure);
    worker.postMessage({ id, audio, language }, [audio.buffer]);
  });
}

// The offline model hears every recording as English unless it is told the language.
const VOICE_LANGUAGES = { en: "English", hi: "हिन्दी" };
const savedVoiceLanguage = () => { try { const saved = localStorage.getItem("businessos.voice-language"); if (VOICE_LANGUAGES[saved]) return saved; } catch { /* storage is off */ } return navigator.language?.startsWith("hi") ? "hi" : "en"; };

// Mic in, voice out. Order, cheapest and most private first: the free offline voice model
// when installed; otherwise the browser's own recognition; otherwise a connected cloud key.
function useVoice({ onTranscript, onError }) {
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [language, setLanguageState] = useState(savedVoiceLanguage);
  const setLanguage = (value) => { setLanguageState(value); try { localStorage.setItem("businessos.voice-language", value); } catch { /* storage is off */ } };
  const [localModel, setLocalModel] = useState(false);
  const [cloudVoiceAllowed, setCloudVoiceAllowed] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(() => localStorage.getItem("guide.speak") === "1");
  const stopRef = useRef(null);
  const discardRef = useRef(false);
  const browserFailed = useRef(!SpeechRecognition);

  useEffect(() => { api.voiceModelStatus().then((status) => { setLocalModel(Boolean(status.installed)); setCloudVoiceAllowed(status.cloudVoiceAllowed === true); }).catch(() => {}); }, []);

  useEffect(() => { localStorage.setItem("guide.speak", speakReplies ? "1" : "0"); if (!speakReplies && canSpeak) window.speechSynthesis.cancel(); }, [speakReplies]);

  const speak = useCallback((text) => {
    if (!speakReplies || !canSpeak || !text) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }, [speakReplies]);

  const record = useCallback(async () => {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { onError("Microphone access was blocked. Allow the microphone, or type instead."); return; }
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const limit = setTimeout(() => recorder.state === "recording" && recorder.stop(), 20_000);
    recorder.onstop = async () => {
      clearTimeout(limit); stream.getTracks().forEach((track) => track.stop()); setListening(false); stopRef.current = null;
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      if (!blob.size || discardRef.current) return;
      setTranscribing(true);
      try {
        const text = localModel ? await transcribeLocally(blob, language) : (await api.guideTranscribe({ audio: await blobToBase64(blob), mimeType: blob.type })).text;
        if (text) onTranscript(text); else onError("I didn't catch that. Try again.");
      } catch (cause) { onError(cause.message); }
      finally { setTranscribing(false); }
    };
    recorder.start();
    discardRef.current = false;
    stopRef.current = () => recorder.state === "recording" && recorder.stop();
    setListening(true);
  }, [onTranscript, onError, localModel, language]);

  const listen = useCallback(() => {
    if (stopRef.current) { stopRef.current(); return; }
    if (canSpeak) window.speechSynthesis.cancel(); // never transcribe our own voice
    if (localModel && canRecord) { record(); return; }
    if (!cloudVoiceAllowed) { onError("Your AI mode is Private, so speech can only be understood on this computer. Download the free voice model under AI & Connections, or type instead."); return; }
    if (browserFailed.current) { if (canRecord) record(); else onError("Voice is not available in this browser. Type instead."); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = language === "hi" ? "hi-IN" : navigator.language?.startsWith("en") ? navigator.language : "en-IN";
    recognition.interimResults = false;
    discardRef.current = false;
    let heard = false;
    recognition.onresult = (event) => { heard = true; if (!discardRef.current) onTranscript(event.results[0][0].transcript); };
    recognition.onerror = (event) => {
      if (event.error === "network" || event.error === "service-not-allowed" || event.error === "language-not-supported") { browserFailed.current = true; heard = true; if (canRecord) record(); else onError("Voice is not available here. Type instead."); }
      else if (event.error === "not-allowed") { heard = true; onError("Microphone access was blocked. Allow the microphone, or type instead."); }
    };
    recognition.onend = () => { setListening(false); stopRef.current = null; if (!heard && !discardRef.current) onError("I didn't catch that. Try again."); };
    recognition.start();
    stopRef.current = () => recognition.stop();
    setListening(true);
  }, [onTranscript, onError, record, localModel, cloudVoiceAllowed, language]);

  // Stop listening and throw away whatever was heard (panel closed or unmounted).
  const cancel = useCallback(() => { discardRef.current = true; stopRef.current?.(); if (canSpeak) window.speechSynthesis.cancel(); }, []);
  useEffect(() => cancel, [cancel]);
  return { language, setLanguage, listening, transcribing, localModel, listen, cancel, speak, speakReplies, setSpeakReplies, available: (Boolean(SpeechRecognition) && cloudVoiceAllowed) || canRecord };
}

function Suggestion({ item, onAct }) {
  return (
    <div className="guide-suggestion">
      <p>{item.text}</p>
      <small className="muted">Because: {item.evidence}</small>
      {item.action && (
        <button type="button" className="btn" onClick={() => onAct(item.action)}>Show me</button>
      )}
    </div>
  );
}

const spoken = (reply) => [reply.text, ...(reply.steps ?? []).map((step, index) => `Step ${index + 1}: ${step}.`)].join(" ");

export function GuidePanel({ open, onClose, navigation }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [messages, setMessages] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [context, setContext] = useState(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pointer, setPointer] = useState(null);
  const endRef = useRef(null);
  // Actions awaiting a "yes" — the last reply's confirm-tier proposals.
  const pendingRef = useRef([]);
  const sendRef = useRef(null);

  const say = useCallback((text, extra = {}) => setMessages((prior) => [...prior, { role: "guide", text, ...extra }]), []);
  const voice = useVoice({ onTranscript: (text) => sendRef.current?.(text), onError: (text) => say(text) });

  useEffect(() => {
    if (!open) return;
    api.guideContext(pathname).then(setContext).catch(() => setContext(null));
    api.guideSuggestions().then(setSuggestions).catch(() => setSuggestions([]));
  }, [open, pathname]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const act = useCallback(async (action) => {
    pendingRef.current = [];
    // The URL came from the server's own setup playbook; opening it is the owner's click.
    if (action.type === "external.open") { window.open(action.url, "_blank", "noopener,noreferrer"); return; }
    try {
      const result = await api.guideAction(action);
      if (result.performed === "plugin.install") await navigation?.reload();
      if (result.performed === "tasks.create") { say(`Added "${result.task.title}" to your tasks.`); voice.speak(`Added ${result.task.title} to your tasks.`); }
      // Navigation is the one action whose effect is in the browser, so the panel
      // performs the routing the server just approved.
      if (result.route) { navigate(result.route); if (result.performed !== "navigation.open") onClose(); }
    } catch (cause) {
      say(cause.message);
    }
  }, [navigate, onClose, navigation, say, voice]);

  // "Show me where" — internal PointAI. The DOM is read here, matched on the server, and
  // the answer is a ring. Nothing is clicked, typed or submitted (guide spec section 21).
  const showMeWhere = useCallback(async (goal) => {
    const { refs, compact } = extractElements(document);
    try {
      const result = await api.pointaiMatch({ goal, elements: compact, host: "internal", stepContext: pathname });
      if (result.index === null || result.confidence === "low") {
        const text = result.reasoning ?? "I could not find that on this screen.";
        say(text); voice.speak(text);
        return;
      }
      setPointer({
        target: refs[result.index],
        confidence: result.confidence,
        label: result.element?.text || result.element?.aria || goal,
        instruction: result.instruction,
      });
      voice.speak(result.instruction ?? "It's highlighted on screen.");
    } catch (cause) {
      say(cause.message);
    }
  }, [pathname, say, voice]);

  const ask = async (text) => {
    if (!text || busy) return;
    setMessages((prior) => [...prior, { role: "owner", text }]);

    // A spoken or typed yes/no answers the pending confirmation instead of starting a new
    // question. Only confirm-tier actions the server already proposed can be approved.
    if (pendingRef.current.length === 1 && YES.test(text)) { await act(pendingRef.current[0]); return; }
    if (pendingRef.current.length > 1 && YES.test(text)) { say("There is more than one option. Press the one you want."); return; }
    if (pendingRef.current.length && NO.test(text)) { pendingRef.current = []; say("Cancelled. Nothing was changed."); voice.speak("Cancelled."); return; }
    pendingRef.current = [];

    setBusy(true);
    try {
      const reply = await api.guideMessage({ text, route: pathname });
      // Intent is classified on the server, so the panel only decides how to render the
      // answer. A pointing question is answered by highlighting a real control.
      if (reply.kind === "point") {
        say(reply.text);
        await showMeWhere(reply.goal);
        return;
      }
      const actions = reply.actions ?? [];
      say(reply.text, { kind: reply.kind, actions, canDo: reply.canDo ?? [], steps: reply.steps ?? [], setup: reply.setup });
      voice.speak(spoken(reply));
      pendingRef.current = actions.filter((action) => action.risk === "confirm");
      // The owner asked to go somewhere and that is all the action does.
      if (reply.kind === "navigate" && actions.length === 1 && actions[0].risk === "safe") await act(actions[0]);
    } catch (cause) {
      say(cause.message);
    } finally {
      setBusy(false);
    }
  };
  sendRef.current = ask;

  const send = (event) => { event.preventDefault(); const text = input.trim(); setInput(""); ask(text); };
  // Keyboard: focus the question box on open, Escape closes, focus returns to the launcher.
  const close = () => { voice.cancel(); onClose(); requestAnimationFrame(() => document.querySelector(".guide-launcher")?.focus()); };
  const inputRef = useRef(null);
  const closeRef = useRef(close); closeRef.current = close;
  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector(".pointai-layer")) closeRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return (
    <>
    {pointer && (
      <HighlightOverlay target={pointer.target} confidence={pointer.confidence}
                        label={pointer.label} instruction={pointer.instruction}
                        onDismiss={() => setPointer(null)} />
    )}
    <aside className="guide-panel" role="dialog" aria-label="BusinessOS Assistant">
      <header className="guide-header">
        <div>
          <b>Assistant</b>
          {context?.page && <small className="muted"> · {context.page.title}</small>}
        </div>
        <div className="guide-header-tools">
          {voice.available && <select className="guide-voice-language" aria-label="Language you speak" title="Language you speak" value={voice.language} disabled={voice.listening || voice.transcribing} onChange={(event) => voice.setLanguage(event.target.value)}>{Object.entries(VOICE_LANGUAGES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}
          {canSpeak && (
            <button type="button" className={`icon-btn${voice.speakReplies ? " is-on" : ""}`} aria-pressed={voice.speakReplies}
                    aria-label={voice.speakReplies ? "Stop reading replies aloud" : "Read replies aloud"}
                    title={voice.speakReplies ? "Replies are read aloud" : "Read replies aloud"}
                    onClick={() => voice.setSpeakReplies((value) => !value)}>{voice.speakReplies ? "🔊" : "🔈"}</button>
          )}
          <button type="button" className="icon-btn" aria-label="Close assistant" onClick={close}>×</button>
        </div>
      </header>

      <div className="guide-body" aria-live="polite">
        {messages.length === 0 && (
          <>
            {context?.page && (
              <div className="guide-message guide-from-guide">
                <p>{context.page.what}</p>
                {context.page.can?.length > 0 && (
                  <ul>{context.page.can.map((item) => <li key={item}>{item}</li>)}</ul>
                )}
              </div>
            )}
            {suggestions.length > 0 && (
              <div className="guide-suggestions">
                <p className="nav-section-label">Worth a look</p>
                {suggestions.map((item) => <Suggestion key={item.id} item={item} onAct={act} />)}
              </div>
            )}
            <div className="guide-suggestions">
              <p className="nav-section-label">Try {voice.available ? "saying" : "asking"}</p>
              <div className="guide-chips">
                {EXAMPLES.map((example) => <button key={example} type="button" className="guide-chip" onClick={() => ask(example)}>{example}</button>)}
              </div>
            </div>
            <p className="guide-guardrail">I can explain screens, open them, show you where a button is and add reminders. I never pay, send, publish, approve or delete anything — those stay with you.</p>
          </>
        )}

        {messages.map((message, index) => (
          <div key={index} className={`guide-message ${message.role === "owner" ? "guide-from-owner" : "guide-from-guide"}${message.kind === "owner-only" ? " guide-owner-only" : ""}`}>
            <p>{message.text}</p>
            {message.canDo?.length > 0 && <ul>{message.canDo.map((item) => <li key={item}>{item}</li>)}</ul>}
            {message.steps?.length > 0 && <ol>{message.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
            {message.setup?.steps?.length > 0 && <ol>{message.setup.steps.map((step) => <li key={`${step.action}-${step.target}`}><b>{step.target}:</b> {step.instruction}</li>)}</ol>}
            {message.actions?.length > 0 && (
              <div className="guide-actions">
                {message.actions.map((action) => (
                  <button key={action.label} type="button" className={`btn${action.risk === "confirm" ? " btn-primary" : ""}`} onClick={() => act(action)}>
                    {action.label}
                  </button>
                ))}
                {message.actions.some((action) => action.risk === "confirm") && <small className="muted">Needs your OK — press it or say “yes”.</small>}
              </div>
            )}
          </div>
        ))}
        {busy && <p className="muted">Thinking…</p>}
        {voice.listening && <p className="guide-listening" role="status">Listening… tap the mic again when you finish.</p>}
        {voice.transcribing && <p className="muted" role="status">{voice.localModel ? "Understanding on this computer…" : "Understanding…"}</p>}
        <div ref={endRef} />
      </div>

      <form className="guide-input" onSubmit={send}>
        {voice.available && (
          <button type="button" className={`btn guide-mic${voice.listening ? " is-listening" : ""}`} onClick={voice.listen} disabled={busy}
                  aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak to the assistant"}>🎤</button>
        )}
        <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)}
               placeholder="Ask, or say what you need" aria-label="Ask the assistant" />
        <button className="btn btn-primary" type="submit" disabled={busy}>Ask</button>
      </form>
    </aside>
    </>
  );
}

export function GuideLauncher({ onClick, open }) {
  return (
    <button type="button" className="guide-launcher" onClick={onClick}
            aria-label={open ? "Close the assistant" : "Open the assistant"} aria-expanded={open}>
      {open ? "Close" : "✦ Assistant"}
    </button>
  );
}
