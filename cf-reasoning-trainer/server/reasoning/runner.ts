// Phase 5A-R: official-test runner. Compiles and runs a C++17 solution inside
// bubblewrap (no network, no /home, no /etc, read-only toolchain, private tmpfs)
// and judges it against a problem's official tests. Linux only: without bwrap,
// g++ or prlimit the result is `unavailable`, and nothing can reach
// test-verified on that machine. Model-written code only ever runs through here.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, existsSync, lstatSync, readlinkSync } from "node:fs";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { constants as osConstants, tmpdir } from "node:os";
import path from "node:path";

export const RUNNER_VERSION = "official-tests-runner/1";
export type Verdict = "accepted" | "wrong_answer" | "time_limit" | "memory_limit" | "runtime_error" | "output_limit" | "compile_error";
export type TestOutcome = { index: number; verdict: Exclude<Verdict, "compile_error">; wallMs: number; exitCode: number | null };
export type JudgeResult =
  | { status: "unavailable"; reason: string; runnerVersion: string }
  | { status: "judged"; runnerVersion: string; verdict: Verdict; passed: number; total: number; failedTest: number | null;
      tests: TestOutcome[]; diagnostics: string | null; sourceHash: string; testsHash: string; timeLimitMs: number; memoryLimitMb: number };
export type JudgeInput = { language: "cpp17"; source: string; tests: Array<{ input: string; output: string }>; timeLimitMs: number; memoryLimitMb: number };

const TOOLS = { bwrap: "/usr/bin/bwrap", gxx: "/usr/bin/g++", prlimit: "/usr/bin/prlimit", systemdRun: "/usr/bin/systemd-run" };
const COMPILE_WALL_MS = 10_000;
const COMPILE_AS_BYTES = 1024 ** 3;
const DIAGNOSTICS_CAP = 1024 * 1024;
const STDOUT_CAP = 16 * 1024 * 1024;
const STDERR_CAP = 64 * 1024;
const SOURCE_CAP = 256 * 1024;
const TMPFS_BYTES = 64 * 1024 * 1024;
// One ceiling for the whole run, not per process (P1-b, user decision D4): a forking program
// cannot multiply its limits. The tmpfs is memory-backed, so it is inside MemoryMax too.
const SCOPE_TASKS_MAX = 64;
const SCOPE_HEADROOM_BYTES = 64 * 1024 * 1024;
const COMPILE_HEADROOM_BYTES = 256 * 1024 * 1024;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

// Rebuild the host's merged-/usr layout inside the sandbox: symlinks stay
// symlinks, real directories are bound read-only. Nothing outside these paths is visible.
function toolchainMounts() {
  const args = ["--ro-bind", "/usr", "/usr"];
  for (const dir of ["/bin", "/sbin", "/lib", "/lib64", "/lib32"]) {
    if (!existsSync(dir)) continue;
    const stat = lstatSync(dir);
    if (stat.isSymbolicLink()) args.push("--symlink", readlinkSync(dir), dir);
    else if (stat.isDirectory()) args.push("--ro-bind", dir, dir);
  }
  return args;
}

function sandbox(scratch: string, writable: boolean, bwrap = TOOLS.bwrap) {
  return [bwrap, "--json-status-fd", "3", "--unshare-all", "--die-with-parent", "--new-session", ...toolchainMounts(),
    "--proc", "/proc", "--dev", "/dev", "--size", String(TMPFS_BYTES), "--tmpfs", "/tmp",
    writable ? "--bind" : "--ro-bind", scratch, "/work", "--chdir", "/work",
    "--clearenv", "--setenv", "PATH", "/usr/bin", "--setenv", "TMPDIR", "/tmp", "--setenv", "LANG", "C"];
}

// sandboxStarted: bwrap wrote its "child-pid" status record, which happens only after the
// sandbox is set up and before any program code runs, so a program cannot fake it.
type Run = { exitCode: number | null; stdout: string; stderr: string; wallMs: number; killedFor: "wall" | "output" | null; sandboxStarted: boolean };

