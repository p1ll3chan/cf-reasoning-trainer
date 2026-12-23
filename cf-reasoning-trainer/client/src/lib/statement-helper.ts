// C8: talks to the statement helper extension. The helper's page script posts a captured statement to this
// window; the workspace showing that problem claims it, uploads it with the student's own session, and
// reports back. Everything in the message is untrusted: the server re-parses and checks it.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { capturedProblem } from "@shared/statements";

export const HELPER_ZIP = "/api/extension/myicpcteam-helper.zip";
const helperVersion = () => typeof document === "undefined" ? null : document.documentElement.getAttribute("data-cpteam-extension");

export type HelperState = { installed: boolean; status: "idle" | "saving" | "error"; message: string };

export function useStatementHelper(contestId: number, index: string, active: boolean): HelperState {
  const client = useQueryClient();
  const [installed, setInstalled] = useState(() => !!helperVersion());
  const [status, setStatus] = useState<{ status: HelperState["status"]; message: string }>({ status: "idle", message: "" });
  useEffect(() => {
    const check = () => setInstalled(!!helperVersion());
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  useEffect(() => { setStatus({ status: "idle", message: "" }); }, [contestId, index]);
  useEffect(() => {
    if (!active) return;
    const onMessage = async (event: MessageEvent) => {
      const data = event.data;
      if (event.source !== window || event.origin !== window.location.origin || data?.type !== "cpteam:statement") return;
      if (typeof data.id !== "string" || typeof data.url !== "string" || typeof data.html !== "string" || typeof data.extensionVersion !== "string") return;
      const problem = capturedProblem(data.url);
      if (!problem || problem.contestId !== contestId || problem.index !== index) return; // another tab's problem
      const answer = (ok: boolean, message = "") => window.postMessage({ type: "cpteam:statement-result", id: data.id, ok, message }, window.location.origin);
      window.postMessage({ type: "cpteam:statement-claim", id: data.id }, window.location.origin);
      setStatus({ status: "saving", message: "" });
      try {
        const response = await apiRequest("POST", `/api/problems/${contestId}/${index}/capture`, { url: data.url, html: data.html, extensionVersion: data.extensionVersion });
        client.setQueryData(["/api/problems", contestId, index], await response.json());
        setStatus({ status: "idle", message: "" });
        answer(true);
      } catch (error) {
        const message = error instanceof Error ? error.message : "The statement couldn't be saved.";
        setStatus({ status: "error", message });
        answer(false, message);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [active, contestId, index, client]);
  return { installed, ...status };
}
