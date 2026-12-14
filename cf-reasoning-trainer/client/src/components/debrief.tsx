import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { commitWeight, typedWeight } from "@/lib/debrief-weight";

type Section<T> = { status: "present"; content: T } | { status: string; content: null; reason?: string };
type Candidate = {
  coreDiscovery?: Section<{ explanation: string }>;
  observations?: Section<Array<{ id: string; proposition: string }>>;
  discoveryBottlenecks?: Section<Array<{ id: string; learnerAssumption: string; temptingMove: string; failureWitness: string; diagnosticQuestion: string; resolution: string }>>;
  algorithm?: Section<{ steps: Array<{ instruction: string }> }>;
  complexity?: Section<{ time: string; space: string; justification: string }>;
  proof?: Section<{ theorem: string; obligations: Array<{ id: string; argument: string }> }>;
};
export type Debrief = {
  assignment: { id: number; problemKey: string; outcome: string; independent: boolean | null };
  analysis: { id: string; candidateHash: string; trust: string; label: string; candidate: Candidate; analyzedAt: string };
  officialTests: { datasetRef: string; testCount: number; passed: number; runnerVersion: string; timeLimitMs: number; memoryLimitMb: number; judgedAt: string } | null;
  solution: { language: string; source: string; solutionHash: string } | null;
  editorial: { text: string | null; tags: string[]; source: string } | null;
  concepts: Array<{ id: string; facet: string; label: string; definition: string }>;
  discoveries: Array<{ localId: string; kind: string; proposition: string }>;
  mapping: Array<{ conceptId: string; weight: number; evidenceLocalId: string }>;
  choices: Array<{ conceptId: string; weight: number; evidenceLocalId: string }>;
  decision: { decision: "accept" | "reject"; note: string | null; at: string } | null;
};
type Choice = { conceptId: string; weight: number; evidenceLocalId: string };
const FACETS: Record<string, string> = { "primary-discovery": "Primary discovery", "secondary-observation": "Supporting observation",
  "proof-technique": "Proof technique", "algorithmic-technique": "Algorithm", "discovery-obstacle": "Obstacle", prerequisite: "Prerequisite", "transferable-skill": "Transferable skill" };
const present = <T,>(section?: Section<T>) => section?.status === "present" ? section.content as T : null;

