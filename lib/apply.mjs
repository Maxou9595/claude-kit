#!/usr/bin/env node
// claude-kit: applies the shared Claude Code setup to this machine.
//
//   node apply.mjs --install --prenom=Name   full setup: CLAUDE.md block, settings, hooks,
//                                           MCP servers, plugins, VS Code, Chrome launcher
//   node apply.mjs --sync                    SessionStart hook: pulls the kit repo (throttled)
//                                           and re-applies whatever changed
//
// Extra flags: --skip-cli (files only, no claude/code/gh calls), --quiet.
// The kit owns: the block between the claude-kit markers in CLAUDE.md, the keys listed in
// kit/settings.json, hooks carrying --kit-hook, the MCP servers in kit/mcp.json and the
// plugins in kit/plugins.json. Everything else the user configured is left untouched.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const IS_WIN = process.platform === "win32";
const IS_MAC = process.platform === "darwin";
const HOME = os.homedir();
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, ".claude");
const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL_CONF = path.join(CLAUDE_DIR, "kit.local.json");
const SETTINGS = path.join(CLAUDE_DIR, "settings.json");
const CLAUDE_MD = path.join(CLAUDE_DIR, "CLAUDE.md");
const MD_BEGIN = "<!-- claude-kit:start — géré par ~/.claude/kit, ne rien modifier entre ces balises -->";
const MD_END = "<!-- claude-kit:end -->";
const HOOK_MARK = "--kit-hook";
const PULL_EVERY_MS = 30 * 60 * 1000;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit === undefined ? undefined : hit.slice(name.length + 3);
};
const QUIET = flag("quiet") || flag("sync");
const SKIP_CLI = flag("skip-cli");
const problems = [];

const say = (msg) => {
  if (!QUIET) console.log(msg);
};
const fwd = (p) => p.replace(/\\/g, "/");

// ---------- helpers ----------

function run(cmd, cmdArgs, { input, timeout = 120000, cwd, env } = {}) {
  // .cmd/.bat shims (npx, code, gh on some installs) need a shell on Windows.
  // The command line is built here (args never contain quotes) so Node does not warn
  // about unescaped shell arguments (DEP0190).
  const needsShell = IS_WIN && !/\.exe$/i.test(cmd);
  const q = (s) => (/[\s&()^|<>]/.test(s) ? `"${s}"` : s);
  const line = needsShell ? [cmd, ...cmdArgs].map(q).join(" ") : cmd;
  const res = spawnSync(line, needsShell ? [] : cmdArgs, {
    input,
    timeout,
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    shell: needsShell,
    windowsHide: true,
  });
  return {
    ok: res.status === 0 && !res.error,
    out: (res.stdout || "").trim(),
    err: ((res.stderr || "") + (res.error ? String(res.error) : "")).trim(),
  };
}

function which(name) {
  const res = run(IS_WIN ? "where" : "which", [name]);
  if (!res.ok) return null;
  const lines = res.out.split(/\r?\n/).filter(Boolean);
  if (IS_WIN) return lines.find((l) => /\.(exe|cmd)$/i.test(l)) || lines[0] || null;
  return lines[0] || null;
}

function stripJsonc(text) {
  // Removes // and /* */ comments and trailing commas, leaving strings intact.
  let out = "";
  let inStr = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const n = text[i + 1];
    if (inStr) {
      out += c;
      if (c === "\\") {
        out += n ?? "";
        i += 1;
      } else if (c === '"') inStr = false;
    } else if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
    } else if (c === "/" && n === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  if (!raw.trim()) return fallback;
  return JSON.parse(stripJsonc(raw));
}

