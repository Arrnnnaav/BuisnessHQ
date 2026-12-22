import { useRef, useState } from "react";
import { PICTURE_TYPES, readPicture } from "./read-picture.js";

// Lets the owner pick or paste a picture or PDF of a bill. The parent decides what to do with the text
// and gets the file itself in onFile, also when no text was found.
export function ReadBillPicture({ disabled, onRead, onFile }) {
  const input = useRef(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [result, setResult] = useState(null);
  const read = async (file) => {
    if (!file || busy) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const lines = await readPicture(file); onFile(file);
      if (!lines.length) throw new Error("No text was found. Try a closer, well-lit photo with the bill the right way up, or type the details.");
      setResult({ lines, message: onRead(lines) });
    } catch (cause) { setError(cause.message); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  return <div className="read-picture" onPaste={(event) => { const file = [...event.clipboardData.files][0]; if (file && !disabled) { event.preventDefault(); read(file); } }}>
    <input ref={input} type="file" accept={PICTURE_TYPES} hidden aria-label="Picture of the bill" onChange={(event) => read(event.target.files[0])} />
    <button type="button" className="btn" disabled={disabled || busy} onClick={() => input.current.click()}>{busy ? "Reading…" : "Fill from a photo or PDF"}</button>
    <small className="muted">Choose a photo, screenshot or PDF, or paste one here. It is read and kept on this computer only.</small>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}
    {result ? <><p className="notice" role="status">{result.message}</p><details><summary>Show all text found</summary><pre>{result.lines.join("\n")}</pre></details></> : null}
  </div>;
}