// Runs one sandboxed command. The wall clock and the stdout cap are enforced
// here because rlimits miss sleeping programs and pipes; either one kills the
// whole bwrap process group.
function execute(argv: string[], stdin: string, wallMs: number, stdoutCap: number, stderrCap: number): Promise<Run> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(argv[0], argv.slice(1), { detached: true, stdio: ["pipe", "pipe", "pipe", "pipe"] });
    const out: Buffer[] = []; const err: Buffer[] = []; let status = "";
    (child.stdio[3] as NodeJS.ReadableStream | null)?.on("data", (chunk: Buffer) => { if (status.length < 64 * 1024) status += chunk.toString("utf8"); });
    let outBytes = 0, errBytes = 0, killedFor: Run["killedFor"] = null;
    const kill = (reason: "wall" | "output") => {
      if (killedFor) return; killedFor = reason;
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already gone */ }
    };
    const timer = setTimeout(() => kill("wall"), wallMs);
    child.stdout.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > stdoutCap) { kill("output"); return; }
      out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => { if (errBytes < stderrCap) { err.push(chunk.subarray(0, stderrCap - errBytes)); errBytes += chunk.length; } });
    child.stdin.on("error", () => { /* the program may exit without reading its input */ });
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ exitCode: code ?? (signal ? 128 + (osConstants.signals[signal] ?? 0) : null),
        stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8"), wallMs: Date.now() - started, killedFor,
        sandboxStarted: /"child-pid"/.test(status) });
    });
    child.stdin.end(stdin);
  });
}

// Exact match after trimming trailing whitespace on each line and trailing blank lines.
export function sameOutput(actual: string, expected: string) {
  const norm = (text: string) => text.replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/[ \t]+$/, "")).join("\n").replace(/\n+$/, "");
  return norm(actual) === norm(expected);
}

// bwrap's own setup errors (namespaces disabled, mount or exec refused) start with "bwrap:".
// They describe the machine, never the program, so they map to `unavailable`.
// A run whose sandbox never started (no child-pid record) describes the machine, never the
// program, so it maps to `unavailable`. A kill by our own wall clock or output cap is a verdict.
const sandboxFailed = (run: Run) => !run.sandboxStarted && run.killedFor === null;
// The exact commands judging uses; the probe runs them too, so a broken toolchain is caught first.
// A transient systemd user scope (cgroup v2) around one sandboxed command; it fails, and the
// run is unavailable, on a machine without a user systemd session.
const scope = (tools: typeof TOOLS, memoryMaxBytes: number) => [tools.systemdRun, "--user", "--scope", "--quiet", "--collect",
  "-p", `TasksMax=${SCOPE_TASKS_MAX}`, "-p", `MemoryMax=${memoryMaxBytes}`, "-p", "MemorySwapMax=0", "--"];
const compileArgv = (scratch: string, tools: typeof TOOLS) => [...scope(tools, COMPILE_AS_BYTES + TMPFS_BYTES + COMPILE_HEADROOM_BYTES), ...sandbox(scratch, true, tools.bwrap), tools.prlimit, `--as=${COMPILE_AS_BYTES}`, "--cpu=10",
  `--fsize=${TMPFS_BYTES}`, "--", tools.gxx, "-std=c++17", "-O2", "-pipe", "-fmax-errors=20", "-o", "/work/main", "/work/main.cpp"];
const runArgv = (scratch: string, tools: typeof TOOLS, cpuSeconds: number, memoryBytes: number) => [...scope(tools, memoryBytes + TMPFS_BYTES + SCOPE_HEADROOM_BYTES), ...sandbox(scratch, false, tools.bwrap), tools.prlimit,
  `--cpu=${cpuSeconds}`, `--as=${memoryBytes}`, `--stack=${memoryBytes}`, `--fsize=${STDOUT_CAP}`, "--", "/work/main"];
const proven = new Set<string>();

async function available(tools: typeof TOOLS): Promise<string | null> {
  if (process.platform !== "linux") return "the runner needs Linux";
  for (const [name, file] of Object.entries(tools)) {
    try { await access(file, constants.X_OK); } catch { return `${name} is not installed at ${file}`; }
  }
  const key = JSON.stringify(tools);
  if (proven.has(key)) return null;
  // Present is not working: compile and run a trivial program through the exact judging
  // commands. This fails on hosts without unprivileged user namespaces, with a noexec temp
  // directory, or with a toolchain the sandbox cannot see.
  const scratch = await mkdtemp(path.join(tmpdir(), "cf-probe-"));
  try {
    await writeFile(path.join(scratch, "main.cpp"), "int main(){return 0;}\n", { mode: 0o600 });
    const compile = await execute(compileArgv(scratch, tools), "", COMPILE_WALL_MS, DIAGNOSTICS_CAP, STDERR_CAP);
    if (compile.exitCode !== 0 || !compile.sandboxStarted) return `the sandbox cannot compile here: ${compile.stderr.trim().slice(0, 200) || `exit ${compile.exitCode}`}`;
    const run = await execute(runArgv(scratch, tools, 1, 64 * 1024 * 1024), "", 5_000, 64 * 1024, STDERR_CAP);
    if (run.exitCode !== 0 || !run.sandboxStarted) return `the sandbox cannot run programs here: ${run.stderr.trim().slice(0, 200) || `exit ${run.exitCode}`}`;
  } catch (error) {
    return `the sandbox cannot start here: ${error instanceof Error ? error.message : "probe failed"}`;
  } finally { await rm(scratch, { recursive: true, force: true }); }
  proven.add(key);
  return null;
}

