import { useCallback, useEffect, useState } from "react";
import { useUnsavedGuard } from "../../hooks/useUnsavedGuard.js";

import { Link } from "react-router-dom";
import { api } from "../../services/api.js";

export function GoogleBusinessWorkspace() {
  const [status, setStatus] = useState(null);
  const [locations, setLocations] = useState([]);
  const [location, setLocation] = useState("");
  const [profile, setProfile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviews, setReviews] = useState(null);
  const [reviewDrafts, setReviewDrafts] = useState({});
  useUnsavedGuard(Object.values(reviewDrafts).some((text) => text.trim()), "Discard your unpublished review replies and leave this page?");
  const reload = useCallback(async () => {
    const [next, state] = await Promise.all([api.gbpStatus(), api.state()]);
    setStatus(next); setProfile(state.profile);
    if (next.connected) {
      const list = await api.gbpLocations(); setLocations(list);
      setLocation((current) => current || next.location?.parent || list[0]?.parent || "");
    } else setLocations([]);
  }, []);
  useEffect(() => { reload().catch((cause) => setError(cause.message)); }, [reload]);
  const run = async (action, message) => {
    setBusy(true); setError(""); setNotice("");
    try { const result = await action(); await reload(); setNotice(result?.run?.status === "error" ? `Google rejected the post: ${result.run.error}` : message); return true; }
    catch (cause) { setError(cause.message); return false; }
    finally { setBusy(false); }
  };
  const loadReviews = async () => {
    setBusy(true); setError("");
    try { setReviews(await api.gbpReviews(location)); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };
  if (!status || !profile) return <p className="notice">{error || "Loading Google Business Profile…"}</p>;
  return <div className="stack">
    <div className="card">
      <h2>Automatic Google posts</h2>
      <p className="muted">Once a week, BusinessOS chooses one unused service from your catalog, checks your Search Console demand when available, and posts a factual description to your selected profile. It pauses when there are no fresh verified service descriptions.</p>
      {!status.platformReady && <p className="notice">Connection awaits Google API approval and platform OAuth setup. Ask your BusinessOS operator to configure it.</p>}
      {!status.connected && status.platformReady && <button className="btn" disabled={busy} onClick={() => run(async () => { const { authUrl } = await api.gbpConnect(); window.location.assign(authUrl); }, "Opening Google…")}>Connect Google Business Profile</button>}
      {status.connected && <p className="notice">Google connected. {status.enabled ? "Weekly posting is on." : "Weekly posting is off."}</p>}
      {status.connected && !profile.externalWritesEnabled && <p className="notice">External writes are off. <Link to="/settings">Enable them in Safety settings</Link> before starting automatic posts.</p>}
      {status.connected && !status.enabled && <div className="stack">
        <label>Post to this location<select value={location} onChange={(event) => setLocation(event.target.value)} disabled={busy}>{locations.map((item) => <option key={item.parent} value={item.parent}>{item.title} · {item.account}</option>)}</select></label>
        <p className="muted">Starting gives BusinessOS permission to publish one factual post now and another each week when a new catalog topic is available. Google may review or reject posts. You can stop at any time.</p>
        <button className="btn" disabled={busy || !location || !profile.externalWritesEnabled} onClick={() => run(() => api.gbpEnable(location), "Automatic posting started.")}>Start automatic weekly posts</button>
      </div>}
      {status.enabled && <button className="btn" disabled={busy} onClick={() => run(api.gbpDisable, "Automatic posting stopped.")}>Stop automatic posts</button>}
      {status.connected && <button className="btn btn-danger" disabled={busy} onClick={() => run(api.gbpDisconnect, "Google disconnected.")}>Disconnect Google</button>}
      {error && <p role="alert" className="auth-error">{error}</p>}{notice && <p role="status" className="notice">{notice}</p>}
    </div>
    {status.connected && <div className="card"><h2>Posting history</h2>
      {status.lastError && <p role="alert" className="auth-error">Last issue: {status.lastError}</p>}
      {status.posts.length === 0 && <p className="muted">No posts submitted yet. Add a business name, city, HTTPS website and a useful active catalog description to get started.</p>}
      {status.posts.map((post) => <div className="list-row" key={post.sourceId}><div><strong>{post.name}</strong><p>{post.summary}</p><small>Source: catalog item {post.evidence?.catalogId || "unknown"} · {post.submittedAt || "Awaiting confirmation"}</small></div><span className="tag">{post.providerState || post.status}</span></div>)}
    </div>}
    {status.connected && <section className="card stack"><h2>Review replies</h2><p className="muted">Load reviews for your connected location, write a reply, and approve each public response before sending. Google may review a submitted reply.</p><label>Review location<select value={location} disabled={busy} onChange={(event) => { setLocation(event.target.value); setReviews(null); }}>{locations.map((item) => <option key={item.parent} value={item.parent}>{item.title} · {item.account}</option>)}</select></label><button className="btn" type="button" disabled={busy || !location} onClick={loadReviews}>Load reviews</button>{reviews?.length === 0 && <p className="muted">No reviews found for this location.</p>}{reviews?.map((review) => <article className="card stack" key={review.name}><strong>{review.reviewer?.displayName || "Customer"} · {review.starRating?.replaceAll("_", " ")}</strong><p>{review.comment || "(No written review)"}</p>{review.reviewReply?.comment ? <p className="muted">Your reply: {review.reviewReply.comment}</p> : <form className="stack" onSubmit={(event) => { event.preventDefault(); if (!window.confirm("Publish this reply on Google Business Profile?")) return; run(() => api.gbpReplyToReview(review.name, reviewDrafts[review.name] ?? ""), "Review reply submitted to Google.").then((ok) => { if (ok) { setReviewDrafts(({ [review.name]: _sent, ...rest }) => rest); loadReviews(); } }); }}><label>Public reply<textarea required maxLength={4096} rows={4} disabled={busy} value={reviewDrafts[review.name] ?? ""} onChange={(event) => setReviewDrafts({ ...reviewDrafts, [review.name]: event.target.value })} /></label><button className="btn btn-primary" disabled={busy || !profile.externalWritesEnabled || !(reviewDrafts[review.name] ?? "").trim()}>Publish reply</button></form>}</article>)}</section>}
  </div>;
}
