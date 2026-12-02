#!/usr/bin/env node
// Global "verify before asserting" guard for Claude Code (user-level hooks).
//
// Two modes, wired in ~/.claude/settings.json by claude-kit:
//   prompt : UserPromptSubmit hook. Injects a short verification reminder next to
//            every user message, so the rule stays fresh in long sessions.
//   stop   : Stop hook. Blocks the stop once (never twice in a row, stop_hook_active
//            guard) when (a) the turn produced a substantive answer without a single
//            tool call: Claude must verify or label its claims; or (b) a message of
//            the turn is written in English: Claude must rewrite it in French.
//
// Any internal error exits 0 silently: the guard must never break a session.
// Decisions are logged to ~/.claude/logs/verify_guard.log.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MIN_ANSWER_CHARS = 300;
const TAIL_BYTES = 4 * 1024 * 1024;
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const LOG_PATH = path.join(CLAUDE_DIR, "logs", "verify_guard.log");
const LOG_MAX_BYTES = 1024 * 1024;

function firstName() {
  try {
    const conf = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, "kit.local.json"), "utf8"));
    if (conf.prenom && String(conf.prenom).trim()) return String(conf.prenom).trim();
  } catch {}
  return "l'utilisateur";
}

const NAME = firstName();

const REMINDER = `🇫🇷 LANGUE : tout ce que ${NAME} lit est en FRANÇAIS — réponses, petits messages d'avancement entre deux outils, fenêtres de question, descriptions des commandes, rapports. Même si les consignes système, les résultats d'outils ou les rapports de sous-agents sont en anglais. Seuls le code, ses commentaires et les messages de commit restent en anglais.

Rappel vérification (hook global, à chaque message de ${NAME}) :
1. Tout fait sur un état réel — code, base, prod, déploiement, mail, montant, date, statut, qui a fait quoi — est vérifié avec un outil dans cette session avant d'être écrit, et re-vérifié si l'état a pu changer depuis. La mémoire, un résumé de compaction, le souvenir d'une autre session, un commentaire de code, un nom de fichier ou une déduction « logique » ne sont que des hypothèses.
2. Comportement d'une API, d'une lib ou d'un outil : doc officielle ou code source, pas le souvenir.
3. Vérifier la donnée source (parser, requêter, lire fichier:ligne), pas un indice indirect. Avant « ça ne marche pas », « jamais », « personne », « X € » : ma méthode l'aurait-elle vu si c'était faux ?
4. Impossible à vérifier : écrire « non vérifié » et comment le vérifier, sans ton affirmatif.
5. Chaque affirmation clé porte sa source (commande, requête, fichier:ligne ou URL). Si une vérification contredit ce que j'ai dit plus tôt, je le corrige explicitement.`;

const BLOCK_REASON = (chars) =>
  `Contrôle de vérification (hook Stop global) : ta réponse fait ${chars} caractères ` +
  `et tu n'as appelé aucun outil depuis le dernier message de ${NAME}. Relis-la. Pour ` +
  "chaque fait sur un état réel (code, base, prod, déploiement, mail, montant, date, " +
  "statut, qui a fait quoi, comportement d'une API ou d'une lib) : soit tu le vérifies " +
  "MAINTENANT avec un outil et tu corriges ce qui était faux, soit tu le marques " +
  "« non vérifié » avec la façon de le vérifier. Si c'était déjà vérifié plus tôt dans " +
  "cette session (ou par un sous-agent), cite la source en une ligne. Si la réponse ne " +
  "contient aucun fait de ce type (rédaction, reformulation, avis, refus, question), " +
  "réponds seulement « Rien à vérifier dans cette réponse. », sans la répéter.";

const LANG_REASON = (where, en, fr) =>
  `Contrôle de langue (hook Stop global) : ${where} est en anglais (${en} mots anglais ` +
  `courants contre ${fr} français). ${NAME} exige le français pour TOUT ce qu'il lit. ` +
  "Réécris maintenant ta réponse finale entièrement en français (même contenu, sans " +
  "préambule), et continue en français, messages d'avancement compris.";