// Lets callers skip every paid call on a machine that could never judge (checked before the first one).
export async function runnerAvailable(tools: Partial<typeof TOOLS> = {}) { return (await available({ ...TOOLS, ...tools })) === null; }

// `options` exists for tests: a scratch root to inspect, and tool paths to simulate a machine without the sandbox.
export async function judge(input: JudgeInput, options: { scratchRoot?: string; tools?: Partial<typeof TOOLS> } = {}): Promise<JudgeResult> {
  const tools = { ...TOOLS, ...options.tools };
  const missing = await available(tools);
  if (missing) return { status: "unavailable", reason: missing, runnerVersion: RUNNER_VERSION };
  const unavailable = (run: Run) => (proven.delete(JSON.stringify(tools)), { status: "unavailable" as const, reason: `the bwrap sandbox failed: ${run.stderr.trim().slice(0, 200)}`, runnerVersion: RUNNER_VERSION });
  if (input.language !== "cpp17") throw new Error("Only C++17 solutions are judged");
  if (!input.source.trim() || Buffer.byteLength(input.source) > SOURCE_CAP) throw new Error("Solution source is empty or over 256 KB");
  if (!input.tests.length) throw new Error("No official tests to judge against");
  if (!Number.isInteger(input.timeLimitMs) || input.timeLimitMs < 100 || input.timeLimitMs > 15_000) throw new Error("Time limit out of range");
  if (!Number.isInteger(input.memoryLimitMb) || input.memoryLimitMb < 16 || input.memoryLimitMb > 1024) throw new Error("Memory limit out of range");

  const base = { runnerVersion: RUNNER_VERSION, sourceHash: sha256(input.source), testsHash: sha256(JSON.stringify(input.tests)),
    timeLimitMs: input.timeLimitMs, memoryLimitMb: input.memoryLimitMb, total: input.tests.length };
  // One 0700 scratch directory per judgment: writable for the compile, read-only for runs, always removed.
  const scratch = await mkdtemp(path.join(options.scratchRoot ?? tmpdir(), "cf-judge-"));
  try {
    await writeFile(path.join(scratch, "main.cpp"), input.source, { mode: 0o600 });
    const compile = await execute(compileArgv(scratch, tools), "", COMPILE_WALL_MS, DIAGNOSTICS_CAP, DIAGNOSTICS_CAP);
    if (sandboxFailed(compile)) return unavailable(compile);
    if (compile.exitCode !== 0 || !existsSync(path.join(scratch, "main"))) {
      const reason = compile.killedFor === "wall" ? "compilation exceeded 10 s\n" : "";
      return { status: "judged", ...base, verdict: "compile_error", passed: 0, failedTest: null, tests: [],
        diagnostics: (reason + compile.stderr).slice(0, DIAGNOSTICS_CAP) };
    }
    const cpuSeconds = Math.max(1, Math.ceil((2 * input.timeLimitMs) / 1000));
    const memoryBytes = input.memoryLimitMb * 1024 * 1024;
    const run = runArgv(scratch, tools, cpuSeconds, memoryBytes);
    const tests: TestOutcome[] = [];
    for (const [index, test] of input.tests.entries()) {
      const result = await execute(run, test.input, 3 * input.timeLimitMs, STDOUT_CAP, STDERR_CAP);
      if (sandboxFailed(result)) return unavailable(result);
      const verdict: TestOutcome["verdict"] = result.killedFor === "output" ? "output_limit"
        // A kill that is not ours: the kernel OOM killer (SIGKILL, before the CPU limit could be
        // reached) or systemd stopping the scope after an OOM (SIGTERM, exit 143).
        : result.killedFor === null && (result.exitCode === 143 || (result.exitCode === 137 && result.wallMs < cpuSeconds * 1000)) ? "memory_limit"
        : result.killedFor === "wall" || result.exitCode === 137 || result.exitCode === 152 ? "time_limit"
        : /bad_alloc|Cannot allocate memory/.test(result.stderr) ? "memory_limit"
        : result.exitCode !== 0 ? "runtime_error"
        : sameOutput(result.stdout, test.output) ? "accepted" : "wrong_answer";
      tests.push({ index, verdict, wallMs: result.wallMs, exitCode: result.exitCode });
      if (verdict !== "accepted") return { status: "judged", ...base, verdict, passed: index, failedTest: index, tests, diagnostics: null };
    }
    return { status: "judged", ...base, verdict: "accepted", passed: input.tests.length, failedTest: null, tests, diagnostics: null };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