// Post-attempt only: the server refuses this route until the assignment is final.
export function DebriefPanel({ assignmentId }: { assignmentId: number }) {
  const cache = useQueryClient();
  const key = ["/api/training/assignments", assignmentId, "debrief"];
  const debrief = useQuery({ queryKey: key, queryFn: async ({ signal }) =>
    (await apiRequest("GET", `/api/training/assignments/${assignmentId}/debrief`, undefined, signal)).json() as Promise<Debrief> });
  const [choices, setChoices] = useState<Choice[]>([]);
  const [rationale, setRationale] = useState("");
  const [picked, setPicked] = useState("");
  // Raw weight text per concept while it is being edited; committed to `choices` on blur.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Seed once per analysis version, so a refetch never wipes edits in progress. Start from this
  // account's own last choices, else the operator's shared mapping.
  const seededFor = debrief.data ? `${debrief.data.analysis.id}:${debrief.data.analysis.candidateHash}` : null;
  useEffect(() => { if (debrief.data) setChoices(debrief.data.choices.length ? debrief.data.choices : debrief.data.mapping); }, [seededFor]); // eslint-disable-line react-hooks/exhaustive-deps
  const decide = useMutation({
    mutationFn: async (decision: "accept" | "reject") => {
      const seen = { analysisId: debrief.data!.analysis.id, candidateHash: debrief.data!.analysis.candidateHash };
      return (await apiRequest("POST", `/api/training/assignments/${assignmentId}/debrief`,
        decision === "accept" ? { decision, rationale, concepts: choices, ...seen } : { decision, rationale, ...seen })).json();
    },
    onSuccess: async () => { setRationale(""); await cache.invalidateQueries({ queryKey: key }); },
  });
  const data = debrief.data;
  const conceptById = useMemo(() => new Map(data?.concepts.map(c => [c.id, c]) ?? []), [data]);
  if (debrief.isLoading) return <p role="status">Loading debrief…</p>;
  if (debrief.isError) return <p role="alert" className="text-sm text-muted-foreground">{debrief.error.message}</p>;
  if (!data) return null;
  const candidate = data.analysis.candidate;
  const core = present(candidate.coreDiscovery), observations = present(candidate.observations), bottlenecks = present(candidate.discoveryBottlenecks);
  const algorithm = present(candidate.algorithm), complexity = present(candidate.complexity), proof = present(candidate.proof);
  const defaultEvidence = (facet: string) => facet === "discovery-obstacle" ? data.discoveries.find(d => d.kind === "bottleneck")?.localId
    : data.discoveries.find(d => d.kind === "core")?.localId ?? data.discoveries.find(d => d.kind === "observation")?.localId;
  const evidenceFor = (facet: string) => data.discoveries.filter(d => facet === "discovery-obstacle" ? d.kind === "bottleneck" : facet === "primary-discovery" ? d.kind !== "bottleneck" : true);
  function add() {
    const concept = conceptById.get(picked); const evidence = concept && defaultEvidence(concept.facet);
    if (!concept || !evidence || choices.some(c => c.conceptId === concept.id)) return;
    setChoices([...choices, { conceptId: concept.id, weight: 80, evidenceLocalId: evidence }]); setPicked("");
  }
  const primaries = choices.filter(c => conceptById.get(c.conceptId)?.facet === "primary-discovery").length;
  const canAccept = rationale.trim().length >= 20 && primaries >= 1 && primaries <= 2;
  return <section aria-label="Post-attempt debrief" className="space-y-4 border-[3px] border-foreground bg-card p-4 shadow-hard">
    <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold">Debrief</h3>
      <span className="border-2 border-foreground bg-success px-2 py-0.5 font-mono text-[11px] font-bold uppercase">{data.analysis.label}</span>
      {data.decision && <span className="text-xs text-muted-foreground">Your last decision: {data.decision.decision === "accept" ? "accepted for your training" : "rejected"} (only you see this) on {new Date(data.decision.at).toLocaleDateString()}</span>}</div>
    {data.officialTests && <p className="text-muted-foreground">A program written from this analysis passed all {data.officialTests.testCount} official tests (time limit {data.officialTests.timeLimitMs} ms, memory {data.officialTests.memoryLimitMb} MB). Passing tests supports the algorithm; it does not prove it.</p>}
    {core && <div><h4 className="font-medium">Key discovery</h4><p>{core.explanation}</p></div>}
    {bottlenecks && bottlenecks.length > 0 && <div className="space-y-2"><h4 className="font-medium">Where students get stuck</h4>{bottlenecks.map(b => <div key={b.id} className="rounded-md bg-muted p-3"><p><span className="font-medium">Tempting move:</span> {b.temptingMove}</p><p><span className="font-medium">Why it fails:</span> {b.failureWitness}</p><p><span className="font-medium">Question to ask:</span> {b.diagnosticQuestion}</p><p><span className="font-medium">Resolution:</span> {b.resolution}</p></div>)}</div>}
    {observations && observations.length > 0 && <div><h4 className="font-medium">Observations</h4><ul className="list-disc pl-5">{observations.map(o => <li key={o.id}>{o.proposition}</li>)}</ul></div>}
    {algorithm && <div><h4 className="font-medium">Algorithm</h4><ol className="list-decimal pl-5">{algorithm.steps.map((s, i) => <li key={i}>{s.instruction}</li>)}</ol>{complexity && <p className="text-muted-foreground">Time {complexity.time}, space {complexity.space}.</p>}</div>}
    {proof && <details><summary className="cursor-pointer font-medium">Proof sketch (machine-written, not human-reviewed)</summary><p className="mt-2">{proof.theorem}</p><ul className="list-disc pl-5">{proof.obligations.map(o => <li key={o.id}>{o.argument}</li>)}</ul></details>}
    {data.solution && <details><summary className="cursor-pointer font-medium">Reference program (C++17)</summary><pre className="mt-2 max-h-80 overflow-auto rounded-md bg-muted p-3 text-xs"><code>{data.solution.source}</code></pre></details>}
    {data.editorial && <details><summary className="cursor-pointer font-medium">Editorial and tags</summary>{data.editorial.text ? <p className="mt-2 whitespace-pre-wrap">{data.editorial.text}</p> : <p className="mt-2 text-muted-foreground">No editorial in the dataset.</p>}{data.editorial.tags.length > 0 && <p className="mt-2 text-muted-foreground">Tags: {data.editorial.tags.join(", ")}</p>}<p className="mt-1 text-xs text-muted-foreground">Source: {data.editorial.source}</p></details>}
    <div className="space-y-2 border-t pt-3"><h4 className="font-medium">Concepts this problem trains</h4>
      <p className="text-muted-foreground">Pick one or two primary discoveries plus anything else it trains, with a weight from 1 to 100.</p>
      {choices.map(choice => { const concept = conceptById.get(choice.conceptId); return <div key={choice.conceptId} className="flex flex-wrap items-center gap-2">
        <span className="min-w-48 font-medium">{concept ? `${FACETS[concept.facet] ?? concept.facet}: ${concept.label}` : choice.conceptId}</span>
        <Label className="sr-only" htmlFor={`w-${choice.conceptId}`}>Weight</Label>
        <input id={`w-${choice.conceptId}`} type="number" min={1} max={100} value={drafts[choice.conceptId] ?? String(choice.weight)} className="w-20 rounded-md border bg-background px-2 py-1"
          onChange={e => { const next = typedWeight(e.target.value, choice.weight);
            setDrafts({ ...drafts, [choice.conceptId]: next.draft });
            setChoices(choices.map(c => c.conceptId === choice.conceptId ? { ...c, weight: next.weight } : c)); }}
          onBlur={e => { const weight = commitWeight(e.target.value, choice.weight);
            const { [choice.conceptId]: _done, ...rest } = drafts; setDrafts(rest);
            setChoices(choices.map(c => c.conceptId === choice.conceptId ? { ...c, weight } : c)); }} />
        <Label className="sr-only" htmlFor={`e-${choice.conceptId}`}>Evidence</Label>
        <select id={`e-${choice.conceptId}`} value={choice.evidenceLocalId} className="max-w-64 rounded-md border bg-background px-2 py-1"
          onChange={e => setChoices(choices.map(c => c.conceptId === choice.conceptId ? { ...c, evidenceLocalId: e.target.value } : c))}>
          {evidenceFor(concept?.facet ?? "").map(d => <option key={d.localId} value={d.localId}>{d.kind} {d.localId}: {d.proposition.slice(0, 60)}</option>)}</select>
        <Button variant="outline" size="sm" onClick={() => setChoices(choices.filter(c => c.conceptId !== choice.conceptId))}>Remove</Button></div>; })}
      <div className="flex flex-wrap items-end gap-2"><div className="space-y-1"><Label htmlFor={`pick-${assignmentId}`}>Add a concept</Label>
        <select id={`pick-${assignmentId}`} value={picked} onChange={e => setPicked(e.target.value)} className="max-w-sm rounded-md border bg-background px-2 py-1">
          <option value="">Choose…</option>{Object.entries(FACETS).map(([facet, name]) => <optgroup key={facet} label={name}>{data.concepts.filter(c => c.facet === facet && !choices.some(x => x.conceptId === c.id) && defaultEvidence(facet)).map(c => <option key={c.id} value={c.id} title={c.definition}>{c.label}</option>)}</optgroup>)}</select></div>
        <Button variant="outline" onClick={add} disabled={!picked}>Add</Button></div>
      <div className="space-y-1"><Label htmlFor={`why-${assignmentId}`}>Why (at least 20 characters)</Label>
        <Textarea id={`why-${assignmentId}`} value={rationale} onChange={e => setRationale(e.target.value)} maxLength={10000} placeholder="What did this problem teach, or what is wrong with the analysis?" /></div>
      <div className="flex flex-wrap gap-2"><Button disabled={decide.isPending || !canAccept} onClick={() => decide.mutate("accept")}>Accept for training</Button>
        <Button variant="outline" disabled={decide.isPending || rationale.trim().length < 20} onClick={() => decide.mutate("reject")}>Reject analysis</Button></div>
      {!canAccept && rationale.trim().length >= 20 && <p className="text-muted-foreground">Accepting needs one or two primary discoveries.</p>}
      {decide.isError && <p role="alert" className="text-destructive">{decide.error.message}</p>}
      {decide.isSuccess && <p role="status">Saved.</p>}
    </div>
  </section>;
}
