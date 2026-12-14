import { useCallback, useEffect, useState } from "react";
import { api } from "../../services/api.js";

const future = () => {
  const date = new Date(Date.now() + 24 * 60 * 60_000);
  date.setSeconds(0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};
const blank = () => ({
  title: "",
  goal: "awareness",
  evidence: "",
  keywords: "",
  texts: { google_business: "", facebook: "", instagram: "", linkedin: "" },
  imageBrief: "",
  proposal: null,
  destinationIds: {
    google_business: "",
    facebook: "",
    instagram: "",
    linkedin: "",
  },
  networks: {
    google_business: false,
    facebook: false,
    instagram: false,
    linkedin: false,
  },
  mediaAssetId: "",
  publishAt: future(),
});
const labels = {
  google_business: "Google Business Profile",
  facebook: "Facebook Page",
  instagram: "Instagram",
  linkedin: "LinkedIn Page",
};

export function SocialPublishingPage() {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(blank);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [scheduleTimes, setScheduleTimes] = useState({});
  const [connections, setConnections] = useState(null);
  const [linkedIn, setLinkedIn] = useState({
    organizationId: "",
    accessToken: "",
  });
  const [meta, setMeta] = useState({ clientId: "", clientSecret: "" });
  const [mediaAssets, setMediaAssets] = useState([]);
  const [mediaUpload, setMediaUpload] = useState({ file: null, altText: "" });
  const load = useCallback(async () => {
    setError("");
    try {
      const [calendar, nextConnections, assets] = await Promise.all([
        api.socialPublishing(),
        api.socialPublishingConnections(),
        api.socialMedia(),
      ]);
      setData(calendar);
      setConnections(nextConnections);
      setMediaAssets(assets);
      setLinkedIn((current) => ({
        ...current,
        organizationId:
          current.organizationId || nextConnections.linkedInOrganizationId,
      }));
    } catch (cause) {
      setError(cause.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const run = async (name, operation, message) => {
    setBusy(name);
    setError("");
    setNotice("");
    try {
      const result = await operation();
      setNotice(message);
      await load();
      return result;
    } catch (cause) {
      setError(cause.message);
      return null;
    } finally {
      setBusy("");
    }
  };
  const create = async (event) => {
    event.preventDefault();
    const evidenceId = `owner:${crypto.randomUUID()}`;
    const destinations = Object.entries(draft.networks)
      .filter(([, enabled]) => enabled)
      .map(([network]) => ({
        network,
        destinationId: draft.destinationIds[network],
        text: draft.texts[network],
        ctaUrl:
          draft.proposal?.destinations.find((item) => item.network === network)
            ?.ctaUrl ?? "",
        postType: "standard",
      }));
    const selectedMedia = mediaAssets.find(
      (item) => item.id === draft.mediaAssetId,
    );
    const input = {
      title: draft.title,
      goal: draft.goal,
      evidence: draft.proposal?.evidence ?? [
        { source: "owner-verified", id: evidenceId, excerpt: draft.evidence },
      ],
      keywords:
        draft.proposal?.keywords ??
        draft.keywords
          .split(",")
          .map((term) => term.trim())
          .filter(Boolean)
          .map((term) => ({ term, source: "owner research", evidenceId })),
      imageBrief: draft.imageBrief,
      media: selectedMedia
        ? {
            kind: "uploaded",
            assetId: selectedMedia.id,
            sha256: selectedMedia.sha256,
            mimeType: selectedMedia.mimeType,
            altText: selectedMedia.altText,
            ...(selectedMedia.publicUrl
              ? { publicUrl: selectedMedia.publicUrl }
              : {}),
          }
        : { kind: "none" },
      destinations,
    };
    const result = await run(
      "create",
      () => api.createSocialDraft(input),
      "Draft saved. Review its exact text and hash before approval.",
    );
    if (result) setDraft(blank());
  };
  const suggest = async () => {
    const destinations = Object.entries(draft.networks)
      .filter(([, enabled]) => enabled)
      .map(([network]) => ({
        network,
        destinationId: draft.destinationIds[network],
      }));
    const result = await run(
      "suggest",
      () => api.proposeSocialContent({ goal: draft.goal, destinations }),
      "Network-specific draft created from verified local evidence. Review and edit every word.",
    );
    if (result)
      setDraft((current) => ({
        ...current,
        title: result.title,
        goal: result.goal,
        evidence: result.evidence.map((item) => item.excerpt).join("\n"),
        keywords: result.keywords.map((item) => item.term).join(", "),
        imageBrief: result.imageBrief,
        texts: {
          ...current.texts,
          ...Object.fromEntries(
            result.destinations.map((item) => [item.network, item.text]),
          ),
        },
        proposal: result,
      }));
  };
  const uploadMedia = async (event) => {
    event.preventDefault();
    if (!mediaUpload.file) return;
    const dataBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("Image could not be read"));
      reader.readAsDataURL(mediaUpload.file);
    });
    const result = await run(
      "media",
      () =>
        api.uploadSocialMedia({
          dataBase64,
          mimeType: mediaUpload.file.type,
          altText: mediaUpload.altText,
        }),
      "Image hashed and saved for exact approval.",
    );
    if (result) {
      setDraft((current) => ({ ...current, mediaAssetId: result.id }));
      setMediaUpload({ file: null, altText: "" });
    }
  };
  if (!data)
    return (
      <div className="empty-state" role={error ? "alert" : "status"}>
        <h2>
          {error
            ? "Content calendar is unavailable"
            : "Loading content calendar…"}
        </h2>
        <p>{error}</p>
      </div>
    );
  return (
    <section className="billing-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Growth publishing</p>
          <h1>Social content calendar</h1>
          <p className="page-blurb">
            Plan posts for Instagram, Facebook and LinkedIn, approve each one,
            and schedule it for the right time in your time zone.
          </p>
        </div>
      </header>
      <details className="card plain-intro">
        <summary>What you need before posts go out</summary>
        <ul>
          <li>You can write, approve and schedule drafts right away; nothing is posted until an account is connected.</li>
          <li>Instagram and Facebook: a Meta app (app ID and secret) linked to your business page. Instagram posts also need an approved image.</li>
          <li>LinkedIn: your company page ID and an access token.</li>
          <li>Posting from this computer needs it to be on at the scheduled time.</li>
        </ul>
      </details>
      {error ? (
        <p className="auth-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      <section className="accounting-panel">
        <h2>Publishing safety</h2>
        <p className="muted">
          The shared scheduler stays off by default. Provider execution adapters
          must be connected and accepted before scheduled records can leave this
          laptop.
        </p>
        <form
          className="billing-setup"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              "settings",
              () => api.configureSocialPublishing(data.settings),
              "Publishing controls saved.",
            );
          }}
        >
          <label>
            <input
              type="checkbox"
              checked={data.settings.enabled}
              onChange={(event) =>
                setData({
                  ...data,
                  settings: { ...data.settings, enabled: event.target.checked },
                })
              }
            />{" "}
            Enable due-job claiming
          </label>
          <label>
            Business timezone
            <input
              required
              value={data.settings.timezone}
              onChange={(event) =>
                setData({
                  ...data,
                  settings: { ...data.settings, timezone: event.target.value },
                })
              }
            />
          </label>
          <button className="btn" disabled={Boolean(busy)}>
            Save controls
          </button>
        </form>
        <button
          className="btn"
          disabled={Boolean(busy)}
          onClick={() =>
            run(
              "run",
              api.runSocialPublishing,
              "Due social jobs checked. Review each destination status below.",
            )
          }
        >
          Run due-job check now
        </button>
      </section>
      <section className="accounting-panel">
        <h2>Publishing connections</h2>
        <p className="muted">
          Google Business:{" "}
          {connections?.googleBusiness ? "connected" : "not connected"} · Meta:{" "}
          {connections?.meta ? "connected" : "not connected"} · LinkedIn:{" "}
          {connections?.linkedIn ? "connected" : "not connected"}. Provider
          permissions and Page roles are still checked when each exact job runs.
        </p>
        <form
          className="billing-setup"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              "linkedin",
              () => api.connectLinkedInPublishing(linkedIn),
              "LinkedIn publishing connection saved.",
            );
          }}
        >
          <label>
            LinkedIn organization ID
            <input
              required
              value={linkedIn.organizationId}
              onChange={(event) =>
                setLinkedIn({ ...linkedIn, organizationId: event.target.value })
              }
            />
          </label>
          <label>
            LinkedIn access token
            <input
              type="password"
              autoComplete="off"
              required={!connections?.linkedIn}
              value={linkedIn.accessToken}
              placeholder={
                connections?.linkedIn
                  ? "Paste a replacement token"
                  : "Paste approved API token"
              }
              onChange={(event) =>
                setLinkedIn({ ...linkedIn, accessToken: event.target.value })
              }
            />
          </label>
          <button className="btn" disabled={Boolean(busy)}>
            Save LinkedIn connection
          </button>
        </form>
        {!connections?.meta ? (
          <form
            className="billing-setup"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy("meta");
              setError("");
              try {
                const result = await api.startMetaOAuth({
                  ...meta,
                  redirectUri: `${window.location.origin}/api/meta/oauth/callback`,
                });
                window.location.assign(result.authUrl);
              } catch (cause) {
                setError(cause.message);
                setBusy("");
              }
            }}
          >
            <label>
              Meta app ID
              <input
                required
                value={meta.clientId}
                onChange={(event) =>
                  setMeta({ ...meta, clientId: event.target.value })
                }
              />
            </label>
            <label>
              Meta app secret
              <input
                type="password"
                autoComplete="off"
                required
                value={meta.clientSecret}
                onChange={(event) =>
                  setMeta({ ...meta, clientSecret: event.target.value })
                }
              />
            </label>
            <button className="btn" disabled={Boolean(busy)}>
              Connect Facebook and Instagram
            </button>
          </form>
        ) : null}
      </section>
      <form className="accounting-panel billing-form" onSubmit={create}>
        <h2>Create text post draft</h2>
        <p className="muted">
          Instagram requires an approved image. Local uploads are hashed
          immediately; provider publishing becomes available only when this
          workspace has a configured public HTTPS origin.
        </p>
        <section className="card stack">
          <h3>Optional approved image</h3>
          <div className="billing-setup">
            <label>
              Image
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) =>
                  setMediaUpload({
                    ...mediaUpload,
                    file: event.target.files?.[0] ?? null,
                  })
                }
              />
            </label>
            <label>
              Accessible alt text
              <input
                required={Boolean(mediaUpload.file)}
                maxLength="500"
                value={mediaUpload.altText}
                onChange={(event) =>
                  setMediaUpload({
                    ...mediaUpload,
                    altText: event.target.value,
                  })
                }
              />
            </label>
            <button
              type="button"
              className="btn"
              disabled={
                Boolean(busy) ||
                !mediaUpload.file ||
                !mediaUpload.altText.trim()
              }
              onClick={uploadMedia}
            >
              Hash and save image
            </button>
          </div>
          <label>
            Use saved image
            <select
              value={draft.mediaAssetId}
              onChange={(event) =>
                setDraft({ ...draft, mediaAssetId: event.target.value })
              }
            >
              <option value="">Text only</option>
              {mediaAssets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.altText} · {asset.publicUrl ? "hosted" : "local only"}
                </option>
              ))}
            </select>
          </label>
        </section>
        <div className="billing-fields">
          <label>
            Calendar title
            <input
              required
              maxLength="200"
              value={draft.title}
              onChange={(event) =>
                setDraft({ ...draft, title: event.target.value })
              }
            />
          </label>
          <label>
            Goal
            <input
              required
              maxLength="100"
              value={draft.goal}
              onChange={(event) =>
                setDraft({ ...draft, goal: event.target.value })
              }
            />
          </label>
          <label>
            Publish after approval
            <input
              type="datetime-local"
              required
              value={draft.publishAt}
              onChange={(event) =>
                setDraft({ ...draft, publishAt: event.target.value })
              }
            />
          </label>
        </div>
        <fieldset>
          <legend>Destinations</legend>
          {Object.entries(draft.networks).map(([network, enabled]) => (
            <div key={network}>
              <label>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      networks: {
                        ...draft.networks,
                        [network]: event.target.checked,
                      },
                    })
                  }
                />{" "}
                {labels[network]}
              </label>
              {enabled ? (
                <>
                  <label>
                    {labels[network]} destination ID
                    <input
                      required
                      maxLength="300"
                      value={draft.destinationIds[network]}
                      placeholder={
                        network === "google_business"
                          ? "accounts/.../locations/..."
                          : "Numeric Page or organization ID"
                      }
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          destinationIds: {
                            ...draft.destinationIds,
                            [network]: event.target.value,
                          },
                        })
                      }
                    />
                  </label>
                  <label>
                    {labels[network]} text
                    <textarea
                      required
                      rows="5"
                      maxLength={
                        network === "instagram"
                          ? 2200
                          : network === "linkedin"
                            ? 3000
                            : network === "google_business"
                              ? 1500
                              : 10000
                      }
                      value={draft.texts[network]}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          texts: {
                            ...draft.texts,
                            [network]: event.target.value,
                          },
                        })
                      }
                    />
                  </label>
                </>
              ) : null}
            </div>
          ))}
        </fieldset>
        <button
          type="button"
          className="btn"
          disabled={
            Boolean(busy) ||
            !Object.entries(draft.networks).some(
              ([network, enabled]) => enabled && draft.destinationIds[network],
            )
          }
          onClick={suggest}
        >
          Suggest from verified company facts
        </button>
        <label>
          Verified business evidence
          <textarea
            required
            rows="3"
            maxLength="1000"
            value={draft.evidence}
            onChange={(event) =>
              setDraft({
                ...draft,
                evidence: event.target.value,
                proposal: null,
              })
            }
          />
        </label>
        <label>
          Research keywords (comma-separated)
          <input
            maxLength="1000"
            value={draft.keywords}
            onChange={(event) =>
              setDraft({
                ...draft,
                keywords: event.target.value,
                proposal: null,
              })
            }
          />
        </label>
        <label>
          Image brief
          <textarea
            rows="4"
            maxLength="2000"
            value={draft.imageBrief}
            onChange={(event) =>
              setDraft({ ...draft, imageBrief: event.target.value })
            }
          />
        </label>
        <button
          className="btn btn-primary"
          disabled={
            Boolean(busy) || !Object.values(draft.networks).some(Boolean)
          }
        >
          Save review draft
        </button>
      </form>
      <section className="accounting-panel">
        <h2>Review and schedule</h2>
        {!data.records.length ? (
          <p className="muted">No calendar entries yet.</p>
        ) : (
          data.records
            .slice()
            .reverse()
            .map((record) => {
              const revision = record.revisions.find(
                (item) =>
                  item.revision ===
                  (record.approvedRevision ?? record.currentRevision),
              );
              const scheduleAt = scheduleTimes[record.id] ?? draft.publishAt;
              return (
                <article className="card stack" key={record.id}>
                  <div>
                    <strong>{revision.title}</strong> · {record.status} ·
                    revision {revision.revision}
                  </div>
                  <code>{record.contentHash}</code>
                  {revision.destinations.map((item) => (
                    <div key={item.network}>
                      <strong>{labels[item.network]}</strong>
                      <p style={{ whiteSpace: "pre-wrap" }}>{item.text}</p>
                    </div>
                  ))}
                  {record.status === "draft" ? (
                    <div>
                      <button
                        className="btn btn-primary"
                        disabled={Boolean(busy)}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Approve this exact text, evidence, destinations and content hash?",
                            )
                          )
                            run(
                              "approve",
                              () =>
                                api.approveSocialDraft(record.id, {
                                  expectedRevision: record.currentRevision,
                                  expectedContentHash: record.contentHash,
                                }),
                              "Exact social revision approved.",
                            );
                        }}
                      >
                        Approve exact revision
                      </button>{" "}
                      <button
                        className="btn btn-quiet"
                        disabled={Boolean(busy)}
                        onClick={() => {
                          if (window.confirm("Delete this unapproved draft?"))
                            run(
                              "delete",
                              () => api.deleteSocialDraft(record.id),
                              "Draft deleted.",
                            );
                        }}
                      >
                        Delete draft
                      </button>
                    </div>
                  ) : null}
                  {record.status === "approved" ? (
                    <div className="billing-template-bar">
                      <input
                        aria-label={`Schedule ${revision.title}`}
                        type="datetime-local"
                        value={scheduleAt}
                        onChange={(event) =>
                          setScheduleTimes({
                            ...scheduleTimes,
                            [record.id]: event.target.value,
                          })
                        }
                      />
                      <button
                        className="btn"
                        disabled={Boolean(busy)}
                        onClick={() =>
                          run(
                            "schedule",
                            () =>
                              api.scheduleSocialPost(record.id, {
                                publishAt: new Date(scheduleAt).toISOString(),
                              }),
                            "Approved post scheduled.",
                          )
                        }
                      >
                        Schedule exact revision
                      </button>
                    </div>
                  ) : null}
                  {record.jobs?.length ? (
                    <p className="muted">
                      {record.jobs
                        .map((job) => `${labels[job.network]}: ${job.status}`)
                        .join(" · ")}
                    </p>
                  ) : null}
                </article>
              );
            })
        )}
      </section>
    </section>
  );
}
