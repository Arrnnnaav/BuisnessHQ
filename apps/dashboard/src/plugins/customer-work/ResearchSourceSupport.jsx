import { researchSources } from "./research-sources.js";

const modeLabel = (mode) => mode === "live-connector" ? "Live connector" : "Reviewed file import";

export function ResearchSourceSupport() {
  return <details><summary>Research source compatibility and privacy</summary>
    <p className="muted">BusinessOS supports only the revisions and file contracts listed here. These tools are separate projects, are not bundled with BusinessOS, and may change after this review. Setup and source links are pinned to the reviewed code.</p>
    <ul>{researchSources.map((source) => <li key={source.id}>
      <p><strong>{source.name}</strong> — {modeLabel(source.mode)}. {source.support}</p>
      <p className="muted">Expected input: {source.artifact}. License note: {source.license}</p>
      <p className="muted">Data handling: {source.dataHandling}</p>
      <p><a href={source.setupUrl} target="_blank" rel="noreferrer">{source.name} reviewed setup</a> · <a href={source.sourceUrl} target="_blank" rel="noreferrer">reviewed source</a></p>
    </li>)}</ul>
  </details>;
}