function backupOnce(file) {
  const bak = `${file}.bak-claude-kit`;
  if (fs.existsSync(file) && !fs.existsSync(bak)) fs.copyFileSync(file, bak);
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  backupOnce(file);
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function deepMerge(target, src) {
  for (const [k, v] of Object.entries(src)) {
    if (k.startsWith("_")) continue;
    if (isPlainObject(v) && isPlainObject(target[k])) deepMerge(target[k], v);
    else target[k] = isPlainObject(v) ? deepMerge({}, v) : v;
  }
  return target;
}

function hashOf(...parts) {
  const h = crypto.createHash("sha256");
  for (const p of parts) h.update(String(p));
  return h.digest("hex").slice(0, 16);
}

function kitFilesHash() {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  for (const d of ["kit", "lib", "scripts"]) {
    const full = path.join(KIT_DIR, d);
    if (fs.existsSync(full)) walk(full);
  }
  files.sort();
  return hashOf(...files.map((f) => fwd(path.relative(KIT_DIR, f)) + "\0" + fs.readFileSync(f, "utf8")));
}

const kitFile = (...p) => path.join(KIT_DIR, ...p);

// ---------- steps ----------

function applyClaudeMd(prenom) {
  const tpl = fs.readFileSync(kitFile("kit", "CLAUDE.md"), "utf8").replace(/\{\{PRENOM\}\}/g, prenom);
  const block = `${MD_BEGIN}\n${tpl.trim()}\n${MD_END}`;
  const existing = fs.existsSync(CLAUDE_MD) ? fs.readFileSync(CLAUDE_MD, "utf8") : "";
  let next;
  const start = existing.indexOf("<!-- claude-kit:start");
  const end = existing.indexOf(MD_END);
  if (start !== -1 && end > start) {
    next = existing.slice(0, start) + block + existing.slice(end + MD_END.length);
  } else {
    next = existing.trim() ? `${block}\n\n${existing.trimStart()}` : `${block}\n`;
  }
  if (next !== existing) {
    fs.mkdirSync(CLAUDE_DIR, { recursive: true });
    backupOnce(CLAUDE_MD);
    fs.writeFileSync(CLAUDE_MD, next, "utf8");
  }
  say("  ✔ CLAUDE.md (règles de travail)");
}

function kitHooks() {
  // Prefer the PATH entry (stable across Node upgrades, e.g. /opt/homebrew/bin/node) over
  // process.execPath, which can point into a versioned install directory.
  const node = `"${fwd(which("node") || process.execPath)}"`;
  const script = (...p) => `"${fwd(kitFile(...p))}"`;
  const cmd = (command, extra) => ({ hooks: [{ type: "command", command, ...extra }] });
  return {
    SessionStart: cmd(`${node} ${script("lib", "apply.mjs")} --sync ${HOOK_MARK}`, {
      timeout: 120,
      statusMessage: "Kit Claude : vérification des mises à jour",
    }),
    UserPromptSubmit: cmd(`${node} ${script("scripts", "verify_guard.mjs")} prompt ${HOOK_MARK}`, {
      timeout: 10,
    }),
    Stop: cmd(`${node} ${script("scripts", "verify_guard.mjs")} stop ${HOOK_MARK}`, { timeout: 15 }),
  };
}

function applySettings() {
  const settings = readJson(SETTINGS, {});
  deepMerge(settings, readJson(kitFile("kit", "settings.json"), {}));

  // Plugins: declared here too, so Claude Code offers to install any the CLI step missed.
  const plugins = readJson(kitFile("kit", "plugins.json"), { marketplaces: [], plugins: [] });
  settings.enabledPlugins = settings.enabledPlugins || {};
  for (const id of plugins.plugins) settings.enabledPlugins[id] = true;
  settings.extraKnownMarketplaces = settings.extraKnownMarketplaces || {};
  for (const m of plugins.marketplaces) {
    if (m.name === "claude-plugins-official") continue;
    settings.extraKnownMarketplaces[m.name] = { source: { source: "github", repo: m.source } };
  }

  // Hooks: drop our previous entries, keep the user's own, add ours.
  settings.hooks = settings.hooks || {};
  for (const [event, entry] of Object.entries(kitHooks())) {
    const kept = (settings.hooks[event] || []).filter(
      (g) => !(g.hooks || []).some((h) => String(h.command || "").includes(HOOK_MARK))
    );
    settings.hooks[event] = [...kept, entry];
  }
  writeJson(SETTINGS, settings);
  say("  ✔ settings.json (modèle, français, bypass, hooks)");
}

function findClaude() {
  const local = path.join(HOME, ".local", "bin", IS_WIN ? "claude.exe" : "claude");
  if (fs.existsSync(local)) return local;
  const onPath = which("claude");
  if (onPath) return onPath;
  const extDir = path.join(HOME, ".vscode", "extensions");
  if (fs.existsSync(extDir)) {
    const exts = fs
      .readdirSync(extDir)
      .filter((d) => d.startsWith("anthropic.claude-code-"))
      .sort()
      .reverse();
    for (const d of exts) {
      const bin = path.join(extDir, d, "resources", "native-binary", IS_WIN ? "claude.exe" : "claude");
      if (fs.existsSync(bin)) return bin;
    }
  }
  return null;
}

function githubToken() {
  const gh = which("gh") || (IS_WIN ? "C:\\Program Files\\GitHub CLI\\gh.exe" : null);
  if (!gh) return "";
  const res = run(gh, ["auth", "token"]);
  return res.ok && /^gh[opsu]_|^github_pat_/.test(res.out) ? res.out : "";
}

function applyMcp(claude) {
  const { servers } = readJson(kitFile("kit", "mcp.json"), { servers: {} });
  const token = githubToken();
  for (const [name, def] of Object.entries(servers)) {
    let json = JSON.stringify(def);
    if (json.includes("{{GITHUB_TOKEN}}")) {
      if (!token) {
        problems.push(`MCP ${name} : pas connecté à GitHub (lancer « gh auth login » puis réinstaller)`);
        continue;
      }
      json = json.replace(/\{\{GITHUB_TOKEN\}\}/g, token);
    }
    run(claude, ["mcp", "remove", name, "-s", "user"]);
    // JSON as an argument, not stdin: Claude Code refuses stdin JSON inside a session,
    // and the --sync mode runs from a SessionStart hook.
    const res = run(claude, ["mcp", "add-json", name, json, "-s", "user"]);
    if (res.ok) say(`  ✔ MCP ${name}`);
    else problems.push(`MCP ${name} : ${res.err.split("\n")[0]}`);
  }
}

function applyPlugins(claude) {
  const { marketplaces, plugins } = readJson(kitFile("kit", "plugins.json"), {
    marketplaces: [],
    plugins: [],
  });
  for (const m of marketplaces) run(claude, ["plugin", "marketplace", "add", m.source], { timeout: 180000 });
  for (const id of plugins) {
    const res = run(claude, ["plugin", "install", id, "-y"], { timeout: 180000 });
    const already = /already installed/i.test(res.out + res.err);
    if (res.ok || already) say(`  ✔ plugin ${id}`);
    else problems.push(`plugin ${id} : ${(res.err || res.out).split("\n")[0]}`);
  }
}

function vscodeSettingsPath() {
  if (IS_WIN) return path.join(process.env.APPDATA || path.join(HOME, "AppData", "Roaming"), "Code", "User", "settings.json");
  if (IS_MAC) return path.join(HOME, "Library", "Application Support", "Code", "User", "settings.json");
  return path.join(HOME, ".config", "Code", "User", "settings.json");
}

function findCode() {
  const candidates = IS_WIN
    ? [path.join(process.env.LOCALAPPDATA || "", "Programs", "Microsoft VS Code", "bin", "code.cmd"),
       "C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd"]
    : ["/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"];
  return which("code") || candidates.find((c) => c && fs.existsSync(c)) || null;
}

function applyVscode() {
  const file = vscodeSettingsPath();
  let current;
  try {
    current = readJson(file, {});
  } catch {
    problems.push(`VS Code : ${file} illisible, réglages Claude à poser à la main (voir kit/vscode-settings.json)`);
    return;
  }
  const wanted = readJson(kitFile("kit", "vscode-settings.json"), {});
  if (Object.entries(wanted).some(([k, v]) => current[k] !== v)) writeJson(file, { ...current, ...wanted });
  say("  ✔ réglages VS Code (panneau Claude, bypass)");
}

function installVscodeExtension() {
  const code = findCode();
  if (!code) {
    problems.push("VS Code introuvable : installer l'extension « Claude Code » (Anthropic) à la main");
    return;
  }
  const res = run(code, ["--install-extension", "anthropic.claude-code"], { timeout: 300000 });
  if (res.ok) say("  ✔ extension VS Code Claude Code");
  else problems.push(`extension VS Code : ${res.err.split("\n")[0]}`);
}

function desktopDir() {
  if (IS_WIN) {
    const res = run("powershell.exe", ["-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"]);
    if (res.ok && res.out) return res.out;
  }
  return path.join(HOME, "Desktop");
}

function applyChromeLauncher() {
  const src = kitFile("scripts", IS_WIN ? "Chrome-MCP.bat" : "Chrome-MCP.command");
  if (!fs.existsSync(src)) return;
  const dest = path.join(desktopDir(), path.basename(src));
  fs.copyFileSync(src, dest);
  if (!IS_WIN) fs.chmodSync(dest, 0o755);
  say(`  ✔ raccourci ${path.basename(src)} sur le bureau (Chrome piloté par Claude)`);
}

// ---------- modes ----------

function loadLocal() {
  try {
    return readJson(LOCAL_CONF, {});
  } catch {
    return {};
  }
}

function saveLocal(conf) {
  fs.mkdirSync(CLAUDE_DIR, { recursive: true });
  fs.writeFileSync(LOCAL_CONF, JSON.stringify(conf, null, 2) + "\n", "utf8");
}

function cliHashes() {
  return {
    mcp: hashOf(fs.readFileSync(kitFile("kit", "mcp.json"), "utf8"), githubToken() ? "gh" : "nogh"),
    plugins: hashOf(fs.readFileSync(kitFile("kit", "plugins.json"), "utf8")),
  };
}

function install() {
  const conf = loadLocal();
  const prenom = (opt("prenom") || conf.prenom || "").trim() || "l'utilisateur";
  conf.prenom = prenom;
  saveLocal(conf);
  say(`\nApplication du kit pour ${prenom} (${KIT_DIR})`);

  // --only=claudemd,settings,vscode,chrome,mcp,plugins runs a subset (maintenance, tests).
  const only = opt("only") ? opt("only").split(",") : null;
  const want = (step) => !only || only.includes(step);

  if (want("claudemd")) applyClaudeMd(prenom);
  if (want("settings")) applySettings();
  if (!SKIP_CLI) {
    if (want("vscode")) {
      installVscodeExtension();
      applyVscode();
    }
    if (want("chrome")) applyChromeLauncher();
    if (want("mcp") || want("plugins")) {
      const claude = findClaude();
      if (!claude) {
        problems.push("Claude Code introuvable : MCP et plugins non installés (relancer l'installeur)");
      } else {
        if (want("mcp")) applyMcp(claude);
        if (want("plugins")) applyPlugins(claude);
        if (want("mcp") && want("plugins")) Object.assign(conf, cliHashes());
      }
    }
  }
  conf.appliedVersion = kitFilesHash();
  conf.installedAt = new Date().toISOString();
  saveLocal(conf);
}

function sync() {
  const conf = loadLocal();
  const isGit = fs.existsSync(path.join(KIT_DIR, ".git"));
  const now = Date.now();
  if (isGit && now - (conf.lastPull || 0) > PULL_EVERY_MS) {
    run("git", ["-C", KIT_DIR, "pull", "--ff-only", "--quiet"], {
      timeout: 25000,
      env: { GIT_TERMINAL_PROMPT: "0" },
    });
    conf.lastPull = now;
  }
  const version = kitFilesHash();
  if (version !== conf.appliedVersion) {
    const prenom = conf.prenom || "l'utilisateur";
    applyClaudeMd(prenom);
    applySettings();
    const want = cliHashes();
    const claude = want.mcp !== conf.mcp || want.plugins !== conf.plugins ? findClaude() : null;
    if (claude) {
      if (want.mcp !== conf.mcp) applyMcp(claude);
      if (want.plugins !== conf.plugins) applyPlugins(claude);
      Object.assign(conf, want);
    }
    conf.appliedVersion = version;
    const subject = isGit ? run("git", ["-C", KIT_DIR, "log", "-1", "--format=%s"]).out : "";
    // SessionStart stdout is added to Claude's context.
    console.log(
      `Kit Claude mis à jour${subject ? ` (« ${subject} »)` : ""} : CLAUDE.md et réglages réappliqués. ` +
        "Les nouveaux réglages s'appliquent pleinement à la prochaine session."
    );
  }
  saveLocal(conf);
}

try {
  if (flag("install")) {
    install();
    if (problems.length) {
      console.log("\nÀ reprendre :");
      for (const p of problems) console.log(`  ✘ ${p}`);
    } else {
      say("\nTout est installé.");
    }
  } else if (flag("sync")) {
    sync();
  } else {
    console.log("Usage : node apply.mjs --install --prenom=Prénom | --sync");
  }
} catch (err) {
  // In sync mode, never break the session start.
  if (flag("sync")) process.exit(0);
  console.error(`Erreur : ${err.message}`);
  process.exit(1);
}
