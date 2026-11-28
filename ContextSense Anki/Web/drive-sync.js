(function () {
  "use strict";

  const core = window.AnkiSyncCore;
  const format = "contextsense-anki-webdav";
  const folder = "https://dav.jianguoyun.com/dav/ContextSense%20Anki/";
  const provider = "jianguoyun";
  const nativeRequests = new Map();
  const strongTag = /^(?:"[\x21\x23-\x7e]*"|[A-Za-z0-9._-]+)$/;
  const maxBytes = 8 * 1024 * 1024;
  const encoder = new TextEncoder();
  const native = Boolean(window.AndroidFileBridge && typeof window.AndroidFileBridge.requestDrive === "function");
  window.onAnkiDriveResponse = (id, status, etag, body) => {
    const callback = nativeRequests.get(id);
    if (callback) callback({ status, etag, body });
  };

  function profileFor(code, pin) {
    code = code.trim();
    pin = pin.trim();
    if (!/^[^@\s:]+@[^@\s:]+$/.test(code) || !pin || code.length > 512 || pin.length > 1024) throw new Error("credentials");
    return { code, pin };
  }

  function nativeRequest(profile, method, validator, body, target, name) {
    return new Promise((resolve, reject) => {
      const id = core.randomHex(16);
      const timer = setTimeout(() => {
        nativeRequests.delete(id);
        reject(new Error("network"));
      }, 60000);
      nativeRequests.set(id, (reply) => {
        clearTimeout(timer);
        nativeRequests.delete(id);
        resolve(reply);
      });
      try {
        window.AndroidFileBridge.requestDrive(id, profile.code, profile.pin, method, validator, body, target, name);
      } catch (error) {
        clearTimeout(timer);
        nativeRequests.delete(id);
        reject(error);
      }
    });
  }

  async function exchange(profile, signal, method, validator = "", body = "", target = "shared", name = "") {
    let reply;
    if (native) {
      reply = await nativeRequest(profile, method, validator, body, target, name);
    } else {
      if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin)) throw new Error("localServer");
      const response = await fetch("/api/drive", {
        method: "POST", cache: "no-store", redirect: "error", headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({ username: profile.code, password: profile.pin, method, validator, body, target, name }),
      });
      if (!response.ok) throw new Error(response.status === 413 ? "too_large" : "network");
      reply = await response.json();
    }
    if (reply.status === 401 || (reply.status === 403 && method === "GET")) throw new Error("credentials");
    if (reply.status === 413 || reply.status === 507) throw new Error("too_large");
    if (reply.status >= 300 && reply.status < 400) throw new Error("redirect");
    if (reply.status === 0 || reply.status > 499) throw new Error("network");
    return reply;
  }

  function readDocument(reply) {
    if (reply.status === 404) return null;
    if (reply.status !== 200) throw new Error("protocol");
    let doc;
    try { doc = JSON.parse(reply.body); } catch { throw new Error("protocol"); }
    if (!doc || doc.format !== format || doc.version !== 1 || typeof doc.id !== "string" || !/^[a-f0-9]{32}$/.test(doc.id)
      || !Array.isArray(doc.operations) || !doc.operations.every(core.validOperation)
      || new Set(doc.operations.map((op) => op.id)).size !== doc.operations.length) throw new Error("protocol");
    return doc;
  }

  function succeeded(reply) {
    return reply.status >= 200 && reply.status < 300;
  }

  async function ensureFolder(request, target) {
    let directory = await request("MKCOL", "", "", target);
    if (directory.status === 409) {
      const root = await request("MKCOL", "", "", "root");
      if (root.status !== 405 && !succeeded(root)) throw new Error("folder");
      directory = await request("MKCOL", "", "", target);
    }
    if (directory.status !== 405 && !succeeded(directory)) throw new Error("folder");
  }

  function operation(kind, contents) {
    return { id: core.randomHex(16), kind, ...contents };
  }

  function initialOperations(rows, view = core.blankView(), kind = "seed") {
    return [...rows].map(([identity, value]) =>
      operation(kind, { changes: [core.patch(...JSON.parse(identity), value, view)] }));
  }

  function mergeLocal(local, remote, preference) {
    const added = new Map();
    for (const [identity, value] of local) {
      const [type, deck, key] = JSON.parse(identity);
      if (remote.deletedDecks.has(deck) || remote.deletedCards.has(core.keyOf("card", deck, key))) continue;
      const current = remote.rows.get(identity);
      if (core.same(value, current)) continue;
      const existingDeck = remote.rows.has(core.keyOf("deck", deck));
      const existingCard = remote.rows.has(core.keyOf("card", deck, key));
      if ((!existingDeck || (["card", "study"].includes(type) && !existingCard)) ||
        preference === "local" || (type === "card" && existingCard)) {
        added.set(identity, value);
      }
    }
    if (preference === "local") {
      for (const identity of remote.rows.keys()) {
        if (local.has(identity)) continue;
        const [type, deck, key] = JSON.parse(identity);
        if (type === "study" ? local.has(core.keyOf("card", deck, key)) :
          ["forget", "easy", "practice"].includes(type) && local.has(core.keyOf("deck", deck))) {
          added.set(identity, null);
        }
      }
    }
    const operations = initialOperations(added, remote, "patch");
    for (const op of operations) {
      const change = op.changes[0];
      if (change.type === "card" && change.base) change.base = "";
    }
    return operations;
  }

  function summarizeJoin(local, shared, result) {
    let differences = 0;
    const removedDecks = [];
    let removedCards = 0;
    for (const [identity, value] of local) {
      if (!core.same(value, shared.get(identity))) differences += 1;
      if (result.has(identity)) continue;
      const [type] = JSON.parse(identity);
      if (type === "deck") removedDecks.push(value.name);
      if (type === "card") removedCards += 1;
    }
    for (const identity of shared.keys()) {
      if (!local.has(identity)) differences += 1;
    }
    return { differences, removedDecks, removedCards };
  }

  const labels = {
    zh: {
      close: "关闭", newer: "首次连接", shared: "使用共享数据",
      merge: "合并，保留共享进度", local: "合并，优先本机进度",
      syncing: "正在同步…", pending: "待上传操作", updated: "最近同步",
      waiting: "返回数据页后应用已收到的更新。",
      disconnect: "断开网盘同步？本机保留账号密码和待上传的修改。",
      paused: "同步已断开，可直接重新连接。",
      conflict: "卡片编辑冲突", keep: "保留现有内容", replace: "使用另一版本", current: "现有内容", proposed: "另一版本",
      confirmJoin: (decks, cards, { differences, removedDecks, removedCards }, preference, pending) => {
        const names = removedDecks.slice(0, 3).map((name) => `「${name}」`).join("、");
        const removal = removedDecks.length || removedCards
          ? `\n应用后将从本机移除 ${removedDecks.length} 本词库${names ? `（${names}${removedDecks.length > 3 ? "等" : ""}）` : ""}、${removedCards} 张卡片。`
          : "";
        return `网盘有 ${decks} 本词库、${cards} 张卡片。发现 ${differences} 项数据差异，${pending} 项本机修改会留待上传。${removal}\n应用「${labels.zh[preference]}」？`;
      },
      errors: {
        network: "无法连接网盘，本机修改已保留。",
        operation: "部分数据超出同步格式限制，本机数据可通过备份导出。",
        too_large: "同步文件过大或网盘空间不足，本机修改已保留。",
        storage: "无法保存同步数据，请检查设备存储和网盘权限。",
      },
    },
    en: {
      close: "Close", newer: "When first connecting", shared: "Use shared data",
      merge: "Merge, keep shared progress", local: "Merge, prefer this device’s progress",
      syncing: "Syncing…", pending: "Operations to upload", updated: "Last synced",
      waiting: "Received changes will apply on the dashboard.",
      disconnect: "Disconnect sync? This device keeps the saved credentials and pending changes.",
      paused: "Sync disconnected. You can reconnect with the saved credentials.",
      conflict: "Conflicting edits", keep: "Keep current content", replace: "Use other version", current: "Current content", proposed: "Other version",
      confirmJoin: (decks, cards, { differences, removedDecks, removedCards }, preference, pending) => {
        const names = removedDecks.slice(0, 3).join(", ");
        const removal = removedDecks.length || removedCards
          ? `\nThis will remove ${removedDecks.length} libraries${names ? ` (${names}${removedDecks.length > 3 ? ", …" : ""})` : ""} and ${removedCards} cards from this device.`
          : "";
        return `The drive has ${decks} libraries and ${cards} cards. ${differences} records differ and ${pending} local changes will await upload.${removal}\nApply “${labels.en[preference]}”?`;
      },
      errors: {
        network: "Could not reach the drive. Local changes are saved.",
        operation: "Some data exceeds the sync format limits. You can still export a backup.",
        too_large: "The sync file is too large or the drive is full. Local changes are saved.",
        storage: "Could not save sync data. Check device storage and drive permissions.",
      },
    },
  };

  const changes = {
    zh: {
      title: "坚果云", code: "坚果云注册邮箱", pin: "应用密码",
      create: "同步上传", join: "同步下载", stop: "断开坚果云",
      source: "在坚果云「第三方应用管理」生成应用密码。连接成功后，本机会记住账号和应用密码。",
      uploaded: "已上传到坚果云", downloaded: "已下载并合并", empty: "坚果云还没有同步文件，请先从有数据的设备上传。",
      firstUpload: "将本机词库和学习进度上传到坚果云的「同步共享」文件夹？",
      errors: {
        credentials: "请检查坚果云注册邮箱和应用密码。应用密码可以在第三方应用管理中生成。",
        localServer: "请双击「启动网盘同步.cmd」进入电脑版。",
        redirect: "坚果云返回了意外跳转，请稍后重试。",
        version: "网盘未提供可用于条件写入的强 ETag。可以下载，无法安全上传。",
        replaced: "网盘文件已被替换或回退。本机数据已保留，请核对文件后重新连接。",
        conflict: "网盘文件正在被其他设备更新，请稍后再试。",
        protocol: "坚果云返回了意外响应，请核对同步文件和目录权限。",
        folder: "无法在坚果云创建 ContextSense Anki 文件夹，请检查账号的写入权限。",
      },
    },
    en: {
      title: "Nutstore", code: "Nutstore account email", pin: "App password",
      create: "Upload sync", join: "Download sync", stop: "Disconnect Nutstore",
      source: "Generate an app password in Nutstore’s third-party app settings. This device remembers the credentials after the first successful sync.",
      uploaded: "Uploaded to Nutstore", downloaded: "Downloaded and merged", empty: "No sync file yet. Upload from the device with the source library.",
      firstUpload: "Upload this library and study progress to the shared sync folder in Nutstore?",
      errors: {
        credentials: "Check your Nutstore account email and third-party app password.",
        localServer: "Open the Web app with its drive launcher.",
        redirect: "Nutstore returned an unexpected redirect. Try again later.",
        version: "The drive does not provide a strong ETag for safe uploads. Download is available.",
        replaced: "The drive file was replaced or rolled back. Local data is saved. Check the file and reconnect.",
        conflict: "Another device is updating the drive file. Try again shortly.",
        protocol: "Nutstore returned an unexpected response. Check the sync file and folder permissions.",
        folder: "Could not create the ContextSense Anki folder in Nutstore. Check your account’s write permissions.",
      },
    },
  };

  class DriveSync {
    constructor(state, hooks) {
      this.state = state;
      this.hooks = hooks;
      const stored = state.__sync;
      this.meta = stored && stored.version === 1 && stored.driveId ? stored : null;
      let migrated = false;
      if (this.meta && stored.provider !== provider) {
        if (stored.profile && stored.profile.address === folder && !stored.profile.fingerprint) {
          stored.provider = provider;
          stored.profile = { code: stored.profile.code, pin: stored.profile.pin };
        } else {
          this.meta = null;
          delete state.__sync;
        }
        migrated = true;
      }
      if (this.meta && this.meta.profile) {
        const { code, pin } = this.meta.profile;
        if (typeof code === "string" && typeof pin === "string" && code && pin) {
          if (!state.__driveProfile) state.__driveProfile = { code, pin };
          this.meta.account = code;
        }
        delete this.meta.profile;
        migrated = true;
      }
      if (migrated) void hooks.save();
      this.view = this.readView();
      this.last = this.meta ? core.project(state) : new Map();
      this.busy = false;
      this.error = "";
      this.message = "";
      this.get = (id) => document.getElementById("sync-" + id);
      this.dialog = this.get("modal");
      const get = this.get;
      get("button").addEventListener("click", () => {
        this.fillCredentials(get);
        this.show();
      });
      get("close").addEventListener("click", () => this.close());
      this.dialog.addEventListener("click", (event) => { if (event.target === this.dialog) this.close(); });
      this.dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          this.close();
        }
      });
      get("create").addEventListener("click", () => void this.connect(true));
      get("join").addEventListener("click", () => void this.connect(false));
      get("code").addEventListener("input", () => this.updatePolicy());
      get("stop").addEventListener("click", () => {
        if (confirm(this.language().disconnect)) void this.pause();
      });
      this.backups = new DriveBackups(this);
      this.render();
      get("button").hidden = false;
    }

    language() {
      const language = this.state.language === "en" ? "en" : "zh";
      const base = labels[language];
      const drive = changes[language];
      return { ...base, ...drive, errors: { ...base.errors, ...drive.errors } };
    }

    fillCredentials(get) {
      const profile = this.state.__driveProfile;
      get("code").value = profile ? profile.code : "";
      get("pin").value = profile ? profile.pin : "";
    }

    enteredProfile() {
      return profileFor(this.get("code").value, this.get("pin").value);
    }

    show() {
      this.dialog.hidden = false;
      this.render();
      this.dialog.querySelector(".sync-dialog").focus();
    }

    switchingAccount(code) {
      return Boolean(this.meta && this.meta.account && this.meta.account.toLowerCase() !== code.trim().toLowerCase());
    }

    updatePolicy() {
      const code = this.get("code").value;
      this.get("policy-field").hidden = Boolean(this.meta && !this.switchingAccount(code));
    }

    async rememberProfile(profile) {
      const previous = this.state.__driveProfile;
      if (core.same(previous, profile)) return;
      this.state.__driveProfile = profile;
      if (await this.hooks.save()) return;
      if (previous) this.state.__driveProfile = previous;
      else delete this.state.__driveProfile;
      throw new Error("storage");
    }

    readView() {
      const meta = this.meta;
      return core.replay(meta ? [...meta.ledger.slice(0, meta.applied), ...meta.outbox] : []);
    }

    install(meta) {
      this.meta = meta;
      this.state.__sync = meta;
      this.view = this.readView();
      this.last = core.project(this.state);
    }

    detach() {
      this.meta = null;
      delete this.state.__sync;
      this.view = core.blankView();
      this.error = "";
      this.message = "";
      this.render();
    }

    async pause() {
      if (this.busy || !this.meta) return;
      this.meta.paused = true;
      this.message = "";
      this.error = "";
      if (!(await this.hooks.save())) this.error = "storage";
      this.render();
    }

    close() {
      this.dialog.hidden = true;
      this.get("button").focus();
    }

    track(action) {
      if (!this.meta) return;
      const next = core.project(this.state);
      const operations = [];
      const kind = action && action.kind;
      if (["deleteDeck", "resetDeck", "resetEasy"].includes(kind)) {
        operations.push(operation(action.kind, { deck: action.deck }));
      }
      if (kind === "undo" && action.ref) {
        operations.push(operation("undo", { ref: action.ref }));
      } else {
        const changes = core.changesBetween(this.last, next, this.view, action);
        if (kind === "review" && changes.length) operations.push(operation("review", { changes }));
        else for (const change of changes) operations.push(operation("patch", { changes: [change] }));
      }
      this.last = next;
      if (!operations.length) return;
      this.meta.outbox.push(...operations);
      for (const op of operations) {
        if (op.kind === "undo") this.view = this.readView();
        else core.applyOperation(this.view, op);
      }
      this.render();
      return operations[0].id;
    }

    async connect(upload) {
      if (this.busy) return;
      const get = this.get;
      this.busy = true;
      this.error = "";
      this.message = "";
      this.render();
      try {
        const profile = this.enteredProfile();
        const switching = this.switchingAccount(profile.code);
        const request = (method, validator, body, target) => exchange(profile, this.hooks.signal, method, validator, body, target);
        let reply = await request("GET");
        let fromLegacy = false;
        if (reply.status === 404 && (switching || !(this.meta && this.meta.sharedFolder))) {
          const legacy = await request("GET", "", "", "legacy");
          if (legacy.status !== 404) {
            reply = legacy;
            fromLegacy = true;
          }
        }
        let remote = readDocument(reply);
        const sameDrive = remote && this.meta && remote.id === this.meta.driveId;
        const connecting = !this.meta || (!sameDrive && (switching || (remote && !this.meta.lastSync)));
        if (connecting && !remote && !upload) {
          this.message = "empty";
          return;
        }
        if (connecting) {
          const local = core.project(this.state);
          const meta = { version: 1, provider, account: profile.code, driveId: remote ? remote.id : core.randomHex(16),
            outbox: [], ledger: [], applied: 0, lastSync: 0 };
          if (remote) {
            const view = core.replay(remote.operations);
            const preview = core.materialize(view.rows);
            const choice = get("policy").value;
            meta.outbox = choice === "shared" ? [] : mergeLocal(local, view, choice);
            const result = meta.outbox.length ? core.replay([...remote.operations, ...meta.outbox]) : view;
            const summary = summarizeJoin(local, view.rows, result.rows);
            if (!confirm(this.language().confirmJoin(preview.decks.length, preview.cards.length, summary, choice, meta.outbox.length))) return;
          } else {
            if (!confirm(this.language().firstUpload)) return;
            meta.outbox = initialOperations(local);
          }
          if (!meta.outbox.every(core.validOperation)) throw new Error("operation");
          this.install(meta);
          if (!(remote ? await this.accept(remote, true) : await this.hooks.save())) throw new Error("storage");
        }
        if (upload) {
          this.checkHistory(remote);
          if (!(await this.hooks.save())) throw new Error("storage");
          if (!remote || fromLegacy) await ensureFolder(request, "shared");
          for (let attempt = 0; attempt < 4; attempt += 1) {
            this.checkHistory(remote);
            if (remote && !fromLegacy && !(reply.etag && strongTag.test(reply.etag))) throw new Error("version");
            const operations = remote ? remote.operations.slice() : [];
            const ids = new Set(operations.map((op) => op.id));
            for (const op of this.meta.outbox) if (!ids.has(op.id)) operations.push(op);
            if (!operations.every(core.validOperation)) throw new Error("operation");
            const next = { format, version: 1, id: this.meta.driveId, operations };
            if (!remote || fromLegacy || remote.operations.length !== operations.length) {
              const body = JSON.stringify(next);
              if (encoder.encode(body).length > maxBytes) throw new Error("too_large");
              const result = await request("PUT", remote && !fromLegacy ? reply.etag : "*", body);
              if (result.status === 412) {
                reply = await request("GET");
                remote = readDocument(reply);
                fromLegacy = false;
                continue;
              }
              if (!succeeded(result)) throw new Error("protocol");
            }
            this.meta.sharedFolder = true;
            await this.finish(profile, next);
            this.message = "uploaded";
            return;
          }
          throw new Error("conflict");
        }
        this.checkHistory(remote);
        if (!remote) {
          this.message = "empty";
          return;
        }
        if (!fromLegacy) this.meta.sharedFolder = true;
        await this.finish(profile, remote);
        this.message = "downloaded";
      } catch (error) {
        this.error = error.message;
      } finally {
        this.busy = false;
        this.render();
      }
    }

    async finish(profile, remote) {
      const previous = this.state.__driveProfile;
      const previousAccount = this.meta.account;
      const wasPaused = this.meta.paused;
      this.state.__driveProfile = profile;
      this.meta.account = profile.code;
      this.meta.paused = false;
      try {
        if (!(await this.accept(remote))) throw new Error("storage");
        this.fillCredentials(this.get);
      } catch (error) {
        if (previous) this.state.__driveProfile = previous;
        else delete this.state.__driveProfile;
        this.meta.account = previousAccount;
        this.meta.paused = wasPaused;
        throw error;
      }
    }

    checkHistory(remote) {
      const meta = this.meta;
      if (remote && remote.id !== meta.driveId ||
        meta.ledger.some((op, index) => !remote || !core.same(op, remote.operations[index]))) throw new Error("replaced");
    }

    async accept(remote, first = false) {
      this.checkHistory(remote);
      const changed = this.meta.ledger.length !== remote.operations.length;
      this.meta.ledger = remote.operations;
      this.meta.lastSync = Date.now();
      if (this.hooks.mayApply() && (changed || first || this.meta.applied !== remote.operations.length)) {
        return this.applyRemote(first);
      }
      return this.hooks.save();
    }

    async applyRemote(force = false) {
      const meta = this.meta;
      if (!meta || (!force && (meta.paused || !this.hooks.mayApply()))) return true;
      if (force || meta.applied !== meta.ledger.length) {
        const oldView = this.view;
        const accepted = new Set(meta.ledger.slice(meta.applied).map((op) => op.id));
        meta.outbox = meta.outbox.filter((op) => !accepted.has(op.id));
        meta.applied = meta.ledger.length;
        this.view = this.readView();
        this.hooks.apply(core.materialize(this.view.rows), oldView, this.view);
        this.last = core.project(this.state);
      }
      const ok = await this.hooks.save();
      this.render();
      return ok;
    }

    render() {
      const get = this.get;
      const t = this.language();
      for (const name of ["title", "source", "newer", "create", "join", "stop", "close", "shared", "merge", "local"]) {
        get(name).textContent = t[name];
      }
      const compact = document.body.classList.contains("android-ui");
      if (compact) {
        get("close").textContent = "×";
        get("close").setAttribute("aria-label", t.close);
      }
      get("button").textContent = t.title;
      for (const field of ["code", "pin"]) get(field + "-label").textContent = t[field];
      const meta = this.meta;
      get("source").hidden = Boolean(this.state.__driveProfile);
      this.updatePolicy();
      get("stop").hidden = !meta || Boolean(meta.paused);
      for (const name of ["create", "join", "stop"]) get(name).disabled = this.busy;
      get("backup").textContent = this.backups.labels().entry;
      get("backup").disabled = this.busy || this.backups.busy;
      for (const field of ["code", "pin"]) {
        get(field).readOnly = this.busy;
      }
      const status = [];
      if (this.error) status.push(t.errors[this.error] || t.errors.network);
      if (this.busy) status.push(t.syncing);
      if (this.message) status.push(t[this.message]);
      let pending = 0;
      const updated = meta && meta.lastSync ? new Date(meta.lastSync).toLocaleString() : "";
      if (meta) {
        const accepted = new Set(meta.ledger.slice(meta.applied).map((op) => op.id));
        pending = meta.outbox.filter((op) => !accepted.has(op.id)).length;
        if (!compact) status.push(t.pending + " · " + pending);
        if (meta.paused) status.push(t.paused);
        if (updated && !compact) status.push(t.updated + " · " + updated);
        if (meta.applied !== meta.ledger.length) status.push(t.waiting);
      }
      if (compact) {
        get("summary").hidden = !meta;
        get("pending-label").textContent = t.pending;
        get("pending-value").textContent = pending;
        get("updated-label").textContent = t.updated;
        get("updated-value").textContent = updated || "—";
      }
      get("status").textContent = status.join(" · ");
      get("button").title = status.join(" · ");
      if (!this.dialog.hidden) this.renderConflicts(t);
    }

    renderConflicts(t) {
      const list = this.get("conflicts");
      list.textContent = "";
      list.hidden = !this.view.conflicts.size || Boolean(this.meta && this.meta.paused);
      if (list.hidden) return;
      const heading = document.createElement("h3");
      heading.textContent = t.conflict;
      list.append(heading);
      for (const [id, { change }] of this.view.conflicts) {
        const identity = core.keyOf(change.type, change.deck, change.key, change.mode);
        const current = this.view.rows.get(identity);
        const item = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = ((current && (current.content || current.name)) || (change.value && change.value.content) || change.deck).slice(0, 80);
        item.append(summary);
        for (const [label, value] of [[t.current, current], [t.proposed, change.value]]) {
          const title = document.createElement("strong");
          title.textContent = label;
          const text = document.createElement("pre");
          text.textContent = value && (value.content || value.name) || "";
          item.append(title, text);
        }
        for (const [label, value] of [[t.keep, current], [t.replace, change.value]]) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "button button-secondary";
          button.textContent = label;
          button.addEventListener("click", () => {
            const op = operation("resolve", { ref: id, changes: [core.patch(change.type, change.deck, change.key, change.mode, value, this.view)] });
            this.meta.outbox.push(op);
            void this.applyRemote(true);
          });
          item.append(button);
        }
        list.append(item);
      }
    }
  }

  const backupDirectory = native ? "apk备份" : "web备份";
  const backupFilename = new RegExp("^[0-9]{2}-[0-9]{2}-[0-9]{4}-" + backupDirectory + "(?:-[0-9]{1,4})?\\.json$");
  const backupLocation = new URL(encodeURIComponent(backupDirectory) + "/", folder);

  function backupFiles(xml) {
    const document = new DOMParser().parseFromString(xml, "application/xml");
    if (document.documentElement.localName !== "multistatus" ||
        document.documentElement.namespaceURI !== "DAV:") throw new Error("protocol");
    const prefix = decodeURIComponent(backupLocation.pathname);
    const files = new Set();
    for (const href of Array.from(document.getElementsByTagNameNS("DAV:", "href"))) {
      try {
        const url = new URL(href.textContent.trim(), backupLocation);
        const path = decodeURIComponent(url.pathname);
        if (url.origin !== backupLocation.origin || !path.startsWith(prefix)) continue;
        const name = path.slice(prefix.length);
        if (backupFilename.test(name)) files.add(name);
      } catch (_) { /* Ignore malformed WebDAV entries. */ }
    }
    const dateKey = (name) => name.slice(6, 10) + name.slice(3, 5) + name.slice(0, 2);
    const number = (name) => {
      const suffix = /-([0-9]+)\.json$/.exec(name);
      return suffix ? Number(suffix[1]) : 1;
    };
    return [...files].sort((a, b) => dateKey(b).localeCompare(dateKey(a)) || number(b) - number(a));
  }

  const backupLabels = {
    zh: {
      title: "网盘备份", entry: "备份", back: "返回坚果云", upload: "上传本机备份", refresh: "刷新列表", download: "下载", remove: "删除",
      empty: "还没有备份", uploaded: "备份已上传", removed: "备份已删除",
      downloadReady: "备份已获取", failed: "操作失败，请核对备份目录权限后重试。",
      confirm: (name) => `删除网盘备份「${name}」？`,
    },
    en: {
      title: "Cloud backups", entry: "Backups", back: "Back to Nutstore", upload: "Upload backup", refresh: "Refresh list", download: "Download", remove: "Delete",
      empty: "No backups yet", uploaded: "Backup uploaded", removed: "Backup deleted",
      downloadReady: "Backup retrieved", failed: "Could not complete the operation. Check folder access and try again.",
      confirm: (name) => `Delete the cloud backup “${name}”?`,
    },
  };

  class DriveBackups {
    constructor(sync) {
      this.sync = sync;
      this.get = (id) => document.getElementById("cloud-backup-" + id);
      const get = this.get;
      this.modal = get("modal");
      this.files = [];
      this.busy = false;
      sync.get("backup").addEventListener("click", () => this.open());
      get("back").addEventListener("click", () => this.back());
      get("close").addEventListener("click", () => this.close());
      get("refresh").addEventListener("click", () => void this.run((request) => this.refresh(request), ""));
      get("upload").addEventListener("click", () => void this.run((request, profile) => this.upload(request, profile), "uploaded"));
      this.modal.addEventListener("click", (event) => { if (event.target === this.modal) this.close(); });
      this.modal.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          this.close();
        }
      });
      this.render("");
    }

    labels() {
      return backupLabels[this.sync.state.language === "en" ? "en" : "zh"];
    }

    open() {
      if (this.busy || this.sync.busy) return;
      try {
        this.sync.enteredProfile();
      } catch (error) {
        this.sync.error = error.message;
        this.sync.message = "";
        this.sync.render();
        return;
      }
      this.sync.dialog.hidden = true;
      this.modal.hidden = false;
      this.modal.querySelector(".sync-dialog").focus();
      this.files = [];
      void this.run((request) => this.refresh(request), "");
    }

    close() {
      this.modal.hidden = true;
      this.sync.close();
    }

    back() {
      this.modal.hidden = true;
      this.sync.show();
      this.sync.get("backup").focus();
    }

    async run(action, success) {
      if (this.busy) return;
      const syncLabels = this.sync.language();
      this.busy = true;
      this.render(syncLabels.syncing);
      let status = "";
      try {
        const profile = this.sync.enteredProfile();
        const request = (method, name = "", body = "") => exchange(profile, this.sync.hooks.signal,
          method, method === "PUT" ? "*" : "", body, "backup", name);
        if ((await action(request, profile)) !== false &&
            profile.code === this.sync.get("code").value.trim() && profile.pin === this.sync.get("pin").value.trim()) {
          await this.sync.rememberProfile(profile);
        }
        status = this.labels()[success] || "";
      } catch (error) {
        if (error.message === "credentials") this.files = [];
        status = syncLabels.errors[error.message] || this.labels().failed;
      } finally {
        this.busy = false;
        this.render(status);
        if (!this.sync.dialog.hidden) this.sync.render();
      }
    }

    async refresh(request) {
      const reply = await request("PROPFIND");
      if (reply.status !== 207 && reply.status !== 404) throw new Error("protocol");
      this.files = reply.status === 404 ? [] : backupFiles(reply.body);
      return reply.status === 207;
    }

    async upload(request, profile) {
      const body = this.sync.hooks.backup();
      if (encoder.encode(body).length > maxBytes) throw new Error("too_large");
      if (!(await this.refresh(request))) {
        const folderRequest = (method, validator, data, target) => exchange(profile, this.sync.hooks.signal, method, validator, data, target);
        await ensureFolder(folderRequest, "backup");
      }
      const date = new Date();
      const day = String(date.getDate()).padStart(2, "0");
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const prefix = `${day}-${month}-${date.getFullYear()}-${backupDirectory}`;
      for (let number = 1; number <= 9999; number += 1) {
        const name = prefix + (number === 1 ? "" : "-" + number) + ".json";
        if (this.files.includes(name)) continue;
        const reply = await request("PUT", name, body);
        if (reply.status === 412) continue;
        if (!succeeded(reply)) throw new Error("protocol");
        this.files.unshift(name);
        return;
      }
      throw new Error("conflict");
    }

    render(status) {
      const get = this.get;
      const t = this.labels();
      const syncLabels = this.sync.language();
      for (const name of ["title", "upload", "refresh"]) get(name).textContent = t[name];
      get("back-label").textContent = t.back;
      get("close").setAttribute("aria-label", syncLabels.close);
      get("status").textContent = status;
      for (const name of ["upload", "refresh"]) get(name).disabled = this.busy;
      const list = get("list");
      list.textContent = this.files.length || this.busy ? "" : t.empty;
      for (const name of this.files) {
        const item = document.createElement("li");
        const title = document.createElement("span");
        title.textContent = name;
        const download = this.action(t.download, () => this.run(async (request) => {
          const reply = await request("GET", name);
          if (reply.status !== 200) throw new Error("protocol");
          this.sync.hooks.saveBackupFile(name, reply.body);
        }, "downloadReady"));
        const remove = this.action(t.remove, () => {
          if (!confirm(t.confirm(name))) return;
          void this.run(async (request) => {
            const reply = await request("DELETE", name);
            if (!succeeded(reply) && reply.status !== 404) throw new Error("protocol");
            this.files = this.files.filter((file) => file !== name);
          }, "removed");
        });
        item.append(title, download, remove);
        list.append(item);
      }
    }

    action(label, handler) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-secondary";
      button.textContent = label;
      button.disabled = this.busy;
      button.addEventListener("click", handler);
      return button;
    }
  }

  window.AnkiSyncClient = DriveSync;
})();
