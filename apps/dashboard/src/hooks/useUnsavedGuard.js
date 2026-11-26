import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useState } from "react";
import { useBlocker } from "react-router-dom";

// Asks before in-app navigation, reload or window close discards a draft.
// React Router allows one active blocker per page: a page with several
// independent drafts uses useDraftScope once and its parts call useDraftReport.
export function useUnsavedGuard(unsaved, message) {
  const blocker = useBlocker(unsaved);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(message)) blocker.proceed();
    else blocker.reset();
  }, [blocker, message]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
}

export const DraftScope = createContext(null);

// Returns { unsaved, report }; wrap the parts in <DraftScope.Provider value={report}>.
export function useDraftScope(message) {
  const [dirty, setDirty] = useState(() => new Set());
  const report = useCallback((id, isDirty) => setDirty((current) => {
    if (current.has(id) === isDirty) return current;
    const next = new Set(current);
    if (isDirty) next.add(id); else next.delete(id);
    return next;
  }), []);
  useUnsavedGuard(dirty.size > 0, message);
  return { unsaved: dirty.size > 0, report };
}

export function useDraftReport(isDirty) {
  const report = useContext(DraftScope);
  const id = useId();
  if (!report) throw new Error("useDraftReport needs a DraftScope provider");
  useLayoutEffect(() => { report(id, Boolean(isDirty)); }, [report, id, isDirty]);
  useLayoutEffect(() => () => report(id, false), [report, id]);
}