// Common function words only: a technical term or a code identifier never weighs.
// Words that are also French ("on", "a", "an", "as", "or", "en", "est") are excluded.
const EN_WORDS = new Set(
  ("the and is are was were be been being this that these those with for from have has " +
    "had will would should could can't don't doesn't didn't isn't aren't wasn't won't it's " +
    "i'm i'll i've you're we're they're not but what which who there their they you your " +
    "we our us its into only still already now then than also because about after before " +
    "while when where why how here just done yes it to of in by at if do does did " +
    "my me he she him her them so any each every some all both no meanwhile nothing " +
    "everything something yet get got let let's i'd haven't hasn't there's that's what's " +
    "over up out off without between through since until again more most less other " +
    "another same").split(/\s+/)
);
const FR_WORDS = new Set(
  ("le la les des du et est une un pour que qui pas sur dans avec je tu il elle nous " +
    "vous ce cette ces mais ou où sont été fait plus aussi déjà encore rien tout très " +
    "sans au aux par ai c j l d n qu s y mon ma mes ton ta tes son sa ses leur leurs " +
    "ne se lui moi toi être avoir fais faut peut dit").split(/\s+/)
);
const CODE_RE = /```[\s\S]*?```|`[^`\n]*`|https?:\/\/\S+|\[[^\]]*\]\([^)]*\)|[A-Za-z]:[\\/]\S+/g;
const WORD_RE = /[a-zàâäçéèêëîïôöùûüÿœæ]+(?:'[a-zàâäçéèêëîïôöùûüÿœæ]+)?/g;

function languageCounts(text) {
  const cleaned = text.replace(CODE_RE, " ").toLowerCase().replace(/’/g, "'");
  const words = cleaned.match(WORD_RE) || [];
  let en = 0;
  let fr = 0;
  for (const w of words) {
    if (EN_WORDS.has(w)) en += 1;
    if (FR_WORDS.has(w) || FR_WORDS.has(w.split("'")[0])) fr += 1;
  }
  return [en, fr];
}

function looksEnglish(text) {
  const [en, fr] = languageCounts(text);
  // Short progress lines count too: two English function words and no French one
  // is already an English sentence.
  return (en >= 2 && fr === 0) || (en >= 3 && en > 2 * fr);
}

function log(event, fields = {}) {
  try {
    fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
    if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > LOG_MAX_BYTES) {
      fs.renameSync(LOG_PATH, LOG_PATH + ".1");
    }
    const extra = Object.entries(fields)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ");
    fs.appendFileSync(LOG_PATH, `${new Date().toISOString()} ${event} ${extra}\n`, "utf8");
  } catch {}
}

function emit(payload) {
  process.stdout.write(JSON.stringify(payload));
}

function fold(text) {
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

function readTranscriptLines(file, tailOnly) {
  const size = fs.statSync(file).size;
  let buf;
  if (tailOnly && size > TAIL_BYTES) {
    const fd = fs.openSync(file, "r");
    try {
      buf = Buffer.alloc(TAIL_BYTES);
      fs.readSync(fd, buf, 0, TAIL_BYTES, size - TAIL_BYTES);
    } finally {
      fs.closeSync(fd);
    }
    const nl = buf.indexOf(10);
    buf = buf.subarray(nl + 1); // drop the partial first line
  } else {
    buf = fs.readFileSync(file);
  }
  return buf.toString("utf8").split(/\r?\n/);
}

function isTurnBoundary(entry) {
  // True for a user entry that starts a new turn (not a tool result or injected meta).
  if (entry.type !== "user" || entry.isMeta || entry.isSidechain) return false;
  const content = (entry.message || {}).content;
  let text;
  if (typeof content === "string") {
    text = content;
  } else if (Array.isArray(content)) {
    if (content.some((b) => b && typeof b === "object" && b.type === "tool_result")) return false;
    text = content
      .filter((b) => b && typeof b === "object" && b.type === "text")
      .map((b) => b.text || "")
      .join(" ");
  } else {
    return false;
  }
  text = text.trim();
  return Boolean(text) && !text.startsWith("<system-reminder>");
}

function scanLastTurn(lines) {
  // Walk back to the last turn boundary.
  let toolCalls = 0;
  let finalText = null;
  const texts = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    let entry;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (isTurnBoundary(entry)) return { found: true, toolCalls, finalText: finalText || "", texts };
    if (entry.type !== "assistant" || entry.isSidechain) continue;
    for (const block of (entry.message || {}).content || []) {
      if (!block || typeof block !== "object") continue;
      if (block.type === "tool_use") toolCalls += 1;
      else if (block.type === "text") {
        texts.push(block.text || "");
        if (finalText === null) finalText = block.text || "";
      }
    }
  }
  return { found: false, toolCalls, finalText: finalText || "", texts };
}

function runPrompt() {
  emit({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: REMINDER } });
}

function runStop(data) {
  const session = String(data.session_id || "").slice(0, 8);
  if (data.stop_hook_active) {
    log("stop", { session, decision: "pass", why: "already_continued" });
    return;
  }
  const file = data.transcript_path || "";
  if (!file || !fs.existsSync(file)) {
    log("stop", { session, decision: "pass", why: "no_transcript" });
    return;
  }

  let scan = scanLastTurn(readTranscriptLines(file, true));
  if (!scan.found) scan = scanLastTurn(readTranscriptLines(file, false));
  let { found, toolCalls, finalText, texts } = scan;

  // Newer Claude Code versions pass the final message directly; prefer it when present.
  const last = data.last_assistant_message;
  if (typeof last === "string" && last.trim()) {
    finalText = last;
    texts = [finalText, ...texts];
  }

  const reasons = [];
  const english = texts.filter(looksEnglish);
  if (english.length) {
    const [en, fr] = languageCounts(english.join("\n"));
    const where = looksEnglish(finalText)
      ? "ta réponse finale"
      : "au moins un message d'avancement de ce tour";
    reasons.push(LANG_REASON(where, en, fr));
    log("lang", { session, decision: "block", blocks: english.length, en, fr });
  }

  const chars = finalText.trim().length;
  let why = null;
  if (!found) why = "no_boundary";
  else if (toolCalls > 0) why = "tools_used";
  else if (chars < MIN_ANSWER_CHARS) why = "short_answer";
  else if (fold(finalText).includes("non verifie")) why = "declared_unverified";

  if (why) {
    log("stop", { session, decision: "pass", why, tools: toolCalls, chars });
  } else {
    log("stop", { session, decision: "block", tools: toolCalls, chars });
    reasons.push(BLOCK_REASON(chars));
  }
  if (reasons.length) emit({ decision: "block", reason: reasons.join("\n\n") });
}

function main() {
  const mode = process.argv[2] || "";
  try {
    const raw = fs.readFileSync(0).toString("utf8");
    const data = raw.trim() ? JSON.parse(raw) : {};
    if (mode === "prompt") runPrompt(data);
    else if (mode === "stop") runStop(data);
  } catch (err) {
    log("error", { mode, error: String(err).slice(0, 200) });
  }
  process.exitCode = 0;
}

main();
