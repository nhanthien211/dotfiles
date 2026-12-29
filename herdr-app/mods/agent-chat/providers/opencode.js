// The OpenCode provider for Timeline: local OpenCode TUI sessions, read through OpenCode's
// session list/export CLI, with the same conversation timeline and terminal controls.
import { isOpencode } from "./opencode/proc.js";
import { findSession, Log } from "./opencode/reader.js";
import { buildTimeline, modelLabel, askQuestions, askAnswers } from "./opencode/parse.js";
import * as send from "./opencode/send.js";
import * as catalog from "./opencode/catalog.js";
import * as usage from "./opencode/usage.js";
import * as screen from "./opencode/live.js";

export const opencode = {
  id: "opencode",
  name: "OpenCode",
  icon: { src: "icons/opencode.svg", tint: true },
  color: null,
  owns: isOpencode,

  findSession,
  Log,
  buildTimeline,
  askQuestions,
  askAnswers,
  modelLabel,

  screen: {
    parseDialog: screen.parseDialog,
    dialogOn: screen.dialogOn,
    background: screen.background,
    backgroundActivity: screen.backgroundActivity,
    spinner: screen.spinner,
    statusLine: screen.statusLine,
    dialogKind: screen.dialogKind,
    promptBody: screen.promptBody,
    optionLabel: screen.optionLabel,
  },

  send,

  commands: {
    scan: catalog.scan,
    fallback: catalog.fallback,
    withFound: catalog.withFound,
    opensInTerminal: catalog.opensInTerminal,
  },

  usage,
};
