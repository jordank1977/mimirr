import fs from "node:fs";
import path from "node:path";

const EVENT = process.argv[2] || "PreToolUse";

function emit(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

let raw = "";
try {
  raw = fs.readFileSync(0, "utf8");
} catch {
  emit(EVENT === "PostToolUse" ? {} : { decision: "allow" });
}

let payload = {};
try {
  payload = JSON.parse(raw || "{}");
} catch {
  emit(EVENT === "PostToolUse" ? {} : { decision: "allow" });
}

const toolName = payload?.toolCall?.name || "";
const args = payload?.toolCall?.args || {};
const repoRoot = (payload?.workspacePaths?.[0] || payload?.cwd || process.cwd()).replace(/\\/g, "/");

if (EVENT === "PostToolUse") {
  try {
    const logDir = path.join(repoRoot, ".agents-dev");
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, "post-tool-smoke.log"), `${new Date().toISOString()} ${toolName}\n`, "utf8");
  } catch {}
  emit({});
}

function norm(p) {
  return String(p || "").replace(/\\/g, "/");
}

function relPath(p) {
  const n = norm(p);
  const r = repoRoot.endsWith("/") ? repoRoot : repoRoot + "/";
  if (n.toLowerCase().startsWith(r.toLowerCase())) return n.slice(r.length);
  return n;
}

const targetPath = norm(args.Path || "");
const rel = relPath(targetPath);


const secretFileRe = /(?:^|\/)(\.env(?!\.example\b)[^\/]*|\.credentials|client_secret\.json|token\.json|[^\/]+\.(?:sqlite3?|db|key|pem))$/i;
if ((toolName === "read_file" || toolName === "write_file" || toolName === "edit_file") && secretFileRe.test(rel)) {
  emit({ decision: "deny", reason: `Blocked access to secret or database file: ${rel}` });
}
if (toolName === "run_command") {
  const cmd = String(args.CommandLine || "");
  if (/(?:cat|type|Get-Content|head|tail|more)\s+[^\n]*(?:\.env(?!\.example\b)|\.credentials|client_secret\.json|token\.json)/i.test(cmd)) {
    emit({ decision: "deny", reason: "Blocked shell command reading secret file." });
  }
}













if (toolName === "run_command") {
  const cmd = String(args.CommandLine || "");
  const patterns = ["drizzle-kit\\s+(?:migrate|push)","db:reset-admin","\\b(?:DROP\\s+TABLE|TRUNCATE\\s+TABLE)\\b"].map((s) => new RegExp(s, "i"));
  if (patterns.some((re) => re.test(cmd))) {
    emit({ decision: "force_ask", reason: "Command matches workspace guarded operation policy." });
  }
}


emit({ decision: "allow" });
