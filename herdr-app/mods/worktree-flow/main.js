// Worktree flow: a walkthrough New worktree for single repos and monorepos,
// with optional sparse-checkout and per-stack sharing from the main checkout.
// Opened from the tmux prefix (Ctrl+Space, then w) or with
// `herdr-app do mod.open --name worktree-flow`. Steps that don't apply (scope,
// folders, sharing) are skipped, so a plain repo goes repo → name → shape →
// review.
//
// Stack-specific rules live in profiles: `items` says what to share, and the
// optional `scope` ({ label, modules, needs }) teaches the folder step which
// modules are tickable and which folders a selection still depends on. This
// file only calls those hooks, so a new stack needs no change here.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, focused, home, checking, pickFolder } from "herdr";
import * as flow from "./lib/flow.js";
import * as share from "./lib/share.js";
import { profiles } from "./profiles/index.js";
import generic from "./profiles/generic.js";

const SHARE_ORDER = ["link", "copy", "skip"];

export default class WorktreeFlow extends View {
  init(_props, cx) {
    this.step = "repo";
    this.loading = true;
    this.busy = false;
    this.error = "";
    this.repo = null;
    this.detected = null;
    this.mono = null;
    this.scope = "all";
    this.folders = [];
    this.rowAt = 0;
    this.modules = [];
    this.needs = [];
    this.autoAdded = [];
    this.needToken = 0;
    this.shareAt = 0;
    this.items = [];
    this.rawItems = [];
    this.choice = {};
    this.root = null;
    this.branch = "";
    this.base = "";
    this.spaceName = "";
    this.folder = null;
    this.files = [];
    this.dirs = [];
    this.tree = [];
    this.pkg = null;
    this.profileTitle = "";
    this.scopeOf = null;
    this.refs = { local: [], remote: [], tags: [] };
    this.editingField = null;
    this.at = -1;

    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "branch name, e.g. feature/login" });
    this.baseInput = InputState.new({ placeholder: "HEAD (default) — a branch, tag or commit" });
    this.spaceInput = InputState.new({ placeholder: "space name shown in Herdr" });
    this.input.on("change", (_e, cx) => {
      // A space name still equal to the old worktree name is a default, so let
      // a changed branch re-derive it; a custom name is kept.
      if (this.spaceName === this.branch) this.spaceName = "";
      this.branch = this.input.value();
      this.error = "";
      this.at = -1;
      this.resetFolders();
      cx.notify();
    });
    this.baseInput.on("change", (_e, cx) => {
      this.base = this.baseInput.value();
      this.at = -1;
      this.resetFolders();
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit("branch", cx));
    this.baseInput.on("submit", (_e, cx) => this.commit("base", cx));
    this.input.on("focus", (_e, cx) => {
      this.editingField = "branch";
      this.at = -1;
      cx.notify();
    });
    this.baseInput.on("focus", (_e, cx) => {
      this.editingField = "base";
      this.at = -1;
      cx.notify();
    });
    this.input.on("blur", (_e, cx) => {
      if (this.editingField === "branch") this.editingField = null;
      cx.notify();
    });
    this.baseInput.on("blur", (_e, cx) => {
      if (this.editingField === "base") this.editingField = null;
      cx.notify();
    });
    this.spaceInput.on("change", (_e, cx) => {
      this.spaceName = this.spaceInput.value();
      this.error = "";
      cx.notify();
    });
    this.spaceInput.on("submit", (_e, cx) => this.next(cx));
    // Selecting on focus means the first typed character replaces the prefill
    // even when the field is clicked rather than reached with the keyboard.
    this.spaceInput.on("focus", (_e, _cx) => {
      this.spaceInput.set_selected_range({ start: 0, end: this.spaceInput.value().length });
    });

    this.handle.focus();
    // Tab belongs to the dialog: a context binding beats GPUI's focus traversal
    // (so the root and buttons never join the cycle) and the Input's own Tab.
    cx.bind_keys([
      { keystroke: "tab", action: "worktree-flow.tab", context: "WorktreeFlow" },
      { keystroke: "shift-tab", action: "worktree-flow.shift-tab", context: "WorktreeFlow" },
    ]);
    // `herdr-app check` runs init for real: no exec while it does.
    if (checking()) this.loading = false;
    else cx.spawn(async (cx) => this.load(cx));
  }

  close() {
    closeOverlay(props().overlay);
  }

  // Starts work that outlives the host call (an event handler), on a context
  // that is valid across awaits. The cx given to a handler is only good for
  // that call; keeping it in a closure is what produced "cx is not a function".
  start(cx, work) {
    cx.spawn(async (acx) => {
      try {
        await work(acx);
      } catch (error) {
        this.error = String(error?.message ?? error);
        acx.notify();
      }
    });
  }

  startFolder() {
    return focused()?.cwd ?? spaces().find((s) => s.active)?.folder ?? home();
  }

  async load(cx) {
    this.loading = true;
    this.error = "";
    try {
    if (!this.root) {
      try {
        this.root = await flow.worktreesRoot(home());
      } catch (error) {
        this.error = String(error?.message ?? error);
      }
    }
    if (!this.folder) this.folder = this.startFolder();
    try {
      await this.locate();
      await this.loadItems();
    } catch (error) {
      this.error = String(error?.message ?? error);
    }
    } finally {
      this.loading = false;
    }
    this.focusStep(cx);
    cx.notify();
  }

  async locate() {
    this.repo = await flow.repoOf(this.folder);
    this.folders = [];
    this.rowAt = 0;
    this.modules = [];
    this.needs = [];
    this.autoAdded = [];
    if (!this.repo) {
      this.detected = null;
      this.files = [];
      this.dirs = [];
      this.tree = [];
      this.pkg = null;
      this.mono = null;
      return;
    }
    const { files, dirs } = await flow.entries(this.repo.top, "HEAD");
    this.files = files;
    this.dirs = dirs;
    const all = await flow.git(this.repo.top, ["ls-tree", "-r", "--name-only", "HEAD"]);
    this.tree = all.ok ? all.out.split("\n").filter(Boolean) : [];
    this.pkg = null;
    if (files.includes("package.json")) {
      const raw = await flow.git(this.repo.top, ["show", "HEAD:package.json"]);
      try {
        if (raw.ok) this.pkg = JSON.parse(raw.out);
      } catch {}
    }
    this.detected = await flow.detectMono(this.repo.top, files, dirs, this.tree);
    this.mono = this.detected.mono;
    try {
      this.refs = await flow.refs(this.repo.top);
    } catch {
      this.refs = { local: [], remote: [], tags: [] };
    }
  }
  async loadItems() {
    if (!this.repo) {
      this.items = [];
      this.rawItems = [];
      this.profileTitle = "";
      this.scopeOf = null;
      return;
    }
    const facts = { files: this.files, dirs: this.dirs, tree: this.tree, pkg: this.pkg };
    const matched = profiles.filter((p) => p.match(facts));
    const chosen = matched[0] ?? generic;
    this.profileTitle = chosen.title;
    this.chosenProfile = chosen;
    this.scopeOf = chosen.scope ?? null;
    this.rawItems = [...chosen.items, ...generic.items];
    this.items = await share.resolve(this.rawItems, this.repo.main, null);
  }

  choose(cx) {
    this.start(cx, async (acx) => {
      const folder = await pickFolder({ prompt: "Use this repository" });
      if (!folder) return;
      this.folder = folder;
      this.repo = null;
      this.items = [];
      this.rawItems = [];
      this.mono = null;
      this.detected = null;
      this.modules = [];
      this.needs = [];
      this.autoAdded = [];
      this.spaceName = "";
      await this.load(acx);
    });
  }

  // The steps that apply right now.
  steps() {
    const list = ["repo", "name", "shape"];
    if (this.mono) {
      list.push("scope");
      if (this.scope === "some") list.push("folders");
    }
    if (this.shareAvailable()) list.push("share");
    list.push("review");
    return list;
  }

  index() {
    return Math.max(0, this.steps().indexOf(this.step));
  }

  dest() {
    const branch = this.branch.trim();
    if (!this.repo || !this.root || !branch) return null;
    return `${this.root}/${this.repo.name}/${flow.slug(branch)}`;
  }

  // Ref suggestions for a field, filtered as you type: existing local branches
  // for Branch, plus remote branches and tags for From.
  suggestions(field) {
    const text = (field === "branch" ? this.input : this.baseInput).value().trim().toLowerCase();
    const pool =
      field === "branch"
        ? this.refs.local.map((r) => ({ ...r, kind: "" }))
        : [
            { name: "HEAD", when: "current", kind: "" },
            ...this.refs.local.map((r) => ({ ...r, kind: "local" })),
            ...this.refs.remote.map((r) => ({ ...r, kind: "remote" })),
            ...this.refs.tags.map((r) => ({ ...r, kind: "tag" })),
          ];
    return pool.filter((r) => !text || r.name.toLowerCase().includes(text)).slice(0, 6);
  }

  closeDropdown(cx) {
    this.editingField = null;
    this.at = -1;
    this.handle.focus();
    cx.notify();
  }

  applySuggestion(field, item, cx) {
    const input = field === "branch" ? this.input : this.baseInput;
    input.set_value(item.name);
    this.at = -1;
    this.editingField = null;
    if (field === "branch") return this.next(cx);
    this.baseInput.focus();
    cx.notify();
  }

  // Enter in a field: take the highlighted suggestion, else continue.
  commit(field, cx) {
    if (this.editingField === field && this.at >= 0) {
      const item = this.suggestions(field)[this.at];
      if (item) return this.applySuggestion(field, item, cx);
    }
    this.next(cx);
  }

  show(message, cx) {
    this.error = message;
    if (cx) cx.notify();
  }

  focusStep(cx) {
    if (this.step === "name") {
      this.handle.focus();
      // Select the prefilled worktree name, so typing replaces it and Enter
      // takes the default. Two tries: the dialog may still be settling.
      const focus = (select) => {
        this.spaceInput.focus();
        if (select) this.spaceInput.set_selected_range({ start: 0, end: this.spaceInput.value().length });
      };
      cx.timer.after(60, () => focus(true));
      cx.timer.after(600, () => focus(false));
    } else if (this.step === "repo") {
      this.handle.focus();
      cx.timer.after(60, () => this.input.focus());
      // The dialog can still be settling; a second try makes the field (and its
      // suggestions) reliably take the keyboard.
      cx.timer.after(600, () => this.input.focus());
    } else {
      this.handle.focus();
    }
  }

  // The space starts named after the worktree the user just described; typing
  // over the selected value replaces it.
  prefillSpaceName() {
    if (!this.spaceName) this.spaceName = this.branch.trim();
    this.spaceInput.set_value(this.spaceName);
  }

  async enter(step, cx) {
    this.error = "";
    this.editingField = null;
    this.at = -1;
    try {
      if (step === "name") this.prefillSpaceName();
      if (step === "folders") {
        if (!this.folders.length) await this.loadFolders();
        else await this.refreshNeeds(cx);
      }
      if (step === "share") {
        await this.prepareShare();
        if (!this.items.length) step = "review";
      }
    } catch (error) {
      this.show(String(error?.message ?? error), cx);
      return;
    }
    this.step = step;
    this.focusStep(cx);
    cx.notify();
  }

  next(cx) {
    if (this.loading || this.busy) return;
    this.start(cx, (acx) => this.advance(acx));
  }

  async advance(cx) {
    if (this.step === "repo") {
      if (!this.repo) return this.show("Choose the repository folder first.", cx);
      if (!this.branch.trim()) return this.show("Type a branch name.", cx);
    }
    if (this.step === "name") {
      // Enter on the prefilled field takes the worktree name; clearing it also
      // falls back to that name rather than failing.
      this.spaceName = this.spaceName.trim() || this.branch.trim();
      this.spaceInput.set_value(this.spaceName);
    }
    if (this.step === "folders") {
      // Folders the profile says this selection needs: add them, and say so
      // in the review step rather than blocking on a broken checkout.
      if (this.needs.length) {
        for (const need of this.needs) {
          const row = this.folders.find((f) => f.path === need.path);
          if (row) row.on = true;
        }
        this.autoAdded = [...new Set([...this.autoAdded, ...this.needs.map((n) => n.path)])];
        this.syncModules();
        await this.refreshNeeds(null);
      }
      if (!this.folders.some((f) => f.on)) {
        return this.show(this.modules.length ? "Tick at least one module, or choose Everything." : "Tick at least one folder, or choose Everything.", cx);
      }
    }
    const steps = this.steps();
    const next = steps[steps.indexOf(this.step) + 1];
    if (!next) return this.create(cx);
    await this.enter(next, cx);
  }

  back(cx) {
    const steps = this.steps();
    let i = steps.indexOf(this.step) - 1;
    // Share can resolve to nothing (no items exist for this selection); Back
    // from Review must then skip it instead of bouncing back to Review.
    while (i >= 0 && steps[i] === "share" && !this.items.length) i--;
    if (i >= 0) this.start(cx, (acx) => this.enter(steps[i], acx));
  }

  resetFolders() {
    this.folders = [];
    this.modules = [];
    this.needs = [];
    this.autoAdded = [];
    this.rowAt = 0;
    this.needToken++;
  }

  // branch → the ref the new worktree will hold: the branch itself when it
  // already exists, else its base.
  async targetRef() {
    const branch = this.branch.trim();
    if (this.repo && branch && (await flow.branchExists(this.repo.main, branch))) return branch;
    return this.base.trim() || "HEAD";
  }

  // What the folder step draws: modules first, then folders no module covers.
  rows() {
    const covered = new Set(this.modules.flatMap((m) => m.folders));
    return [
      ...this.modules.map((m) => ({ kind: "module", module: m })),
      ...this.folders.filter((f) => !covered.has(f.path)).map((f) => ({ kind: "folder", folder: f })),
    ];
  }

  async loadFolders() {
    if (!this.repo) return;
    const ref = await this.targetRef();
    const { dirs } = await flow.entries(this.repo.top, ref);
    const markers = await flow.moduleDirs(this.repo.top, dirs);
    this.folders = dirs.map((path) => ({ path, on: false, module: markers.includes(path) }));
    this.rowAt = 0;
    // Every profile may contribute modules, so a mixed repo shows a .NET
    // solution beside its web and Expo apps.
    const ctx = { top: this.repo.top, ref, dirs, tree: this.tree };
    const seen = new Set();
    this.modules = [];
    for (const profile of profiles) {
      if (!profile.modules) continue;
      try {
        for (const found of await profile.modules(ctx)) {
          const folders = (found.folders ?? []).filter((path) => dirs.includes(path));
          if (!folders.length || seen.has(found.id)) continue;
          seen.add(found.id);
          this.modules.push({ ...found, folders, on: false });
        }
      } catch {}
    }
    await this.refreshNeeds(null);
  }

  // Folders the profiles say the selection still depends on (a solution's
  // projects, a csproj's ProjectReference). They are added on Continue.
  async refreshNeeds(cx) {
    const token = ++this.needToken;
    if (!this.repo || !this.folders.length) {
      this.needs = [];
      return;
    }
    const ref = await this.targetRef();
    const dirs = this.folders.map((f) => f.path);
    const selected = this.folders.filter((f) => f.on).map((f) => f.path);
    const found = new Map();
    for (const profile of profiles) {
      if (!profile.needs) continue;
      try {
        for (const need of await profile.needs({ top: this.repo.top, ref, dirs, selected, tree: this.tree })) {
          if (!found.has(need.path)) found.set(need.path, need);
        }
      } catch {}
    }
    if (token !== this.needToken) return;
    this.needs = [...found.values()];
    if (cx) cx.notify();
  }

  toggleModule(module, cx) {
    if (!module) return;
    module.on = !module.on;
    for (const path of module.folders) {
      const row = this.folders.find((f) => f.path === path);
      if (!row) continue;
      if (module.on) row.on = true;
      else if (!this.modules.some((other) => other !== module && other.on && other.folders.includes(path))) row.on = false;
    }
    this.syncModules();
    this.start(cx, (acx) => this.refreshNeeds(acx));
    cx.notify();
  }

  // A module counts as chosen while every folder it spans is chosen.
  syncModules() {
    for (const module of this.modules) {
      module.on = module.folders.every((path) => this.folders.find((f) => f.path === path)?.on);
    }
  }

  toggleFolder(folder, cx) {
    if (!folder) return;
    folder.on = !folder.on;
    this.syncModules();
    this.start(cx, (acx) => this.refreshNeeds(acx));
    cx.notify();
  }

  // Is there anything to share for this selection? Modules bring their own
  // profile's items; without module selection the repo-wide profile still
  // applies at the root.
  shareAvailable() {
    if (this.mono && this.scope === "some") {
      const selected = this.modules.filter((m) => m.on);
      if (selected.length) {
        return selected.some((m) => (profiles.find((p) => p.id === m.profile)?.items?.length ?? 0) > 0);
      }
    }
    return (this.rawItems?.length ?? 0) > 0;
  }

  // The items to share: a module's profile, resolved relative to that module's
  // folders (MediaHub.MobileApp/node_modules, …), so picking Mobile offers the
  // Expo files rather than the repo root's.
  async prepareShare() {
    if (!this.repo) return;
    const ref = await this.targetRef();
    const chosen = [];
    if (this.mono && this.scope === "some" && this.modules.some((m) => m.on)) {
      const selected = this.modules.filter((m) => m.on);
      const covered = new Set(selected.flatMap((m) => m.folders));
      const roots = [];
      for (const module of selected) {
        const profile = profiles.find((p) => p.id === module.profile);
        if (!profile?.items?.length) continue;
        for (const root of module.shareRoots ?? module.folders) roots.push({ root, items: profile.items });
      }
      // Folders ticked by hand still get the repo profile's items inside them.
      const loose = this.folders.filter((f) => f.on && !covered.has(f.path));
      if (loose.length && this.rawItems.length) {
        for (const folder of loose) roots.push({ root: folder.path, items: this.rawItems });
      }
      for (const { root, items } of roots) {
        const lock = await flow.lockState(this.repo.main, ref, root);
        for (const item of items) chosen.push({ ...item, path: `${root}/${item.path}`, lock });
      }
    } else {
      const lock = await flow.lockState(this.repo.main, ref);
      for (const item of this.rawItems) chosen.push({ ...item, lock });
    }
    this.items = (await share.resolve(chosen, this.repo.main, null)).filter(
      // The root opencode-docs is linked unconditionally after sharing.
      (item) => item.path !== "opencode-docs",
    );
    for (const item of this.items) {
      if (this.choice[item.path]) item.how = this.choice[item.path];
      else this.choice[item.path] = item.how;
    }
    this.shareAt = Math.min(this.shareAt, Math.max(0, this.items.length - 1));
  }

  cycleShare(i, cx) {
    const item = this.items[i];
    if (!item) return;
    item.how = SHARE_ORDER[(SHARE_ORDER.indexOf(item.how) + 1) % SHARE_ORDER.length];
    this.choice[item.path] = item.how;
    cx.notify();
  }

  create(cx) {
    if (this.busy) return;
    this.start(cx, (acx) => this.runCreate(acx));
  }

  async runCreate(acx) {
    const cx = acx;
    const dest = this.dest();
    if (!this.repo || !dest) return this.show("Choose a repository and a branch name first.", cx);
    const branch = this.branch.trim();
    const base = this.base.trim() || "HEAD";
    const picked = this.folders.filter((f) => f.on).map((f) => f.path);
    const sparse = this.mono && this.scope === "some" ? picked : [];
    this.busy = true;
    this.error = "";
    cx.notify();
    try {
      const valid = await flow.validBranch(this.repo.top, branch);
      if (!valid.ok) throw new Error(valid.err);
      if (await flow.exists(dest)) throw new Error(`${dest} already exists.`);
      await flow.createWorktree({ top: this.repo.top, main: this.repo.main, dest, branch, base, sparse });
      const problems = await share.apply(this.items.filter((i) => i.how !== "skip"), this.repo.main, dest);
      if (problems.length) {
        await flow.removeWorktree(this.repo.main, dest);
        throw new Error(`Sharing failed, so the checkout was removed:\n${problems.join("\n")}`);
      }
      // Last step, after checkout and sharing: the root opencode-docs is always
      // the main checkout's copy, sparse selection or not.
      try {
        await flow.linkDocs(this.repo.main, dest);
      } catch (error) {
        await flow.removeWorktree(this.repo.main, dest);
        throw new Error(`Could not link opencode-docs, so the checkout was removed:\n${error?.message ?? error}`);
      }
      this.busy = false;
      this.close();
      run("space.new", { name: this.spaceName.trim() || branch, folder: dest, machine: "" });
      return;
    } catch (error) {
      this.error = String(error?.message ?? error);
    }
    this.busy = false;
    cx.notify();
  }

  key(e, cx) {
    if (this.loading || this.busy) {
      if (e.key === "escape") this.close();
      return;
    }
    const step = this.step;

    if (step === "repo") {
      // The inputs own typing and Enter; the arrows walk the suggestions.
      if (e.key === "escape") {
        const list = this.editingField ? this.suggestions(this.editingField) : [];
        if (this.editingField && list.length) {
          this.closeDropdown(cx);
          cx.stop_propagation();
          return;
        }
        return this.close();
      }
      if ((e.key === "down" || e.key === "up") && this.editingField) {
        const list = this.suggestions(this.editingField);
        if (list.length) {
          this.at =
            this.at < 0
              ? e.key === "down"
                ? 0
                : list.length - 1
              : (this.at + (e.key === "down" ? 1 : list.length - 1)) % list.length;
          cx.notify();
          cx.stop_propagation();
        }
      }
      return;
    }

    if (e.key === "escape") return this.close();

    if (step === "shape") {
      if (e.key === "y") this.mono = true;
      else if (e.key === "n") this.mono = false;
      else if (e.key === "down" || e.key === "up") this.mono = e.key === "down";
      else if (e.key !== "enter") return;
      if (e.key === "enter") this.next(cx);
      else cx.notify();
    } else if (step === "scope") {
      if (e.key === "down" || e.key === "up" || e.key === "1" || e.key === "2") {
        const want = e.key === "1" ? "all" : e.key === "2" ? "some" : e.key === "down" ? "some" : "all";
        if (want !== this.scope) {
          this.scope = want;
          cx.notify();
        }
      } else if (e.key === "enter") this.next(cx);
      else return;
    } else if (step === "folders") {
      const rows = this.rows();
      if (e.key === "down" || e.key === "up") {
        const count = rows.length;
        if (count) {
          this.rowAt = (this.rowAt + (e.key === "down" ? 1 : count - 1)) % count;
          cx.notify();
        }
      } else if (e.key === " " || e.key === "space") {
        const row = rows[this.rowAt];
        if (row?.kind === "module") this.toggleModule(row.module, cx);
        else if (row?.kind === "folder") this.toggleFolder(row.folder, cx);
      } else if (e.key === "a") {
        this.folders.forEach((f) => (f.on = true));
        this.syncModules();
        this.start(cx, (acx) => this.refreshNeeds(acx));
      } else if (e.key === "n") {
        this.folders.forEach((f) => (f.on = false));
        this.syncModules();
        this.start(cx, (acx) => this.refreshNeeds(acx));
      } else if (e.key === "enter") this.next(cx);
      else return;
    } else if (step === "share") {
      const count = this.items.length;
      if (e.key === "down" || e.key === "up") {
        if (count) {
          this.shareAt = (this.shareAt + (e.key === "down" ? 1 : count - 1)) % count;
          cx.notify();
        }
      } else if (e.key === " " || e.key === "space") this.cycleShare(this.shareAt, cx);
      else if (e.key === "enter") this.next(cx);
      else return;
    } else if (step === "review") {
      if (e.key !== "enter") return;
      this.create(cx);
    } else return;

    cx.stop_propagation();
  }

  // ---------- rendering ----------

  section(t, text) {
    return div().text_size(11).font_semibold().text_color(t.dim).child(text);
  }

  button(t, id, label, primary, action, enabled = true) {
    return h_flex()
      .id(id)
      .h(32)
      .px(14)
      .items_center()
      .justify_center()
      .rounded(8)
      .border_1()
      .border_color(primary ? t.solid : t.input)
      .bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : enabled ? t.foreground : t.dim)
      .text_size(12.5)
      .font_medium()
      .cursor_pointer()
      .when(enabled, (el) => el.hover((s) => s.opacity(0.88)).on_click((_e, cx) => action(cx)))
      .child(label);
  }

  field(t, label, state, extra) {
    return v_flex().gap(5)
      .child(div().text_size(11).text_color(t.dim).child(label))
      .child(Input.new(state).h(36).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      .when(Boolean(extra), (el) => el.child(extra));
  }

  // Existing refs under a field, filtered by what is typed. ↑↓ highlights,
  // Enter takes one, clicking works too.
  renderSuggestions(t, field) {
    if (this.editingField !== field) return null;
    const list = this.suggestions(field);
    if (!list.length) return null;
    return v_flex()
      .id(`wt-suggest-${field}`)
      .gap(0)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      .children(
        list.map((ref, i) =>
          h_flex()
            .id(`wt-suggest-${field}-${i}`)
            .h(26)
            .px(9)
            .gap(8)
            .items_center()
            .cursor_pointer()
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => this.applySuggestion(field, ref, cx))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(ref.name))
            .when(Boolean(ref.kind) && ref.kind !== "local", (el) => el.child(div().text_size(10).text_color(t.dim).child(ref.kind)))
            .child(div().text_size(10).text_color(t.dim).child(ref.when ?? "")),
        ),
      )
  }

  // One option of a step: a full-width row, so every choice looks the same.
  option(t, id, title, detail, selected, action) {
    return h_flex()
      .id(id)
      .w_full()
      .min_h(44)
      .flex_none()
      .px(10)
      .py(6)
      .gap(10)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(selected ? t.accent : t.border)
      .bg(selected ? t.raised : t.popover)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(action)
      .child(
        selected
          ? div().size(14).flex_none().rounded(7).border_1().border_color(t.accent).bg(t.popover)
              .flex().items_center().justify_center().child(div().size(6).rounded(3).bg(t.accent))
          : div().size(14).flex_none().rounded(7).border_1().border_color(t.input).bg(t.popover),
      )
      .child(
        v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(13).font_semibold().text_color(t.foreground).child(title))
          .child(div().text_size(11.5).text_color(t.dim).child(detail)),
      );
  }

  // Tab cycles the two text fields, and on the choice steps moves the
  // highlight exactly like ↓ / ↑.
  tab(cx, direction) {
    if (this.loading || this.busy) return;
    if (this.step === "name") return;
    if (this.step === "repo") {
      const next =
        direction > 0
          ? this.editingField === "branch"
            ? this.baseInput
            : this.input
          : this.editingField === "base"
            ? this.input
            : this.baseInput;
      next.focus();
      return;
    }
    if (this.step === "shape") this.mono = direction > 0;
    else if (this.step === "scope") this.scope = direction > 0 ? "some" : "all";
    else if (this.step === "folders") this.moveRow(this.rows().length, "rowAt", direction);
    else if (this.step === "share") this.moveRow(this.items.length, "shareAt", direction);
    else return;
    cx.notify();
  }

  moveRow(count, field, direction) {
    if (!count) return;
    this[field] = (this[field] + direction + count) % count;
  }

  renderRepo(t) {
    if (this.loading) {
      return v_flex().flex_1().items_center().justify_center().child(div().text_size(12).text_color(t.dim).child("Looking for a repository…"));
    }
    const r = this.repo;
    return v_flex().gap(12)
      .child(this.section(t, "Repository"))
      .when(!r, (el) =>
        el.child(
          v_flex().gap(8)
            .child(div().text_size(12.5).text_color(t.muted).child("Not a git repository here."))
            .child(this.button(t, "wt-choose", "Choose folder…", false, (cx) => this.choose(cx)))
            .child(div().text_size(11).text_color(t.dim).child(this.folder ?? "")),
        ),
      )
      .when(Boolean(r), (el) =>
        el
          .child(
            h_flex().gap(10).items_center()
              .child(div().text_size(14).font_semibold().text_color(t.foreground).child(r.name))
              .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(r.main))
              .child(
                div().id("wt-change").text_size(11).text_color(t.accent).cursor_pointer()
                  .on_click((_e, cx) => this.choose(cx)).child("Change…"),
              ),
          )
          .when(Boolean(r.linked), (el) =>
            el.child(div().text_size(11).text_color(t.dim).child("Run from a linked worktree; New worktree starts from the main checkout.")),
          ),
      )
      .child(this.field(t, "Branch", this.input, this.renderSuggestions(t, "branch")))
      .child(this.field(t, "From", this.baseInput, this.renderSuggestions(t, "base")))
      .child(div().text_size(11).text_color(t.dim).child(this.dest() ?? "Type a branch name to see the folder."));
  }

  renderName(t) {
    return v_flex().gap(10)
      .child(this.section(t, "Space name"))
      .child(this.field(t, "Name", this.spaceInput))
      .child(div().text_size(11).text_color(t.dim).child("Shown in Herdr. Enter accepts the worktree name."));
  }

  renderShape(t) {
    const pick = (mono, cx) => {
      this.mono = mono;
      this.next(cx);
    };
    return v_flex().gap(10)
      .child(this.section(t, "Is this a monorepo?"))
      .child(
        v_flex().gap(8)
          .child(this.option(t, "wt-single", "No · one project", "A normal worktree with the whole tree.", this.mono === false, (_e, cx) => pick(false, cx)))
          .child(this.option(t, "wt-mono", "Yes · several packages", "Check out everything, or only the folders you tick.", this.mono === true, (_e, cx) => pick(true, cx))),
      )
      .child(
        div().text_size(11).text_color(t.dim)
          .child(this.detected?.reason ? `Detected: ${this.detected.reason}` : "Nothing monorepo-like found here."),
      )
      .child(div().text_size(11).text_color(t.dim).child("↑↓ choose · Enter continues · y / n also work"));
  }

  renderScope(t) {
    const pick = (scope, cx) => {
      this.scope = scope;
      this.next(cx);
    };
    return v_flex().gap(10)
      .child(this.section(t, "How much should the new worktree check out?"))
      .child(
        v_flex().gap(8)
          .child(this.option(t, "wt-all", "Everything", "Like a normal worktree: the whole tree, no sparse-checkout.", this.scope === "all", (_e, cx) => pick("all", cx)))
          .child(this.option(t, "wt-some", "Only some folders", "Sparse-checkout: root files plus the folders you tick.", this.scope === "some", (_e, cx) => pick("some", cx))),
      )
      .child(div().text_size(11).text_color(t.dim).child("↑↓ choose · Enter continues · 1 / 2 also work"));
  }

  renderFolders(t) {
    const rows = this.rows();
    const modules = rows.filter((r) => r.kind === "module");
    const folders = rows.filter((r) => r.kind === "folder");
    const needs = new Set(this.needs.map((n) => n.path));
    const tick = (on) =>
      div().size(16).flex_none().rounded(4).border_1().border_color(on ? t.accent : t.input)
        .bg(on ? t.accent : t.popover).flex().items_center().justify_center()
        .text_size(10).text_color(t.solid_foreground).child(on ? "✓" : "");

    const heading = (text, first) =>
      div().pt(first ? 0 : 10).pb(3).px(2).text_size(11).font_semibold().text_color(t.dim).child(text);

    const row = (r, i) => {
      const here = i === this.rowAt;
      if (r.kind === "module") {
        const module = r.module;
        const detail = module.folders.length > 1 ? `${module.folders.length} folders` : module.kind ?? "";
        return h_flex()
          .id(`wt-module-${module.id}`)
          .w_full()
          .h(32)
          .flex_none()
          .mx(2)
          .px(8)
          .gap(9)
          .rounded(6)
          .items_center()
          .cursor_pointer()
          .when(here, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => {
            this.rowAt = i;
            this.toggleModule(module, cx);
          })
          .child(tick(module.on))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(module.title))
          .child(div().text_size(10.5).text_color(t.dim).child(detail));
      }
      const folder = r.folder;
      const why = needs.has(folder.path);
      return h_flex()
        .id(`wt-folder-${folder.path}`)
        .w_full()
        .h(30)
        .flex_none()
        .mx(2)
        .px(8)
        .gap(9)
        .rounded(6)
        .items_center()
        .cursor_pointer()
        .when(here, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.rowAt = i;
          this.toggleFolder(folder, cx);
        })
        .child(tick(folder.on))
        .child(div().flex_1().truncate().text_size(12.5).text_color(t.foreground).child(folder.path))
        .when(why, (el) => el.child(div().text_size(10).text_color(t.accent).child("needed")))
        .when(!why && folder.module, (el) => el.child(div().text_size(10).text_color(t.dim).child("module")));
    };

    const list = [];
    if (modules.length) {
      list.push(heading("Modules", true));
      modules.forEach((r) => list.push(row(r, rows.indexOf(r))));
    }
    if (folders.length) {
      list.push(heading("Folders", modules.length === 0));
      folders.forEach((r) => list.push(row(r, rows.indexOf(r))));
    }

    return v_flex().flex_1().min_h(0).gap(8)
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).children(list))
      .when(this.needs.length > 0, (el) =>
        el.child(
          div().text_size(10.5).text_color(t.dim)
            .child(`Needed by this selection, added on Continue: ${this.needs.map((n) => n.path).join(", ")}`),
        ),
      )
      .child(div().text_size(11).text_color(t.dim).child("space toggles · a all · n none · Enter continues"));
  }

  renderShare(t) {
    return v_flex().flex_1().min_h(0).gap(8)
      .child(
        h_flex().items_center().gap(8)
          .child(this.section(t, "Share from the main checkout"))
          .child(div().flex_1())
          .child(div().text_size(11).text_color(t.dim).child(`${this.items.filter((i) => i.how !== "skip").length} of ${this.items.length} shared`)),
      )
      .child(
        v_flex().flex_1().min_h(0).overflow_y_scrollbar()
          .children(
            this.items.map((item, i) => {
              const here = i === this.shareAt;
              const color = item.how === "skip" ? t.dim : item.how === "link" ? t.accent : t.foreground;
              return h_flex()
                .id(`wt-share-${item.path}`)
                .h(34)
                .flex_none()
                .mx(2)
                .px(8)
                .gap(10)
                .rounded(6)
                .items_center()
                .cursor_pointer()
                .when(here, (el) => el.bg(t.hover))
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  this.shareAt = i;
                  this.cycleShare(i, cx);
                })
                .child(div().w(260).flex_none().truncate().text_size(12.5).text_color(t.foreground).child(item.path))
                .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(item.note || (item.kind === "d" ? "folder" : "file")))
                .child(div().w(34).flex_none().text_size(11).text_color(color).child(item.how));
            }),
          ),
      )
      .child(div().text_size(11).text_color(t.dim).child("space cycles link / copy / skip · Enter continues · links point at the main checkout"));
  }

  row(t, label, value) {
    return h_flex().gap(12).items_start()
      .child(div().w(110).flex_none().text_size(11).text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).child(value));
  }

  renderReview(t) {
    const picked = this.folders.filter((f) => f.on).map((f) => f.path);
    const checkout = !this.mono ? "everything" : this.scope === "all" ? "everything" : `${picked.length} folder${picked.length === 1 ? "" : "s"}`;
    const shared = this.items.filter((i) => i.how !== "skip");
    return v_flex().flex_1().min_h(0).gap(10).overflow_y_scrollbar()
      .child(this.section(t, "Ready to create"))
      .child(this.row(t, "Repository", this.repo?.name ?? "—"))
      .child(this.row(t, "Branch", this.branch.trim() || "—"))
      .child(this.row(t, "Space", this.spaceName.trim() || this.branch.trim() || "—"))
      .child(this.row(t, "From", this.base.trim() || "HEAD"))
      .child(this.row(t, "Destination", this.dest() ?? "—"))
      .child(this.row(t, "Checkout", checkout))
      .when(this.mono && this.scope === "some", (el) => el.child(this.row(t, "Folders", picked.join(", ") || "—")))
      .when(this.autoAdded.length > 0, (el) =>
        el.child(
          this.row(
            t,
            "Added for you",
            `${this.autoAdded.join(", ")} — needed by the selected modules`,
          ),
        ),
      )
      .child(this.row(t, "Share", shared.length ? shared.map((i) => `${i.path} (${i.how})`).join("\n") : "nothing"))
      .child(div().text_size(11).text_color(t.dim).child("Creates the checkout, then a space for it (named as above)."));
  }

  render() {
    const t = theme();
    const steps = this.steps();
    const at = Math.max(0, steps.indexOf(this.step));
    const last = at === steps.length - 1;
    let body;
    if (this.step === "name") body = this.renderName(t);
    else if (this.step === "shape") body = this.renderShape(t);
    else if (this.step === "scope") body = this.renderScope(t);
    else if (this.step === "folders") body = this.renderFolders(t);
    else if (this.step === "share") body = this.renderShare(t);
    else if (this.step === "review") body = this.renderReview(t);
    else body = this.renderRepo(t);

    return v_flex()
      .id("worktree-flow")
      .size_full()
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .key_context("WorktreeFlow")
      .on_action("worktree-flow.tab", (_e, cx) => this.tab(cx, 1))
      .on_action("worktree-flow.shift-tab", (_e, cx) => this.tab(cx, -1))
      // A click anywhere in the dialog takes the keyboard back, so arrows never
      // stay in the branch input after a step change.
      .on_mouse_down("left", (_e, cx) => this.handle.focus())
      .p(18)
      .gap(12)
      .bg(t.popover)
      .text_color(t.foreground)
      .text_size(13)
      .child(
        h_flex().items_center().gap(10)
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child("New worktree"))
          .child(div().flex_1())
          .child(
            div().id("wt-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.close()).child("Esc"),
          ),
      )
      .child(v_flex().flex_1().min_h(0).overflow_hidden().child(body))
      .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(
        v_flex().gap(8)
          .child(h_flex().justify_end().items_center().child(div().text_size(11.5).text_color(t.muted).child(`[${at + 1}/${steps.length}]`)))
          .child(
            h_flex().gap(8).justify_end().items_center()
              .when(at > 0, (el) => el.child(this.button(t, "wt-back", "Back", false, (cx) => this.back(cx))))
              .child(this.button(t, "wt-cancel", "Cancel", false, (cx) => this.close()))
              .child(
                this.button(
                  t,
                  "wt-next",
                  this.busy ? "Working…" : last ? "Create worktree" : "Continue",
                  true,
                  (cx) => (last ? this.create(cx) : this.next(cx)),
                  !this.busy && !this.loading,
                ),
              ),
          ),
      );
  }
}
