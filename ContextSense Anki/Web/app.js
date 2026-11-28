(async function () {
  "use strict";

  const STORAGE_KEY = "memorize-anki-v1";
  const BUNDLED_SEED_KEY = "memorize-anki-bundled-seed-2026-10-08";
  const DEFAULT_KNOWN_TARGET = 3;
  const DEFAULT_TTS_RATE = 0.9;
  const STUDY_IDLE_DELAY = 2000;
  const androidApp = Boolean(window.AndroidFileBridge);
  const pageLifetime = androidApp ? null : new AbortController();
  const pageSignal = pageLifetime && pageLifetime.signal;
  let persistentDbPromise = null;
  let storageWarningShown = false;
  let sync = null;
  let lastSyncOperation = null;
  const app = document.querySelector("main.app-shell");
  document.body.classList.add(androidApp ? "android-ui" : "web-ui");
  if (pageLifetime && !(await waitForWritingTab(pageLifetime))) return;
  const state = await loadState();
  if (pageSignal && pageSignal.aborted) return;
  ensureLearningTarget();
  ensureTtsSetting();
  ensureWordForgetCounts();
  ensureEasyWordStates();
  ensureEasyReviewData();
  ensureStudyFontSettings();
  ensureLanguageSetting();
  saveState();
  let session = null;
  let pendingDeckId = null;
  let pendingCombinedDeckId = null;
  let pendingEasyDeckId = null;
  let pendingEasyMode = null;
  let easyFromDashboard = false;
  let pendingDecision = null;
  let studyScroll = null;
  let toastTimer = null;
  let transitionTimer = null;
  let ttsLoopTimer = null;
  let ttsRateRestartTimer = null;
  let ttsGeneration = 0;
  let studyTimerInterval = null;
  let studyTimerLastTick = 0;
  let studyTimerActiveUntil = 0;
  let studyTimerSavedSecond = -1;
  let lastRenderedReviewType = null;

  const $ = (id) => document.getElementById(id);
  const views = [$("dashboard-view"), $("study-view"), $("complete-view")];

  const UI_TEXT = {
    zh: {
      languageSettings: "语言设置", language: "语言", chooseLanguage: "选择网页界面语言。", chinese: "中文", english: "English", close: "关闭",
      brand: "语境多感记忆卡", home: "返回数据页", exportCurrent: "导出当前卡片文件", addCards: "增加卡片", plus: "＋",
      allCards: "全部卡片", learning: "待学", known: "已掌握", mastery: "掌握率", importedFiles: "已导入文件", backupAll: "备份全部数据", restore: "恢复数据", startAll: "开始全部学习", noCards: "还没有卡片", chooseFile: "选择文件", emptyHint: "点击右上角“增加卡片”，选择一个 TXT 文件。",
      templateSummary: "上传模板说明", templateFormat: "模板格式：txt文件", templateRule: "模板说明：每张卡片用 <code>===</code> 分隔", maskRule: "遮挡说明：需要遮挡的内容放在双花括号中。如 <code>{{拼写记忆的内容 / 解释内容}}</code>，第一个“/”前是拼写内容，后面是解释内容（可包含音标）。",
      studyBack: "结束学习并返回", pause: "⏸ 暂停", play: "▶ 播放", unsupportedSpeech: "不支持朗读", edit: "编辑", finish: "结束", speed: "朗读语速", reveal: "取消遮挡", hide: "进行遮挡", revealHint: "显示答案或单词详情", hideHint: "隐藏答案或单词详情", forgot: "忘记", remember: "记住", undo: "撤回上一次标记", undoHint: "恢复上一张卡片及学习记录", forgotHint: "3 张后再出现", rememberHint: "达到设定次数即掌握", complete: "本轮完成", completeTitle: "做得好，记忆又前进了一步。", continue: "继续学习", homeButton: "返回数据页",
      learningSettings: "学习设置", targetQuestion: "连续记住多少次后掌握？", targetDescription: "连续第 {n} 次记住后，卡片状态变为 <code>known</code>，不再出现。", cancel: "取消", startLearning: "开始学习", editor: "编辑卡片", editorHelp: "使用 <code>{{英文 /音标/ 中文}}</code> 添加遮挡；删除双花括号即可取消遮挡。", editorCount: "{n} 个遮挡", savedImmediately: "保存后立即生效", save: "保存修改", combined: "组合模式", combinedTitle: "设置学习与分组", combinedTarget: "连续记住次数", combinedTargetHint: "达到该次数后，句子卡片变为 <code>known</code>。", combinedGroup: "每组句子卡片数", combinedRange: "范围 1 到当前词库总卡片数。", startCombined: "开始组合学习", easy: "易忘词", easyTitle: "按遗忘次数复习", easyDescription: "单词按累计遗忘次数从高到低排列。", word: "单词/词组", forgetCount: "遗忘次数", start: "开始", resume: "继续", easyComboStart: "开始组合模式", easyComboResume: "继续组合模式", easyFastStart: "速刷模式", easyFastResume: "继续速刷", fastSummaryTitle: "本轮易忘词", fastRemembered: "本轮记住 {n} 个，遗忘 {m} 个", exportTitle: "导出当前卡片文件", selectAll: "全选", confirmExport: "确认导出", cards: "张", pending: "张待学习", delete: "删除", reset: "重置", exportWords: "导出生词", learn: "学习", continueLearn: "继续", review: "复习熟词", continueReview: "继续熟词", groupMode: "组合模式", noExport: "当前没有可导出的卡片文件", selectOne: "请至少选择一组卡片", groupExported: "已打包导出 {n} 组卡片",
    },
    en: {
      languageSettings: "Language", language: "Language", chooseLanguage: "Choose the web interface language.", chinese: "中文", english: "English", close: "Close",
      brand: "ContextSense Anki", home: "Return to dashboard", exportCurrent: "Export card files", addCards: "Add cards", plus: "+",
      allCards: "All cards", learning: "To learn", known: "Known", mastery: "Mastery", importedFiles: "Imported files", backupAll: "Back up all data", restore: "Restore data", startAll: "Study all", noCards: "No cards yet", chooseFile: "Choose file", emptyHint: "Click “Add cards” above and choose a TXT file.",
      templateSummary: "Upload template", templateFormat: "Template format: TXT file", templateRule: "Template rule: separate cards with <code>===</code>", maskRule: "Masking: put content to hide inside double braces. For example, <code>{{word to spell / explanation}}</code>; the text before the first “/” is the spelling answer, and the rest is its explanation (which may include phonetics).",
      studyBack: "End study and return", pause: "⏸ Pause", play: "▶ Play", unsupportedSpeech: "Speech unsupported", edit: "Edit", finish: "Finish", speed: "Speech rate", reveal: "Reveal", hide: "Mask", revealHint: "Show answer or word details", hideHint: "Hide answer or word details", forgot: "Forgot", remember: "Remember", undo: "Undo last mark", undoHint: "Restore the previous card and study record", forgotHint: "Show again after 3 cards", rememberHint: "Master after the set count", complete: "Round complete", completeTitle: "Great work—your memory moved forward.", continue: "Continue studying", homeButton: "Return to dashboard",
      learningSettings: "Study settings", targetQuestion: "How many consecutive remembers to master?", targetDescription: "After the {n}th consecutive remember, the card becomes <code>known</code> and leaves the queue.", cancel: "Cancel", startLearning: "Start studying", editor: "Edit card", editorHelp: "Use <code>{{English /phonetic/ Chinese}}</code> to add a mask; remove the braces to remove a mask.", editorCount: "{n} masks", savedImmediately: "Effective immediately after saving", save: "Save changes", combined: "Combined mode", combinedTitle: "Study and group settings", combinedTarget: "Consecutive remembers", combinedTargetHint: "Cards become <code>known</code> after this count.", combinedGroup: "Cards per group", combinedRange: "From 1 to the total cards in this deck.", startCombined: "Start combined study", easy: "Difficult words", easyTitle: "Review by forget count", easyDescription: "Words are ordered by cumulative forget count, highest first.", word: "Word/phrase", forgetCount: "Forget count", start: "Start", resume: "Resume", easyComboStart: "Start combined mode", easyComboResume: "Continue combined mode", easyFastStart: "Quick review", easyFastResume: "Continue quick review", fastSummaryTitle: "Difficult words this round", fastRemembered: "Remembered {n}, forgot {m} this round", exportTitle: "Export card files", selectAll: "Select all", confirmExport: "Export selected", cards: "cards", pending: "to learn", delete: "Delete", reset: "Reset", exportWords: "Export words", learn: "Study", continueLearn: "Continue", review: "Review known", continueReview: "Continue review", groupMode: "Combined mode", noExport: "No card files to export", selectOne: "Select at least one card set", groupExported: "Exported {n} card sets",
    },
  };

  function ensureLanguageSetting() {
    if (state.language === "zh" || state.language === "en") return;
    state.language = "zh";
    saveState();
  }

  function tr(key, values = {}) {
    const language = state.language === "en" ? "en" : "zh";
    let text = UI_TEXT[language][key] || UI_TEXT.zh[key] || key;
    Object.entries(values).forEach(([name, value]) => { text = text.split(`{${name}}`).join(String(value)); });
    return text;
  }

  function updateLanguageSelection() {
    $("language-zh-button").classList.toggle("is-selected", state.language === "zh");
    $("language-en-button").classList.toggle("is-selected", state.language === "en");
  }

  function applyLanguage(shouldRender = true) {
    const english = state.language === "en";
    document.documentElement.lang = english ? "en" : "zh-CN";
    document.title = english ? "Memory Cards" : "记忆卡片";
    $("language-settings-button").textContent = tr("language");
    $("language-eyebrow").textContent = tr("language");
    $("language-title").textContent = tr("languageSettings");
    $("language-description").textContent = tr("chooseLanguage");
    $("language-zh-button").textContent = tr("chinese");
    $("language-en-button").textContent = tr("english");
    $("language-close-button").setAttribute("aria-label", tr("close"));
    $("home-link").setAttribute("aria-label", tr("home"));
    $("export-current-button").textContent = tr("exportCurrent");
    const addLabel = androidApp ? (english ? "Import" : "导入") : tr("addCards");
    $("add-button").innerHTML = `<span aria-hidden="true">${tr("plus")}</span> ${addLabel}`;
    $("empty-add-button").textContent = tr("chooseFile");
    $("backup-button").textContent = tr("backupAll");
    $("restore-button").textContent = tr("restore");
    $("start-all-button").textContent = tr("startAll");
    $("empty-state").querySelector("h3").textContent = tr("noCards");
    $("empty-state").querySelector("p").textContent = androidApp
      ? (english ? "Import a TXT file to get started." : "导入 TXT 文件即可开始学习。") : tr("emptyHint");
    $("dashboard-view").querySelector(".panel-heading h2").textContent = androidApp
      ? (english ? "All decks" : "全部词库") : tr("importedFiles");
    const statLabels = document.querySelectorAll(".stats .stat-label");
    ["learning", "known", "mastery"].forEach((label, index) => {
      statLabels[index].textContent = tr(label);
    });
    const formatHelp = document.querySelector(".format-help");
    formatHelp.querySelector("summary").textContent = tr("templateSummary");
    formatHelp.querySelector("div").innerHTML = `<p>${tr("templateFormat")}</p><p>${tr("templateRule")}</p><p>${tr("maskRule")}</p><pre>There is a {{beautiful /ˈbjuːtɪfl/ 美丽的}} garden.\n===\nThis is the next {{card /kɑːd/ 卡片}}.</pre>`;
    $("back-button").setAttribute("aria-label", tr("studyBack"));
    $("edit-card-button").textContent = tr("edit");
    $("finish-button").textContent = tr("finish");
    document.querySelector(".tts-speed-control label").textContent = tr("speed");
    configureDecisionControls();
    [["reveal-button", "reveal"], ["hide-button", "hide"]].forEach(([id, label]) => {
      $(id).setAttribute("aria-label", tr(label));
      $(id).title = tr(label);
    });
    $("complete-view").querySelector(".eyebrow").textContent = tr("complete");
    $("complete-view").querySelector("h1").textContent = tr(androidApp ? "complete" : "completeTitle");
    $("complete-back-button").setAttribute("aria-label", english ? "Back to decks" : "返回词库");
    $("continue-button").textContent = tr("continue");
    $("complete-home-button").textContent = androidApp ? (english ? "Back to decks" : "返回词库") : tr("homeButton");
    ["settings-close-button", "editor-close-button", "combined-close-button", "easy-words-close-button", "deck-export-close-button"].forEach((id) => $(id).setAttribute("aria-label", tr("close")));
    $("settings-start-button").textContent = tr("startLearning");
    $("settings-cancel-button").textContent = tr("cancel");
    $("settings-title").textContent = tr("targetQuestion");
    $("settings-description").innerHTML = tr("targetDescription", { n: `<strong id="target-count-display">${$("target-count-display").textContent}</strong>` });
    $("card-editor-modal").querySelector(".eyebrow").textContent = tr("editor");
    $("card-editor-modal").querySelector(".editor-help").innerHTML = tr("editorHelp");
    $("editor-save-button").textContent = tr("save");
    $("editor-cancel-button").textContent = tr("cancel");
    $("combined-close-button").parentElement.querySelector(".eyebrow").textContent = tr("combined");
    $("combined-title").textContent = tr("combinedTitle");
    $("combined-target-range").parentElement.parentElement.querySelector("label").textContent = tr("combinedTarget");
    $("combined-target-range").parentElement.parentElement.querySelector("p").innerHTML = tr("combinedTargetHint");
    $("combined-group-range").parentElement.parentElement.querySelector("label").textContent = tr("combinedGroup");
    $("combined-group-hint").textContent = tr("combinedRange");
    $("combined-start-button").textContent = tr("startCombined");
    $("combined-cancel-button").textContent = tr("cancel");
    $("easy-words-modal").querySelector(".eyebrow").textContent = tr("easy");
    $("easy-words-title").textContent = tr("easyTitle");
    const easyHeaders = document.querySelectorAll("#easy-words-modal .easy-words-head span, #fast-review-summary .easy-words-head span");
    easyHeaders.forEach((header, index) => { header.textContent = tr(index % 2 === 0 ? "word" : "forgetCount"); });
    $("easy-words-start-button").textContent = tr("easyComboStart");
    $("easy-words-fast-button").textContent = tr("easyFastStart");
    $("easy-words-pipeline-button").textContent = state.language === "en" ? "Screen then strengthen" : "筛选后强化";
    $("easy-words-reset-button").textContent = tr("reset");
    if (!$("easy-review-settings-modal").hidden) updateEasyReviewSettingsLabels();
    $("fast-review-summary-title").textContent = tr("fastSummaryTitle");
    $("easy-words-cancel-button").textContent = tr("cancel");
    $("deck-export-title").textContent = tr("exportTitle");
    $("deck-export-select-all").closest("label").querySelector("span").textContent = tr("selectAll");
    $("deck-export-cancel-button").textContent = tr("cancel");
    $("deck-export-confirm-button").textContent = tr("confirmExport");
    updateTtsButton();
    updateLanguageSelection();
    if (shouldRender) {
      renderDashboard();
      if (session && !$('study-view').hidden) renderCard();
    }
  }

  function readStoredState(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (!saved || !Array.isArray(saved.decks) || !Array.isArray(saved.cards)) return null;
      if (!saved.activeSessions || typeof saved.activeSessions !== "object" || Array.isArray(saved.activeSessions)) {
        saved.activeSessions = {};
      }
      return saved;
    } catch (_) {
      return null;
    }
  }

  function showTabNotice(unavailable) {
    const stored = readStoredState(STORAGE_KEY);
    const english = stored && stored.language === "en";
    const notice = document.createElement("aside");
    notice.id = "tab-write-notice";
    notice.className = "app-shell";
    const panel = document.createElement("section");
    panel.className = "panel";
    panel.setAttribute("role", "status");
    const title = document.createElement("h2");
    const detail = document.createElement("p");
    if (unavailable) {
      title.textContent = english ? "Local write protection is unavailable" : "当前浏览器无法保护本地写入";
      detail.textContent = english ? "Open Anki from its launcher in a browser that supports Web Locks." :
        "请用支持 Web Locks 的浏览器，通过启动脚本重新打开。";
    } else {
      title.textContent = english ? "Anki is open in another tab" : "Anki 已在另一标签页打开";
      detail.textContent = english ? "Continue in that tab or close it to resume here." :
        "请在原页面继续学习。原页面关闭后，这里会自动载入最新进度。";
    }
    panel.append(title, detail);
    notice.append(panel);
    document.body.prepend(notice);
    return notice;
  }

  function waitForWritingTab(lifetime) {
    const signal = lifetime.signal;
    return new Promise((ready) => {
      let release;
      let notice;
      window.addEventListener("pagehide", () => {
        try {
          if (window.flushLearningState) window.flushLearningState();
        } finally {
          lifetime.abort();
          if (release) release();
          ready(false);
        }
      }, { once: true });
      window.addEventListener("pageshow", (event) => {
        if (event.persisted) location.reload();
      });

      const hold = () => {
        if (signal.aborted) return;
        if (notice) notice.remove();
        // Keep the lock until this document has stopped writing.
        return new Promise((unlock) => {
          release = unlock;
          ready(true);
        });
      };
      const unavailable = () => {
        if (!signal.aborted) {
          if (notice) notice.remove();
          showTabNotice(true);
        }
        ready(false);
      };

      const locks = navigator.locks;
      if (!locks) {
        unavailable();
        return;
      }
      locks.request(STORAGE_KEY, { ifAvailable: true }, (lock) => {
        if (lock) return hold();
        if (signal.aborted) return;
        notice = showTabNotice(false);
        return locks.request(STORAGE_KEY, { signal }, hold);
      }).catch(unavailable);
    });
  }

  function nativeStateStorage() {
    const bridge = window.AndroidFileBridge;
    return bridge && typeof bridge.loadLearningState === "function" && typeof bridge.saveLearningState === "function" ? bridge : null;
  }

  function snapshotTime(value) {
    return Math.max(Number(value.__savedAt) || 0, ...Object.values(value.activeSessions || {}).map((item) => Number(item && item.savedAt) || 0));
  }

  function readNativeState() {
    const bridge = nativeStateStorage();
    if (!bridge) return null;
    try {
      const value = JSON.parse(bridge.loadLearningState());
      if (!value || !Array.isArray(value.decks) || !Array.isArray(value.cards)) return null;
      if (!value.activeSessions || typeof value.activeSessions !== "object" || Array.isArray(value.activeSessions)) value.activeSessions = {};
      return value;
    } catch (_) { return null; }
  }

  function storageDeadline(promise) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 1500);
      Promise.resolve(promise).then((value) => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(null); });
    });
  }

  function openPersistentDb() {
    if (!window.indexedDB) return Promise.resolve(null);
    if (!persistentDbPromise) {
      persistentDbPromise = new Promise((resolve) => {
        try {
          const request = indexedDB.open("contextsense-anki", 1);
          request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains("state")) db.createObjectStore("state");
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = request.onblocked = () => resolve(null);
        } catch (_) { resolve(null); }
      });
    }
    return persistentDbPromise;
  }

  async function readPersistentState() {
    const db = await storageDeadline(openPersistentDb());
    if (!db) return null;
    return storageDeadline(new Promise((resolve) => {
      try {
        const request = db.transaction("state", "readonly").objectStore("state").get(STORAGE_KEY);
        request.onsuccess = () => {
          const record = request.result;
          resolve(record && record.value && Array.isArray(record.value.decks) && Array.isArray(record.value.cards) ? record : null);
        };
        request.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    }));
  }

  async function writePersistentState(value) {
    const db = await storageDeadline(openPersistentDb());
    if (!db || (pageSignal && pageSignal.aborted)) return false;
    return storageDeadline(new Promise((resolve) => {
      try {
        const transaction = db.transaction("state", "readwrite");
        transaction.objectStore("state").put({ savedAt: Number(value.__savedAt) || Date.now(), value }, STORAGE_KEY);
        transaction.oncomplete = () => resolve(true);
        transaction.onerror = transaction.onabort = () => resolve(false);
      } catch (_) { resolve(false); }
    }));
  }

  async function loadState() {
    const primary = readStoredState(STORAGE_KEY);
    const native = readNativeState();
    const candidates = [native, primary].filter(Boolean);
    // Android must not wait for a blocked WebView database when its private
    // file or existing localStorage already contains the learning record.
    if (!nativeStateStorage() || candidates.length === 0) {
      const persistent = await readPersistentState();
      if (persistent) candidates.push(persistent.value);
    }
    const saved = candidates.sort((left, right) => snapshotTime(right) - snapshotTime(left))[0];
    if (saved) return saved;

    const legacy = readStoredState("memorize-anki-v1-recovery");
    if (legacy) return legacy;

    try {
      const bundled = window.BUNDLED_BACKUP;
      if (bundled) {
        if (bundled.format && bundled.format !== "memorize-anki-backup") {
          throw new Error("预置数据不是记忆卡片备份文件");
        }
        const restored = validateBackup(bundled.data || bundled);
        if (!pageSignal || !pageSignal.aborted) {
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(restored)); } catch (_) {}
          try { localStorage.setItem(BUNDLED_SEED_KEY, "done"); } catch (_) {}
        }
        return restored;
      }
    } catch (error) {
      console.error("无法载入 APK 预置数据", error);
    }
    return { decks: [], cards: [], activeSessions: {} };
  }

  function saveState(action = null, trackSync = true) {
    if (pageSignal && pageSignal.aborted) return Promise.resolve(false);
    lastSyncOperation = trackSync && sync ? sync.track(action) : null;
    state.__savedAt = Math.max(Date.now(), (Number(state.__savedAt) || 0) + 1);
    const serialized = JSON.stringify(state);
    let localSaved = false;
    let nativeSaved = false;
    const bridge = nativeStateStorage();
    if (bridge) {
      try { nativeSaved = bridge.saveLearningState(serialized) === true; }
      catch (error) { console.error("应用内学习记录保存失败", error); }
    }
    try { localStorage.setItem(STORAGE_KEY, serialized); localSaved = true; }
    catch (error) { console.error("主学习数据保存失败", error); }
    return writePersistentState(JSON.parse(serialized)).then((saved) => {
      if (((bridge && !nativeSaved) || (!saved && !nativeSaved && !localSaved)) && !storageWarningShown) {
        storageWarningShown = true;
        setTimeout(() => toast(state.language === "en" ? "Learning data could not be saved. Please check device storage." : "学习记录未能保存，请检查设备存储空间。"), 0);
      }
      return Boolean(saved || nativeSaved || localSaved);
    });
  }

  function ensureLearningTarget() {
    const target = Number(state.learningTarget);
    if (Number.isInteger(target) && target >= 1 && target <= 10) return;
    state.learningTarget = DEFAULT_KNOWN_TARGET;
    saveState();
  }

  function ensureTtsSetting() {
    let changed = false;
    if (typeof state.ttsEnabled !== "boolean") {
      state.ttsEnabled = true;
      changed = true;
    }
    const rate = Number(state.ttsRate);
    if (!Number.isFinite(rate) || rate < 0.5 || rate > 2) {
      state.ttsRate = DEFAULT_TTS_RATE;
      changed = true;
    }
    if (changed) saveState();
  }

  function ensureWordForgetCounts() {
    if (!state.wordForgetCounts || typeof state.wordForgetCounts !== "object" || Array.isArray(state.wordForgetCounts)) {
      state.wordForgetCounts = {};
      saveState();
    }
  }

  function ensureEasyWordStates() {
    if (!state.easyWordStates || typeof state.easyWordStates !== "object" || Array.isArray(state.easyWordStates)) {
      state.easyWordStates = {};
    }
  }

  function ensureEasyReviewData() {
    if (!state.easyWordProgress || typeof state.easyWordProgress !== "object" || Array.isArray(state.easyWordProgress)) state.easyWordProgress = {};
    if (!state.easyReviewSettings || typeof state.easyReviewSettings !== "object" || Array.isArray(state.easyReviewSettings)) state.easyReviewSettings = {};
  }

  function easyModeName(fastMode) { return fastMode ? "fast" : "combo"; }

  function easyModeSettings(deckId, fastMode) {
    const modes = state.easyReviewSettings[deckId] || (state.easyReviewSettings[deckId] = {});
    const mode = easyModeName(fastMode);
    if (!modes[mode] || typeof modes[mode] !== "object") modes[mode] = { n: 1, m: fastMode ? 30 : 4 };
    return modes[mode];
  }

  function pipelineSettings(deckId) {
    if (!state.pipelineSettings || typeof state.pipelineSettings !== "object") state.pipelineSettings = {};
    return state.pipelineSettings[deckId] || (state.pipelineSettings[deckId] = { n: 2, m: 30 });
  }

  function easyProgressMap(deckId, fastMode) {
    const modes = state.easyWordProgress[deckId] || (state.easyWordProgress[deckId] = {});
    const mode = easyModeName(fastMode);
    return modes[mode] || (modes[mode] = {});
  }

  function easyProgress(deckId, fastMode, key) {
    return Math.max(0, Number(easyProgressMap(deckId, fastMode)[key]) || 0);
  }

  function setEasyProgress(deckId, fastMode, key, value) {
    easyProgressMap(deckId, fastMode)[key] = Math.max(0, Number(value) || 0);
  }

  function easyWordStatus(deckId, wordKey) {
    return state.easyWordStates[deckId] && state.easyWordStates[deckId][wordKey] === "known" ? "known" : "unknown";
  }

  function setEasyWordStatus(deckId, wordKey, status) {
    if (!state.easyWordStates[deckId] || typeof state.easyWordStates[deckId] !== "object" || Array.isArray(state.easyWordStates[deckId])) {
      state.easyWordStates[deckId] = {};
    }
    state.easyWordStates[deckId][wordKey] = status === "known" ? "known" : "unknown";
  }

  function ensureStudyFontSettings() {
    const saved = state.studyFont || state.androidStudyFont;
    state.studyFont = saved && typeof saved === "object" && !Array.isArray(saved) ? { ...saved } : {};
  }

  function uid(prefix) {
    if (window.AnkiSyncCore && window.crypto && window.crypto.getRandomValues) return prefix + "-" + window.AnkiSyncCore.randomHex(16);
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function showView(view) {
    views.forEach((item) => { item.hidden = item !== view; });
    document.body.classList.toggle("study-open", view === $("study-view"));
    document.querySelectorAll(".app-menu[open]").forEach((menu) => { menu.open = false; });
    window.scrollTo(0, 0);
    if (view === $("dashboard-view") && sync) void sync.applyRemote();
  }

  function handleStudyPointerDown(event) {
    if (isManagedTextInput(event.target)) {
      const hardwareConnected = setTextInputModeForCurrentKeyboard(event.target);
      if (hardwareConnected) hideSoftKeyboardForHardwareInput();
    }
    recordStudyActivity();
  }

  function formatStudyTime(milliseconds) {
    const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return hours > 0
      ? [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":")
      : [minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
  }

  function studyTimerIsRunning(now = Date.now()) {
    return Boolean(session && !$("study-view").hidden && !document.hidden && now < studyTimerActiveUntil);
  }

  function renderStudyTimer(now = Date.now()) {
    const timer = $("study-timer");
    if (!timer) return;
    const running = studyTimerIsRunning(now);
    timer.textContent = `⏱ ${formatStudyTime((session && session.activeStudyMs) || 0)}${running ? "" : (state.language === "en" ? " (paused)" : "（暂停）")}`;
    timer.classList.toggle("is-paused", !running);
    timer.title = running
      ? (state.language === "en" ? "Running; pauses after 2 seconds without activity" : "正在计时；连续 2 秒无操作后暂停")
      : (state.language === "en" ? "Paused; interact with the page to resume" : "计时已暂停；操作页面后继续");
  }

  function accrueStudyTime(now = Date.now()) {
    if (!session || !studyTimerLastTick) return;
    const countUntil = Math.min(now, studyTimerActiveUntil);
    if (countUntil > studyTimerLastTick && !document.hidden && !$("study-view").hidden) {
      session.activeStudyMs += countUntil - studyTimerLastTick;
    }
    studyTimerLastTick = now;
  }

  function tickStudyTimer() {
    if (!session || $("study-view").hidden) return;
    const now = Date.now();
    accrueStudyTime(now);
    renderStudyTimer(now);
    const elapsedSecond = Math.floor(session.activeStudyMs / 1000);
    if (elapsedSecond !== studyTimerSavedSecond) {
      studyTimerSavedSecond = elapsedSecond;
      persistSession();
    }
  }

  function startStudyTimer() {
    if (!session) return;
    session.activeStudyMs = Math.max(0, Number(session.activeStudyMs) || 0);
    const now = Date.now();
    studyTimerLastTick = now;
    studyTimerActiveUntil = now + STUDY_IDLE_DELAY;
    studyTimerSavedSecond = Math.floor(session.activeStudyMs / 1000);
    clearInterval(studyTimerInterval);
    studyTimerInterval = setInterval(tickStudyTimer, 200);
    renderStudyTimer(now);
  }

  function recordStudyActivity() {
    if (!session || $("study-view").hidden || document.hidden) return;
    const now = Date.now();
    accrueStudyTime(now);
    studyTimerActiveUntil = now + STUDY_IDLE_DELAY;
    studyTimerLastTick = now;
    renderStudyTimer(now);
  }

  function pauseStudyTimer() {
    if (!session) return;
    const now = Date.now();
    accrueStudyTime(now);
    studyTimerActiveUntil = 0;
    studyTimerLastTick = now;
    renderStudyTimer(now);
    persistSession();
  }

  function stopStudyTimer() {
    if (session) accrueStudyTime(Date.now());
    clearInterval(studyTimerInterval);
    studyTimerInterval = null;
    studyTimerLastTick = 0;
    studyTimerActiveUntil = 0;
  }

  function toast(message) {
    const element = $("toast");
    element.textContent = message;
    element.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("show"), 2800);
  }

  function safeAction(action) {
    return function () {
      try {
        action();
      } catch (error) {
        console.error("操作失败", error);
        toast(`操作失败：${error && error.message ? error.message : "请重试"}`);
      }
    };
  }

  function ttsSupported() {
    return "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  }

  function speechTextForCard(card) {
    let speechContent = card.content;
    if (isTermReviewPhase() && session.queue[0] && session.queue[0].type === "sentence") {
      const source = state.cards.find((item) => item.id === session.queue[0].sourceCardId);
      if (source) speechContent = source.content;
    }
    return speechContent
      .replace(/\{\{([\s\S]*?)\}\}/g, (_, answer) => englishPart(answer.trim()))
      .replace(/\s+/g, " ")
      .replace(/\s+([,.!?;:])/g, "$1")
      .trim();
  }

  function updateTtsButton() {
    const button = $("tts-toggle-button");
    if (!button) return;
    const range = $("tts-speed-range");
    if (!ttsSupported()) {
      button.textContent = tr("unsupportedSpeech");
      button.disabled = true;
      button.classList.add("is-paused");
      button.setAttribute("aria-pressed", "false");
      if (range) range.disabled = true;
      return;
    }
    button.disabled = false;
    if (range) range.disabled = false;
    button.textContent = state.ttsEnabled ? tr("pause") : tr("play");
    button.classList.toggle("is-paused", !state.ttsEnabled);
    button.setAttribute("aria-pressed", String(state.ttsEnabled));
  }

  function formatTtsRate(rate) {
    return `${Number(rate).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}×`;
  }

  function updateTtsRateControl() {
    const range = $("tts-speed-range");
    if (!range) return;
    range.value = String(state.ttsRate);
    $("tts-speed-value").textContent = formatTtsRate(state.ttsRate);
  }

  function changeTtsRate(value) {
    state.ttsRate = Math.max(0.5, Math.min(2, Number(value) || DEFAULT_TTS_RATE));
    saveState();
    updateTtsRateControl();
    clearTimeout(ttsRateRestartTimer);
    if (state.ttsEnabled && currentCard() && !$("study-view").hidden) {
      ttsRateRestartTimer = setTimeout(startCardSpeech, 160);
    }
  }

  function stopCardSpeech() {
    ttsGeneration += 1;
    clearTimeout(ttsLoopTimer);
    clearTimeout(ttsRateRestartTimer);
    ttsLoopTimer = null;
    ttsRateRestartTimer = null;
    if (ttsSupported()) window.speechSynthesis.cancel();
  }

  function startCardSpeech() {
    stopCardSpeech();
    updateTtsButton();
    const card = currentCard();
    if (!state.ttsEnabled || !ttsSupported() || !card || $("study-view").hidden) return;
    const text = speechTextForCard(card);
    if (!text) return;
    const cardId = card.id;
    const generation = ttsGeneration;

    const speakOnce = () => {
      if (
        generation !== ttsGeneration ||
        !state.ttsEnabled ||
        $("study-view").hidden ||
        !currentCard() ||
        currentCard().id !== cardId
      ) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-GB";
      utterance.rate = state.ttsRate;
      utterance.onend = () => {
        if (generation !== ttsGeneration) return;
        ttsLoopTimer = setTimeout(speakOnce, 500);
      };
      utterance.onerror = (event) => {
        if (generation !== ttsGeneration || event.error === "canceled" || event.error === "interrupted") return;
        if (event.error === "not-allowed") {
          toast("浏览器阻止了自动朗读，请点击“播放”重试");
          return;
        }
        ttsLoopTimer = setTimeout(speakOnce, 500);
      };
      window.speechSynthesis.speak(utterance);
    };

    speakOnce();
  }

  function toggleTts() {
    if (!ttsSupported()) {
      toast("当前浏览器不支持网页朗读");
      return;
    }
    state.ttsEnabled = !state.ttsEnabled;
    saveState();
    updateTtsButton();
    if (state.ttsEnabled) {
      startCardSpeech();
    } else {
      stopCardSpeech();
    }
  }

  function splitCards(text) {
    return text
      .replace(/^\uFEFF/, "")
      .split(/\s*===\s*/g)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  async function importFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let imported = 0;

    for (const file of files) {
      try {
        const text = await file.text();
        const count = addDeckFromText(file.name, text);
        if (!count) {
          toast(`${file.name} 中没有可用卡片`);
          continue;
        }
        imported += count;
      } catch (_) {
        toast(`无法读取 ${file.name}`);
      }
    }

    saveState();
    renderDashboard();
    if (imported) toast(`已生成 ${imported} 张卡片`);
    $("file-input").value = "";
  }

  function addDeckFromText(name, text) {
    const contents = splitCards(text);
    if (!contents.length) return 0;
    const deckId = uid("deck");
    state.decks.push({ id: deckId, name, createdAt: Date.now() });
    contents.forEach((content, index) => {
      state.cards.push({
        id: uid("card"), deckId, content, order: index,
        status: "unknown", rememberStreak: 0, reviews: 0,
      });
    });
    return contents.length;
  }

  async function loadBundledFiles() {
    if (state.decks.length || !Array.isArray(window.BUNDLED_FILES)) return;
    let imported = 0;
    for (const item of window.BUNDLED_FILES) {
      try {
        const response = await fetch(encodeURIComponent(item.file));
        if (!response.ok) throw new Error("read failed");
        imported += addDeckFromText(item.name, await response.text());
      } catch (_) {
        toast(`预置文件 ${item.name} 载入失败`);
      }
    }
    saveState();
    renderDashboard();
    if (imported) toast(`已载入 ${window.BUNDLED_FILES.length} 个预置文件，共 ${imported} 张卡片`);
  }

  function deckCards(deckId) {
    return state.cards.filter((card) => card.deckId === deckId);
  }

  function renderDashboardResume() {
    const button = $("resume-study-button");
    const english = state.language === "en";
    const names = new Map(state.decks.map((deck) => [deck.id, deck.name]));
    let latest;
    function consider(deckId, mode, resume, fastMode = null) {
      const saved = state.activeSessions[sessionKey(deckId, mode, fastMode)];
      if (!saved || !saved.queue || !saved.queue.length || saved.roundFinished || saved.batchFinished) return;
      if (latest && latest.savedAt >= (Number(saved.savedAt) || 0)) return;
      latest = { name: deckId ? names.get(deckId) : tr("allCards"), savedAt: Number(saved.savedAt) || 0, open: () => resume(saved) };
    }
    consider(null, "normal", (saved) => startStudy(null, saved.knownTarget || state.learningTarget));
    for (const { id } of state.decks) {
      consider(id, "normal", (saved) => startStudy(id, saved.knownTarget || state.learningTarget));
      consider(id, "combined", (saved) => startCombinedStudy(id, saved.knownTarget || state.combinedKnownTarget, saved.groupSize || state.combinedGroupSize));
      consider(id, "knownReview", () => startKnownReview(id));
      consider(id, "screenStrengthen", () => startPipeline(id));
      consider(id, "easyReview", () => startEasyReview(id, false), false);
      consider(id, "easyReview", () => startEasyReview(id, true), true);
      consider(id, "easyReview", (saved) => startEasyReview(id, Boolean(saved.fastMode)));
    }
    const nextCard = state.cards.find((card) => card.status !== "known" && names.has(card.deckId));
    button.hidden = !latest && !nextCard;
    if (button.hidden) return;
    button.querySelector("strong").textContent = latest
      ? (english ? "Resume study" : "继续背诵") : (english ? "Start learning" : "开始新学");
    button.querySelector("small").textContent = latest ? latest.name : names.get(nextCard.deckId);
    button.onclick = safeAction(latest ? latest.open : () => openCombinedSettings(nextCard.deckId));
  }

  function renderDashboard() {
    const total = state.cards.length;
    const known = state.cards.filter((card) => card.status === "known").length;
    const unknown = total - known;
    $("stat-unknown").textContent = unknown;
    $("stat-known").textContent = known;
    $("stat-rate").textContent = total ? Math.round(known / total * 100) + "%" : "0%";
    $("export-current-button").disabled = state.decks.length === 0;
    $("start-all-button").disabled = unknown === 0;
    const savedAllSession = state.activeSessions[sessionKey(null)];
    $("start-all-button").textContent = savedAllSession && savedAllSession.queue && savedAllSession.queue.length
      ? `${tr("continueLearn")}${state.language === "en" ? " all" : "全部学习"}`
      : tr("startAll");

    const list = $("deck-list");
    list.innerHTML = "";
    if (!state.decks.length) $("dashboard-view").style.paddingBottom = "";
    state.decks.forEach((deck) => {
      const cards = deckCards(deck.id);
      const deckKnown = cards.filter((card) => card.status === "known").length;
      const savedSession = state.activeSessions[sessionKey(deck.id)];
      const savedReview = state.activeSessions[sessionKey(deck.id, "knownReview")];
      const hasSavedSession = Boolean(savedSession && savedSession.queue && savedSession.queue.length);
      const hasSavedReview = Boolean(savedReview && savedReview.queue && savedReview.queue.length);
      const row = document.createElement("article");
      row.className = "deck-row";
      const cardSummary = androidApp && state.language !== "en"
        ? `待学 ${cards.length - deckKnown} 张 · 共 ${cards.length} 张`
        : state.language === "en"
        ? `${cards.length} cards · ${cards.length - deckKnown} to learn`
        : `${cards.length} 张卡片 · ${cards.length - deckKnown} 张待学习`;
      row.innerHTML = `
        <div class="deck-name">
          <div><h3></h3><p>${cardSummary}</p></div>
        </div>
        <div class="deck-actions">
          <button class="deck-delete" type="button">${tr("delete")}</button>
          <button class="deck-reset" type="button">${tr("reset")}</button>
          <button class="deck-export" type="button">${tr("exportWords")}</button>
          <button class="deck-review" type="button">${hasSavedReview ? tr("continueReview") : tr("review")}</button>
          <button class="deck-easy" type="button">${tr("easy")}</button>
          <button class="deck-combined" type="button">${tr("groupMode")}</button>
          <button class="deck-start" type="button">${hasSavedSession ? tr("continueLearn") : tr("learn")}</button>
        </div>`;
      row.querySelector("h3").textContent = deck.name;
      row.querySelector(".deck-start").addEventListener("click", safeAction(() => openStudySettings(deck.id)));
      row.querySelector(".deck-delete").addEventListener("click", () => deleteDeck(deck.id));
      row.querySelector(".deck-reset").addEventListener("click", () => resetDeck(deck.id));
      row.querySelector(".deck-export").addEventListener("click", safeAction(() => exportDeckWords(deck.id)));
      row.querySelector(".deck-review").addEventListener("click", safeAction(() => startKnownReview(deck.id)));
      row.querySelector(".deck-easy").addEventListener("click", safeAction(() => openEasyWords(deck.id)));
      row.querySelector(".deck-combined").addEventListener("click", safeAction(() => openCombinedSettings(deck.id)));
      configureDeckRow(row, deck.id);
      list.appendChild(row);
    });

    $("empty-state").hidden = state.decks.length > 0;
    list.hidden = state.decks.length === 0;
    if (androidApp) renderDashboardResume();
  }

  function makeButton(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", action);
    return button;
  }

  function makeMenu(label, items, inline = false) {
    const menu = document.createElement("details");
    menu.className = inline ? "app-menu app-menu-inline" : "app-menu";
    const summary = document.createElement("summary");
    summary.textContent = label;
    const panel = document.createElement("div");
    panel.className = "app-menu-items";
    panel.append(...items);
    panel.addEventListener("click", (event) => {
      if (event.target.closest("button")) menu.open = false;
    });
    if (androidApp) {
      const dismiss = document.createElement("span");
      dismiss.className = "app-menu-backdrop";
      dismiss.setAttribute("aria-hidden", "true");
      dismiss.addEventListener("click", () => { menu.open = false; });
      menu.append(summary, dismiss, panel);
      return menu;
    }
    menu.append(summary, panel);
    return menu;
  }

  function configureDeckRow(row, deckId) {
    const english = state.language === "en";
    const actions = row.querySelector(".deck-actions");
    const start = row.querySelector(".deck-combined");
    start.textContent = english ? "Learn" : "新学";
    const practice = document.createElement("div");
    practice.className = "deck-practice";
    practice.setAttribute("role", "group");
    practice.setAttribute("aria-label", english ? "Study modes" : "学习模式");
    practice.append(start,
      makeButton(english ? "Review" : "复习", safeAction(() => openEasyReviewSettings("pipeline", deckId))),
      makeButton(english ? "Quick review" : "速刷", safeAction(() => openEasyReviewSettings(true, deckId))));
    const review = row.querySelector(".deck-review");
    review.textContent = english ? "Shuffle known words" : "随机刷熟词";
    actions.append(practice, makeMenu(english ? "More" : "更多", [
      row.querySelector(".deck-start"), review, row.querySelector(".deck-easy"),
      row.querySelector(".deck-export"), row.querySelector(".deck-reset"), row.querySelector(".deck-delete"),
    ], true));
  }

  function setupAppLayout() {
    const homeMenu = makeMenu("⋯", [
      $("start-all-button"), $("export-current-button"), $("backup-button"), $("restore-button"),
      $("language-settings-button"), document.querySelector(".format-help"),
    ]);
    homeMenu.querySelector("summary").setAttribute("aria-label", "更多词库操作 / More library actions");
    document.querySelector(".topbar-actions").appendChild(homeMenu);

    const fontControls = document.createElement("div");
    fontControls.className = "font-controls";
    [-10, 10].forEach((step) => {
      const button = makeButton(step < 0 ? "−" : "+", () => {
        const kind = isReviewWordCard() ? "word" : "sentence";
        state.studyFont[kind] = Math.min(180, Math.max(40, studyFontScale(kind) + step));
        updateStudyFont();
        saveState(null, false);
      });
      button.setAttribute("aria-label", step < 0 ? "缩小字号 / Decrease font size" : "放大字号 / Increase font size");
      fontControls.appendChild(button);
    });
    $("study-progress").before(fontControls);
    const studyMenu = makeMenu("⋯", [
      $("study-timer"), $("tts-toggle-button"), document.querySelector(".tts-speed-control"), $("finish-button"),
    ]);
    studyMenu.querySelector("summary").setAttribute("aria-label", "更多背诵操作 / More study actions");
    document.querySelector(".study-header-actions").appendChild(studyMenu);

    const stage = document.querySelector(".study-stage");
    studyScroll = document.createElement("div");
    studyScroll.className = "study-scroll";
    studyScroll.appendChild($("flashcard"));
    stage.append(studyScroll, document.querySelector(".mask-controls"));
    if (androidApp) {
      $("study-kind-title").hidden = false;
      $("complete-back-button").hidden = false;
      $("complete-back-button").addEventListener("click", goHome);
      const syncHeader = document.createElement("header");
      syncHeader.className = "nutstore-header";
      $("sync-title").before(syncHeader);
      syncHeader.append($("sync-title"), $("sync-close"));
      let indicatorTimer;
      const indicator = $("sentence-scroll-indicator");
      studyScroll.addEventListener("scroll", () => {
        const height = studyScroll.clientHeight;
        const overflow = studyScroll.scrollHeight - height;
        if ($("flashcard").classList.contains("word-card") || overflow <= 1) {
          indicator.hidden = true;
          return;
        }
        const thumb = Math.max(14, height * height / studyScroll.scrollHeight);
        indicator.style.height = `${thumb}px`;
        indicator.style.top = `${(height - thumb) * studyScroll.scrollTop / overflow}px`;
        indicator.hidden = false;
        clearTimeout(indicatorTimer);
        indicatorTimer = setTimeout(() => { indicator.hidden = true; }, 640);
      });
    }
    document.querySelector(".study-controls").append($("forgot-button"), $("undo-button"), $("remember-button"));
    window.addEventListener("resize", updateStudyFont);
    if (document.fonts) document.fonts.ready.then(updateStudyFont);
    document.addEventListener("click", (event) => {
      document.querySelectorAll(".app-menu[open]").forEach((menu) => {
        if (!menu.contains(event.target)) menu.open = false;
      });
    });
  }

  function studyFontScale(kind) {
    return Math.min(180, Math.max(40, Number(state.studyFont[kind]) || 100));
  }

  function updateStudyFont() {
    if ($("study-view").hidden) return;
    const flashcard = $("flashcard");
    flashcard.style.setProperty("--sentence-scale", studyFontScale("sentence") / 100);
    if (!flashcard.classList.contains("word-card")) return;
    const content = $("card-content");
    const available = content.clientWidth - 1;
    if (available <= 0 || !studyScroll.clientHeight) return;
    const base = Math.min(available * .32, studyScroll.clientHeight * .62);
    const preferred = Math.max(16, androidApp ? base : Math.min(220, base)) * studyFontScale("word") / 100;
    const apply = (size) => flashcard.style.setProperty("--word-size", size + "px");
    const tokens = Array.from(content.querySelectorAll(".word-token"));
    const fits = () => tokens.every((token) => token.getBoundingClientRect().width <= available);
    apply(preferred);
    if (fits()) return;
    let small = .25;
    let large = preferred;
    for (let step = 0; step < 12; step += 1) {
      const trial = (small + large) / 2;
      apply(trial);
      if (fits()) small = trial;
      else large = trial;
    }
    apply(small);
  }

  function renderStudyWord(item, content, details) {
    const words = item.word.trim().split(/\s+/);
    content.textContent = "";
    words.forEach((word, index) => {
      if (index) content.appendChild(document.createTextNode(" "));
      const token = document.createElement("span");
      token.className = "word-token";
      token.textContent = word;
      content.appendChild(token);
    });
    const answer = String(item.fullAnswer || "");
    const slash = answer.indexOf("/");
    const end = slash < 0 ? -1 : answer.indexOf("/", slash + 1);
    const phonetic = document.createElement("span");
    phonetic.className = "word-phonetic";
    phonetic.textContent = end < 0 ? "" : answer.slice(slash, end + 1);
    const gloss = document.createElement("span");
    gloss.className = "word-gloss";
    gloss.textContent = slash < 0
      ? (state.language === "en" ? "No definition available" : "暂无释义")
      : answer.slice(end < 0 ? slash + 1 : end + 1).trim();
    details.textContent = "";
    details.append(phonetic, gloss);
    setWordDetailsVisibility(Boolean(item.detailsRevealed));
  }

  function setWordDetailsVisibility(revealed) {
    const details = $("word-details");
    details.hidden = false;
    details.setAttribute("aria-hidden", String(!revealed));
  }

  function handleStudyDecision(key) {
    if (studyModalIsOpen() || !currentCard() || session.transitioning) return;
    if (pendingDecision === key) {
      pendingDecision = null;
      performStudyControl(key);
      return;
    }
    pendingDecision = key;
    setMask(true);
    configureDecisionControls();
  }

  function deleteDeck(deckId) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck || !confirm(`确定删除“${deck.name}”及其所有学习记录吗？`)) return;
    state.decks = state.decks.filter((item) => item.id !== deckId);
    state.cards = state.cards.filter((card) => card.deckId !== deckId);
    delete state.activeSessions[sessionKey(deckId)];
    delete state.activeSessions[sessionKey(deckId, "knownReview")];
    delete state.activeSessions[sessionKey(deckId, "easyReview")];
    delete state.activeSessions[sessionKey(deckId, "easyReview", true)];
    delete state.activeSessions[sessionKey(deckId, "easyReview", false)];
    delete state.activeSessions[sessionKey(deckId, "screenStrengthen")];
    delete state.activeSessions[sessionKey(deckId, "combined")];
    delete state.wordForgetCounts[deckId];
    delete state.easyWordStates[deckId];
    delete state.easyWordProgress[deckId];
    delete state.easyReviewSettings[deckId];
    if (state.pipelineSettings) delete state.pipelineSettings[deckId];
    delete state.activeSessions[sessionKey(null)];
    saveState({ kind: "deleteDeck", deck: deckId });
    renderDashboard();
    toast("已删除卡片文件");
  }

  function resetDeck(deckId) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck || !confirm(`确定重置“${deck.name}”的全部学习进度吗？卡片内容会保留。`)) return;
    deckCards(deckId).forEach((card) => {
      card.status = "unknown";
      card.rememberStreak = 0;
      card.reviews = 0;
    });
    delete state.activeSessions[sessionKey(deckId)];
    delete state.activeSessions[sessionKey(deckId, "knownReview")];
    delete state.activeSessions[sessionKey(deckId, "easyReview")];
    delete state.activeSessions[sessionKey(deckId, "easyReview", true)];
    delete state.activeSessions[sessionKey(deckId, "easyReview", false)];
    delete state.activeSessions[sessionKey(deckId, "screenStrengthen")];
    delete state.activeSessions[sessionKey(deckId, "combined")];
    delete state.wordForgetCounts[deckId];
    delete state.easyWordStates[deckId];
    delete state.easyWordProgress[deckId];
    delete state.easyReviewSettings[deckId];
    if (state.pipelineSettings) delete state.pipelineSettings[deckId];
    delete state.activeSessions[sessionKey(null)];
    saveState({ kind: "resetDeck", deck: deckId });
    renderDashboard();
    toast("学习进度已重置");
  }

  function exportDeckWords(deckId) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck) return;
    const words = [];
    const seen = new Set();
    const pattern = /\{\{([\s\S]*?)\}\}/g;

    deckCards(deckId)
      .slice()
      .sort((a, b) => a.order - b.order)
      .forEach((card) => {
        let match;
        pattern.lastIndex = 0;
        while ((match = pattern.exec(card.content)) !== null) {
          const word = englishPart(match[1].trim());
          const key = normalizedSpelling(word);
          if (word && !seen.has(key)) {
            seen.add(key);
            words.push(word);
          }
        }
      });

    if (!words.length) {
      toast("该文件中没有可导出的生词");
      return;
    }

    const content = "\uFEFF" + words.join("\r\n");
    const baseName = deck.name.replace(/\.txt$/i, "");
    const fileName = `${baseName}-生词.txt`;
    if (window.AndroidFileBridge && typeof window.AndroidFileBridge.saveTextFile === "function") {
      window.AndroidFileBridge.saveTextFile(fileName, "text/plain", content);
      toast("请选择生词文件的保存位置");
      return;
    }

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`已导出 ${words.length} 个生词或词组`);
  }

  function exportDeckFileName(deckName) {
    const baseName = String(deckName || "卡片")
      .replace(/\.txt$/i, "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/[. ]+$/g, "") || "卡片";
    return `${baseName}-导出.txt`;
  }

  function currentDeckText(deckId) {
    const contents = deckCards(deckId)
      .slice()
      .sort((left, right) => left.order - right.order)
      .map((card) => String(card.content || ""));
    return "\uFEFF" + contents.join("\r\n===\r\n");
  }

  function crc32(bytes) {
    if (!crc32.table) {
      crc32.table = Array.from({ length: 256 }, (_, value) => {
        let current = value;
        for (let bit = 0; bit < 8; bit += 1) {
          current = (current & 1) ? (0xedb88320 ^ (current >>> 1)) : (current >>> 1);
        }
        return current >>> 0;
      });
    }
    let value = 0xffffffff;
    bytes.forEach((byte) => { value = crc32.table[(value ^ byte) & 0xff] ^ (value >>> 8); });
    return (value ^ 0xffffffff) >>> 0;
  }

  function zipDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear());
    return {
      time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
      date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    };
  }

  function joinByteArrays(parts) {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const output = new Uint8Array(total);
    let offset = 0;
    parts.forEach((part) => {
      output.set(part, offset);
      offset += part.length;
    });
    return output;
  }

  function createZipArchive(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    const timestamp = zipDateTime();
    let localOffset = 0;

    files.forEach((file) => {
      const nameBytes = encoder.encode(file.name);
      const dataBytes = encoder.encode(file.content);
      const checksum = crc32(dataBytes);
      const localHeader = new Uint8Array(30);
      const localView = new DataView(localHeader.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, timestamp.time, true);
      localView.setUint16(12, timestamp.date, true);
      localView.setUint32(14, checksum, true);
      localView.setUint32(18, dataBytes.length, true);
      localView.setUint32(22, dataBytes.length, true);
      localView.setUint16(26, nameBytes.length, true);
      localView.setUint16(28, 0, true);
      localParts.push(localHeader, nameBytes, dataBytes);

      const centralHeader = new Uint8Array(46);
      const centralView = new DataView(centralHeader.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, timestamp.time, true);
      centralView.setUint16(14, timestamp.date, true);
      centralView.setUint32(16, checksum, true);
      centralView.setUint32(20, dataBytes.length, true);
      centralView.setUint32(24, dataBytes.length, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint16(30, 0, true);
      centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true);
      centralView.setUint16(36, 0, true);
      centralView.setUint32(38, 0, true);
      centralView.setUint32(42, localOffset, true);
      centralParts.push(centralHeader, nameBytes);
      localOffset += localHeader.length + nameBytes.length + dataBytes.length;
    });

    const centralDirectory = joinByteArrays(centralParts);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(4, 0, true);
    endView.setUint16(6, 0, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, centralDirectory.length, true);
    endView.setUint32(16, localOffset, true);
    endView.setUint16(20, 0, true);
    return joinByteArrays([...localParts, centralDirectory, end]);
  }

  function updateDeckExportSelection() {
    const boxes = Array.from($("deck-export-list").querySelectorAll('input[type="checkbox"]'));
    const selected = boxes.filter((box) => box.checked).length;
    const selectAll = $("deck-export-select-all");
    selectAll.checked = boxes.length > 0 && selected === boxes.length;
    selectAll.indeterminate = selected > 0 && selected < boxes.length;
    $("deck-export-confirm-button").disabled = selected === 0;
  }

  function openDeckExportModal() {
    const list = $("deck-export-list");
    list.innerHTML = "";
    state.decks.forEach((deck) => {
      const row = document.createElement("label");
      row.className = "deck-export-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = deck.id;
      checkbox.addEventListener("change", updateDeckExportSelection);
      const name = document.createElement("span");
      name.className = "deck-export-name";
      name.textContent = deck.name;
      const count = document.createElement("span");
      count.className = "deck-export-count";
      count.textContent = cardCountText(deckCards(deck.id).length);
      row.append(checkbox, name, count);
      list.appendChild(row);
    });
    if (!state.decks.length) {
      const empty = document.createElement("div");
      empty.className = "deck-export-empty";
      empty.textContent = tr("noExport");
      list.appendChild(empty);
    }
    $("deck-export-select-all").checked = false;
    $("deck-export-select-all").indeterminate = false;
    updateDeckExportSelection();
    $("deck-export-modal").hidden = false;
  }

  function closeDeckExportModal() {
    $("deck-export-modal").hidden = true;
  }

  function confirmDeckExport() {
    const selectedIds = Array.from($("deck-export-list").querySelectorAll('input[type="checkbox"]:checked'))
      .map((box) => box.value);
    if (!selectedIds.length) {
      toast(tr("selectOne"));
      return;
    }

    const usedNames = new Map();
    const files = selectedIds.map((deckId) => {
      const deck = state.decks.find((item) => item.id === deckId);
      let name = exportDeckFileName(deck ? deck.name : "卡片");
      const key = name.toLocaleLowerCase();
      const duplicateNumber = (usedNames.get(key) || 0) + 1;
      usedNames.set(key, duplicateNumber);
      if (duplicateNumber > 1) name = name.replace(/-导出\.txt$/i, `-${duplicateNumber}-导出.txt`);
      return { name, content: currentDeckText(deckId) };
    });
    const zipBytes = createZipArchive(files);
    const blob = new Blob([zipBytes], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `当前卡片文件-${new Date().toISOString().slice(0, 10)}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    closeDeckExportModal();
    toast(tr("groupExported", { n: files.length }));
  }

  function serializeBackup() {
    const { __sync, __driveProfile, ...portableState } = state;
    const payload = {
      format: "memorize-anki-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      data: portableState,
    };
    return JSON.stringify(payload, null, 2);
  }

  function downloadBackup() {
    const date = new Date().toISOString().slice(0, 10);
    saveBackupFile(`记忆卡片-完整备份-${date}.json`, serializeBackup());
    if (!androidApp) toast(`已备份 ${state.decks.length} 本词库、${state.cards.length} 张卡片`);
  }

  function saveBackupFile(fileName, json) {
    if (window.AndroidFileBridge && typeof window.AndroidFileBridge.saveBackup === "function") {
      window.AndroidFileBridge.saveBackup(fileName, json);
      toast("请选择备份文件的保存位置");
      return;
    }

    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function validateBackup(candidate) {
    if (!candidate || !Array.isArray(candidate.decks) || !Array.isArray(candidate.cards)) {
      throw new Error("备份文件缺少词库或卡片数据");
    }
    const restored = JSON.parse(JSON.stringify(candidate));
    const deckIds = new Set();
    restored.decks.forEach((deck) => {
      if (!deck || typeof deck.id !== "string" || typeof deck.name !== "string" || deckIds.has(deck.id)) {
        throw new Error("备份中的词库数据无效");
      }
      deckIds.add(deck.id);
    });
    const cardIds = new Set();
    restored.cards.forEach((card) => {
      if (
        !card ||
        typeof card.id !== "string" ||
        typeof card.deckId !== "string" ||
        typeof card.content !== "string" ||
        !deckIds.has(card.deckId) ||
        cardIds.has(card.id)
      ) {
        throw new Error("备份中的卡片数据无效");
      }
      cardIds.add(card.id);
      card.status = card.status === "known" ? "known" : "unknown";
      card.rememberStreak = Math.max(0, Number(card.rememberStreak) || 0);
      card.reviews = Math.max(0, Number(card.reviews) || 0);
    });
    if (!restored.activeSessions || typeof restored.activeSessions !== "object" || Array.isArray(restored.activeSessions)) {
      restored.activeSessions = {};
    }
    return restored;
  }

  function restoreBackupText(rawText) {
    try {
      const parsed = JSON.parse(String(rawText || "").replace(/^\uFEFF/, ""));
      if (parsed.format && parsed.format !== "memorize-anki-backup") throw new Error("不是记忆卡片备份文件");
      const restored = validateBackup(parsed.data || parsed);
      const confirmed = confirm(
        `将恢复 ${restored.decks.length} 本词库、${restored.cards.length} 张卡片。\n\n` +
        (sync && sync.meta ? "恢复后将暂停设备同步，恢复的数据保留在本机。\n" : "") +
        "当前浏览器中的全部数据将被替换，是否继续？"
      );
      if (!confirmed) return;

      stopCardSpeech();
      session = null;
      if (sync) sync.detach();
      const remembered = state.__driveProfile;
      delete restored.__sync;
      delete restored.__driveProfile;
      Object.keys(state).forEach((key) => delete state[key]);
      Object.assign(state, restored);
      if (remembered) state.__driveProfile = remembered;
      ensureLearningTarget();
      ensureTtsSetting();
      ensureWordForgetCounts();
      ensureEasyWordStates();
      ensureEasyReviewData();
      ensureStudyFontSettings();
      ensureLanguageSetting();
      saveState();
      renderDashboard();
      updateTtsButton();
      updateTtsRateControl();
      showView($("dashboard-view"));
      toast(`恢复完成：${state.decks.length} 本词库、${state.cards.length} 张卡片`);
    } catch (error) {
      toast(`恢复失败：${error.message || "文件无法读取"}`);
    }
  }

  async function restoreBackup(file) {
    if (!file) return;
    try {
      restoreBackupText(await file.text());
    } catch (error) {
      toast(`恢复失败：${error.message || "文件无法读取"}`);
    } finally {
      $("restore-file-input").value = "";
    }
  }

  function chooseBackupFile() {
    if (window.AndroidFileBridge && typeof window.AndroidFileBridge.openBackup === "function") {
      window.AndroidFileBridge.openBackup();
      return;
    }
    $("restore-file-input").click();
  }

  window.onNativeBackupSelected = restoreBackupText;
  window.onNativeFileSaved = (fileName) => {
    toast(`已保存：${fileName || "文件"}`);
  };
  window.onNativeFileError = (message) => {
    toast(`文件操作失败：${message || "无法访问文件"}`);
  };

  function shuffle(items) {
    const result = items.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
    }
    return result;
  }

  function knownWordItems(deckId) {
    return knownWordItemsFromCards(deckCards(deckId).filter((card) => card.status === "known"));
  }

  function deckForgetCounts(deckId) {
    if (!state.wordForgetCounts[deckId] || typeof state.wordForgetCounts[deckId] !== "object") {
      state.wordForgetCounts[deckId] = {};
    }
    return state.wordForgetCounts[deckId];
  }

  function wordForgetCount(deckId, wordKey) {
    return Math.max(0, Number(deckForgetCounts(deckId)[wordKey]) || 0);
  }

  function setWordForgetCount(deckId, wordKey, count) {
    deckForgetCounts(deckId)[wordKey] = Math.max(0, Number(count) || 0);
  }

  function easyWordItems(deckId) {
    return knownWordItems(deckId).sort((left, right) => (
      wordForgetCount(deckId, right.key) - wordForgetCount(deckId, left.key)
      || left.key.localeCompare(right.key)
    ));
  }

  function knownWordItemsFromCards(cards) {
    const occurrencesByWord = new Map();
    cards.forEach((card) => {
        const pattern = /\{\{([\s\S]*?)\}\}/g;
        let match;
        let clozeIndex = 0;
        while ((match = pattern.exec(card.content)) !== null) {
          const fullAnswer = match[1].trim();
          const word = englishPart(fullAnswer);
          const key = normalizedSpelling(word);
          if (word && key) {
            if (!occurrencesByWord.has(key)) occurrencesByWord.set(key, []);
            occurrencesByWord.get(key).push({
              word,
              fullAnswer,
              sourceCardId: card.id,
              clozeIndex,
            });
          }
          clozeIndex += 1;
        }
    });

    const selected = [];
    occurrencesByWord.forEach((occurrences, key) => {
      const occurrence = occurrences[Math.floor(Math.random() * occurrences.length)];
      const relationId = uid("known-word");
      selected.push({
        type: "word",
        id: `${relationId}-word`,
        relationId,
        key,
        ...occurrence,
      });
    });
    return shuffle(selected);
  }

  function startKnownReview(deckId) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck) return;
    const saved = state.activeSessions[sessionKey(deckId, "knownReview")];
    const sourceCardIds = new Set(deckCards(deckId).map((card) => card.id));
    const savedQueue = saved && Number(saved.logicVersion) >= 2 && Array.isArray(saved.queue)
      ? saved.queue.filter((item) => item && (item.type === "word" || item.type === "sentence") && sourceCardIds.has(item.sourceCardId))
      : [];
    const isResuming = savedQueue.length > 0;
    const queue = isResuming ? savedQueue : knownWordItems(deckId);
    if (!queue.length) {
      toast("当前词库没有可复习的熟词");
      return;
    }
    session = isResuming ? {
      ...saved,
      mode: "knownReview",
      deckId,
      deckName: `${deck.name} · 熟词复习`,
      queue,
      completed: Math.max(0, Number(saved.completed) || 0),
      remembered: Math.max(0, Number(saved.remembered) || 0),
      forgotten: Math.max(0, Number(saved.forgotten) || 0),
      revealed: false,
      transitioning: false,
      history: [],
      activeStudyMs: Math.max(0, Number(saved.activeStudyMs) || 0),
      knownTarget: 1,
    } : {
      mode: "knownReview",
      deckId,
      deckName: `${deck.name} · 熟词复习`,
      queue,
      initialCount: queue.length,
      completed: 0,
      remembered: 0,
      forgotten: 0,
      revealed: false,
      transitioning: false,
      history: [],
      currentDraft: null,
      activeStudyMs: 0,
      knownTarget: 1,
    };
    persistSession();
    $("study-deck-name").textContent = session.deckName;
    showView($("study-view"));
    startStudyTimer();
    lastRenderedReviewType = null;
    renderCard();
    toast(isResuming ? "已从上次中断的位置继续熟词复习" : `已随机生成 ${queue.length} 张熟词卡`);
  }

  function openEasyWords(deckId) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck) return;
    const items = easyWordItems(deckId);
    if (!items.length) {
      toast("当前词库没有可复习的熟词");
      return;
    }
    pendingEasyDeckId = deckId;
    const list = $("easy-words-list");
    list.innerHTML = "";
    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "easy-words-row";
      row.setAttribute("role", "row");
      const word = document.createElement("span");
      word.setAttribute("role", "cell");
      word.textContent = item.word;
      const count = document.createElement("strong");
      count.setAttribute("role", "cell");
      count.textContent = String(wordForgetCount(deckId, item.key));
      row.append(word, count);
      list.appendChild(row);
    });
    const savedFast = state.activeSessions[sessionKey(deckId, "easyReview", true)];
    const savedCombo = state.activeSessions[sessionKey(deckId, "easyReview", false)];
    const savedPipeline = state.activeSessions[sessionKey(deckId, "screenStrengthen")];
    const legacy = state.activeSessions[sessionKey(deckId, "easyReview")];
    const pendingCount = items.filter((item) => easyWordStatus(deckId, item.key) === "unknown").length;
    const canResumeFast = Boolean((savedFast && (Array.isArray(savedFast.queue) && savedFast.queue.length || savedFast.roundFinished))
      || (legacy && legacy.fastMode && Array.isArray(legacy.queue) && legacy.queue.length));
    const canResumeCombo = Boolean((savedCombo && (Array.isArray(savedCombo.queue) && savedCombo.queue.length || savedCombo.roundFinished))
      || (legacy && !legacy.fastMode && Array.isArray(legacy.queue) && legacy.queue.length));
    $("easy-words-description").textContent = state.language === "en"
      ? `${deck.name} · ${items.length} words/phrases, ${pendingCount} unknown. Ordered by forget count.`
      : `${deck.name} · 共 ${items.length} 个单词/词组，${pendingCount} 个 unknown，按累计遗忘次数从高到低排列。`;
    $("easy-words-start-button").textContent = canResumeCombo ? tr("easyComboResume") : tr("easyComboStart");
    $("easy-words-fast-button").textContent = canResumeFast ? tr("easyFastResume") : tr("easyFastStart");
    $("easy-words-pipeline-button").textContent = savedPipeline && ((Array.isArray(savedPipeline.queue) && savedPipeline.queue.length) || savedPipeline.batchFinished)
      ? (state.language === "en" ? "Continue screening and strengthening" : "继续筛选后强化")
      : (state.language === "en" ? "Screen then strengthen" : "筛选后强化");
    $("easy-words-start-button").disabled = pendingCount === 0;
    $("easy-words-fast-button").disabled = pendingCount === 0;
    $("easy-words-pipeline-button").disabled = pendingCount === 0;
    $("easy-words-modal").hidden = false;
    $(pendingCount ? "easy-words-start-button" : "easy-words-reset-button").focus();
  }

  function resetEasyWordStates() {
    const deckId = pendingEasyDeckId;
    if (!deckId) return;
    const message = state.language === "en"
      ? "Reset difficult-word status and progress? Defaults: both targets 1, quick round 30 words, combined group 4 words. Forget counts will not change."
      : "是否重置易忘词状态与记忆进度？设置恢复为两个目标均 1、速刷每轮 30 词、组合每组 4 词。遗忘次数不会变化。";
    if (!confirm(message)) return;
    delete state.easyWordStates[deckId];
    delete state.easyWordProgress[deckId];
    delete state.easyReviewSettings[deckId];
    delete state.activeSessions[sessionKey(deckId, "easyReview")];
    delete state.activeSessions[sessionKey(deckId, "easyReview", true)];
    delete state.activeSessions[sessionKey(deckId, "easyReview", false)];
    delete state.activeSessions[sessionKey(deckId, "screenStrengthen")];
    if (state.pipelineSettings) delete state.pipelineSettings[deckId];
    saveState({ kind: "resetEasy", deck: deckId });
    openEasyWords(deckId);
  }

  function closeEasyWords() {
    $("easy-words-modal").hidden = true;
    pendingEasyDeckId = null;
  }

  function confirmEasyWords() {
    openEasyReviewSettings(false);
  }

  function confirmEasyWordsFast() {
    openEasyReviewSettings(true);
  }

  function confirmEasyWordsPipeline() {
    openEasyReviewSettings("pipeline");
  }

  function openEasyReviewSettings(fastMode, directDeckId = null) {
    const deckId = directDeckId || pendingEasyDeckId;
    if (!deckId) return;
    const count = easyWordItems(deckId).filter((item) => easyWordStatus(deckId, item.key) === "unknown").length;
    if (!count && !directDeckId) return;
    pendingEasyDeckId = deckId;
    easyFromDashboard = Boolean(directDeckId);
    pendingEasyMode = fastMode;
    const settings = fastMode === "pipeline" ? pipelineSettings(deckId) : easyModeSettings(deckId, fastMode);
    $("easy-review-target").value = String(Math.max(1, Math.min(10, Number(settings.n) || 1)));
    const maxSize = Math.max(count, fastMode ? 30 : 4, Number(settings.m) || 0);
    $("easy-review-size").max = String(maxSize);
    $("easy-review-size").value = String(Math.max(1, Number(settings.m) || (fastMode ? 30 : 4)));
    $("easy-review-size-max").textContent = String(maxSize);
    updateEasyReviewSettingsLabels();
    $("easy-review-settings-confirm").disabled = count === 0;
    if (!count) $("easy-review-size-hint").textContent = state.language === "en"
      ? "No difficult words to review in this deck."
      : "本词库暂无待复习的易忘词。";
    $("easy-words-modal").hidden = true;
    $("easy-review-settings-modal").hidden = false;
    $("easy-review-target").focus();
  }

  function updateEasyReviewSettingsLabels() {
    const fastMode = pendingEasyMode === true;
    const pipeline = pendingEasyMode === "pipeline";
    const english = state.language === "en";
    $("easy-review-settings-eyebrow").textContent = tr("easy");
    $("easy-review-settings-title").textContent = pipeline ? (english ? "Screen then strengthen" : "筛选后强化") : (fastMode ? tr("easyFastStart") : tr("easyComboStart"));
    $("easy-review-target").closest(".combined-setting-block").querySelector("label").textContent = pipeline
      ? (english ? "Screening checks / reinforcement target" : "筛选次数 / 强化掌握目标")
      : (english ? "Mastery target / marks per word per round" : "掌握目标 / 每词每轮最多标记次数");
    $("easy-review-target-hint").textContent = pipeline
      ? (english ? "All screening answers must be remembered; difficult words then need this many remembers in reinforcement." : "筛选阶段须全部记住；难词强化阶段记住达到此数即掌握。")
      : (english ? "Memory progress reaching this value marks a word known." : "记忆进度达到该数即掌握。");
    $("easy-review-size").closest(".combined-setting-block").querySelector("label").textContent = english ? (fastMode || pipeline ? "Words per batch" : "Words per group") : (fastMode || pipeline ? "每批单词数" : "每组单词数");
    const savedPipeline = pipeline && pendingEasyDeckId && state.activeSessions[sessionKey(pendingEasyDeckId, "screenStrengthen")];
    $("easy-review-size-hint").textContent = pipeline && savedPipeline && !savedPipeline.batchFinished && savedPipeline.queue.length
      ? (english ? "Changing settings restarts the unfinished batch; mastered words and forget counts remain." : "修改设置会重新开始未完成的本批；已掌握词和遗忘次数保留。")
      : (english ? "If fewer words remain, all remaining words are used." : "剩余词不足设定数量时，取剩余全部。");
    $("easy-review-target-value").textContent = $("easy-review-target").value;
    $("easy-review-size-value").textContent = $("easy-review-size").value;
    $("easy-review-settings-cancel").textContent = tr("cancel");
    $("easy-review-settings-confirm").textContent = tr("start");
    $("easy-review-settings-close").setAttribute("aria-label", tr("close"));
  }

  function closeEasyReviewSettings() {
    $("easy-review-settings-modal").hidden = true;
    pendingEasyMode = null;
    if (easyFromDashboard) pendingEasyDeckId = null;
    else if (pendingEasyDeckId) $("easy-words-modal").hidden = false;
    easyFromDashboard = false;
  }

  function confirmEasyReviewSettings() {
    const deckId = pendingEasyDeckId;
    const fastMode = pendingEasyMode === true;
    const pipeline = pendingEasyMode === "pipeline";
    if (!deckId || $("easy-review-settings-confirm").disabled) return;
    const settings = pipeline ? pipelineSettings(deckId) : easyModeSettings(deckId, fastMode);
    const n = Number($("easy-review-target").value);
    const m = Number($("easy-review-size").value);
    if (!pipeline && Number(settings.n) !== n) {
      const progress = easyProgressMap(deckId, fastMode);
      Object.keys(progress).forEach((key) => { if (easyWordStatus(deckId, key) === "unknown") progress[key] = 0; });
    }
    if (Number(settings.n) !== n || Number(settings.m) !== m) {
      delete state.activeSessions[sessionKey(deckId, pipeline ? "screenStrengthen" : "easyReview", fastMode)];
      const legacyKey = sessionKey(deckId, "easyReview");
      if (!pipeline && state.activeSessions[legacyKey] && Boolean(state.activeSessions[legacyKey].fastMode) === fastMode) delete state.activeSessions[legacyKey];
    }
    settings.n = n;
    settings.m = m;
    saveState();
    $("easy-review-settings-modal").hidden = true;
    pendingEasyDeckId = null;
    pendingEasyMode = null;
    easyFromDashboard = false;
    if (pipeline) startPipeline(deckId);
    else startEasyReview(deckId, fastMode);
  }

  function startEasyReview(deckId, fastMode = false) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck) return;
    const settings = easyModeSettings(deckId, fastMode);
    const key = sessionKey(deckId, "easyReview", fastMode);
    let saved = state.activeSessions[key];
    const unknownItems = easyWordItems(deckId).filter((item) => easyWordStatus(deckId, item.key) === "unknown");
    if (!unknownItems.length) {
      toast("当前词库没有可复习的易忘词");
      return;
    }
    const legacyKey = sessionKey(deckId, "easyReview");
    const legacy = !saved && state.activeSessions[legacyKey];
    if (legacy && Boolean(legacy.fastMode) === fastMode && Array.isArray(legacy.queue) && legacy.queue.length) {
      const validKeys = new Set(unknownItems.map((item) => item.key));
      const core = [];
      legacy.queue.forEach((item) => {
        if (item && validKeys.has(item.key) && !core.includes(item.key) && core.length < settings.m) core.push(item.key);
      });
      saved = {
        ...legacy,
        queue: legacy.queue.filter((item) => item && core.includes(item.key)),
        easyCoreKeys: core,
        easyWaiting: unknownItems.filter((item) => !core.includes(item.key)),
        easyAttempts: {}, easyLastMarks: {}, easyRoundNumber: 1,
        roundFinished: false, logicVersion: 5,
      };
      state.activeSessions[key] = saved;
      delete state.activeSessions[legacyKey];
      saveState();
    }
    const sourceIds = new Set(deckCards(deckId).map((card) => card.id));
    const isResuming = Boolean(saved && Number(saved.logicVersion) >= 5 && !saved.roundFinished && Array.isArray(saved.queue) && Array.isArray(saved.easyCoreKeys));
    if (isResuming) {
      const validKeys = new Set(unknownItems.map((item) => item.key));
      session = {
        ...saved,
        mode: "easyReview", deckId, fastMode,
        queue: saved.queue.filter((item) => item && validKeys.has(item.key) && sourceIds.has(item.sourceCardId) && (!fastMode || item.type === "word")),
        easyCoreKeys: saved.easyCoreKeys.filter((wordKey) => validKeys.has(wordKey)),
        easyWaiting: (saved.easyWaiting || []).filter((item) => item && validKeys.has(item.key) && sourceIds.has(item.sourceCardId)),
        easyAttempts: { ...(saved.easyAttempts || {}) },
        easyLastMarks: { ...(saved.easyLastMarks || {}) },
        history: [], revealed: false, transitioning: false,
      };
      if (!session.queue.length && session.easyCoreKeys.length) {
        const itemByKey = new Map(unknownItems.map((item) => [item.key, item]));
        session.queue = session.easyCoreKeys.map((wordKey) => itemByKey.get(wordKey))
          .filter((item) => item && (Number(session.easyAttempts[item.key]) || 0) < settings.n);
      }
    } else {
      const carryKeys = saved && saved.roundFinished && Array.isArray(saved.easyCoreKeys)
        ? saved.easyCoreKeys.filter((wordKey) => unknownItems.some((item) => item.key === wordKey)) : [];
      const coreKeys = carryKeys.slice(0, settings.m);
      unknownItems.forEach((item) => { if (coreKeys.length < settings.m && !coreKeys.includes(item.key)) coreKeys.push(item.key); });
      const coreSet = new Set(coreKeys);
      const itemByKey = new Map(unknownItems.map((item) => [item.key, item]));
      const carryAttempts = saved && saved.roundFinished ? (saved.easyCarryAttempts || {}) : {};
      const carryMarks = saved && saved.roundFinished ? (saved.easyCarryMarks || {}) : {};
      session = {
        mode: "easyReview", deckId, fastMode,
        queue: coreKeys.map((wordKey) => itemByKey.get(wordKey)).filter((item) => item && (Number(carryAttempts[item.key]) || 0) < settings.n),
        easyCoreKeys: coreKeys,
        easyWaiting: unknownItems.filter((item) => !coreSet.has(item.key)),
        easyAttempts: { ...carryAttempts }, easyLastMarks: { ...carryMarks },
        easyRoundNumber: (Number(saved && saved.easyRoundNumber) || 0) + 1,
        roundFinished: false,
        initialCount: coreKeys.length, completed: 0, remembered: 0, forgotten: 0,
        currentDraft: null, activeStudyMs: Number(saved && saved.activeStudyMs) || 0,
        history: [], revealed: false, transitioning: false,
      };
    }
    session.deckName = `${deck.name} · ${fastMode ? "速刷" : "易忘词组合"}`;
    session.knownTarget = settings.n;
    persistSession();
    $("study-deck-name").textContent = session.deckName;
    showView($("study-view"));
    startStudyTimer();
    lastRenderedReviewType = null;
    renderCard();
    toast(isResuming ? "已从上次中断的位置继续复习" : `本轮 ${session.easyCoreKeys.length} 个单词，按遗忘次数排列`);
  }

  function startPipeline(deckId) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck) return;
    const settings = pipelineSettings(deckId);
    const key = sessionKey(deckId, "screenStrengthen");
    const saved = state.activeSessions[key];
    const items = easyWordItems(deckId).filter((item) => easyWordStatus(deckId, item.key) === "unknown");
    if (!items.length) { toast("当前词库没有待筛选的词"); return; }
    const resuming = Boolean(saved && !saved.batchFinished && Array.isArray(saved.queue) && saved.queue.length && Array.isArray(saved.pipelineBatch));
    if (resuming) {
      session = {
        ...saved, mode: "screenStrengthen", deckId,
        queue: saved.queue.map((item) => ({ ...item })),
        pipelineBatch: saved.pipelineBatch.map((item) => ({ ...item })),
        pipelineHard: saved.pipelineHard.slice(),
        pipelineScreenCounts: { ...saved.pipelineScreenCounts },
        pipelineProgress: { ...saved.pipelineProgress },
        history: [], revealed: false, transitioning: false,
      };
    } else {
      const batch = items.slice(0, settings.m);
      session = {
        mode: "screenStrengthen", phase: "screen", deckId,
        queue: batch.map((item) => ({ ...item })),
        pipelineBatch: batch.map((item) => ({ ...item })),
        pipelineHard: [], pipelineScreenCounts: {}, pipelineProgress: {},
        batchFinished: false, batchNumber: (Number(saved && saved.batchNumber) || 0) + 1,
        initialCount: batch.length, completed: 0, remembered: 0, forgotten: 0,
        currentDraft: null, activeStudyMs: Number(saved && saved.activeStudyMs) || 0,
        history: [], revealed: false, transitioning: false,
      };
    }
    session.knownTarget = settings.n;
    session.deckName = `${deck.name} · 筛选后强化`;
    persistSession();
    $("study-deck-name").textContent = session.deckName;
    showView($("study-view"));
    startStudyTimer();
    lastRenderedReviewType = null;
    renderCard();
    if (resuming) toast("已恢复筛选与强化进度");
  }

  function enterPipelineStrengthening() {
    session.phase = "strengthen";
    session.queue = session.pipelineBatch.filter((item) => session.pipelineHard.includes(item.key)
      && easyWordStatus(session.deckId, item.key) === "unknown").map((item) => reviewWordItem(item));
    session.currentDraft = null;
    persistSession();
    if (!session.queue.length) finishPipelineBatch();
    else { toast(`已筛出 ${session.pipelineHard.length} 个难词，开始原句强化`); renderCard(); }
  }

  function finishPipelineBatch() {
    session.batchFinished = true;
    session.queue = [];
    persistSession();
    finishSession();
  }

  function openCombinedSettings(deckId) {
    const cards = deckCards(deckId);
    if (!cards.length) {
      toast("当前词库没有卡片");
      return;
    }
    pendingCombinedDeckId = deckId;
    const saved = state.activeSessions[sessionKey(deckId, "combined")];
    const target = Math.max(1, Math.min(10, Number((saved && saved.knownTarget) || state.combinedKnownTarget || DEFAULT_KNOWN_TARGET)));
    const groupSize = Math.max(1, Math.min(cards.length, Number((saved && saved.groupSize) || state.combinedGroupSize || Math.min(10, cards.length))));
    $("combined-target-range").value = String(target);
    $("combined-target-value").textContent = state.language === "en" ? `${target} times` : `${target} 次`;
    $("combined-group-range").max = String(cards.length);
    $("combined-group-range").value = String(groupSize);
    $("combined-group-value").textContent = state.language === "en" ? `${groupSize} cards` : `${groupSize} 张`;
    $("combined-group-max").textContent = String(cards.length);
    $("combined-group-hint").textContent = state.language === "en"
      ? `${cards.length} sentence cards in this deck.`
      : `当前词库共 ${cards.length} 张句子卡片。`;
    $("combined-settings-modal").hidden = false;
    $("combined-target-range").focus();
  }

  function closeCombinedSettings() {
    $("combined-settings-modal").hidden = true;
    pendingCombinedDeckId = null;
  }

  function confirmCombinedSettings() {
    const deckId = pendingCombinedDeckId;
    const total = deckCards(deckId).length;
    const target = Math.max(1, Math.min(10, Number($("combined-target-range").value) || DEFAULT_KNOWN_TARGET));
    const groupSize = Math.max(1, Math.min(total, Number($("combined-group-range").value) || 1));
    $("combined-settings-modal").hidden = true;
    pendingCombinedDeckId = null;
    startCombinedStudy(deckId, target, groupSize);
  }

  function chunkCardIds(ids, size) {
    const groups = [];
    for (let index = 0; index < ids.length; index += size) groups.push(ids.slice(index, index + size));
    return groups;
  }

  function regroupCombinedSession(saved, orderedCards, groupSize) {
    const validIds = new Set(orderedCards.map((card) => card.id));
    const oldGroups = saved.groups.map((group) => group.filter((id) => validIds.has(id)));
    const isReviewing = saved.phase === "review";
    const preservedGroupCount = isReviewing
      ? Math.max(0, Math.min(oldGroups.length, Number(saved.reviewingGroupIndex) + 1 || 0))
      : Math.max(0, Math.min(oldGroups.length, Number(saved.currentGroupIndex) || 0));
    const preservedGroups = oldGroups.slice(0, preservedGroupCount).filter((group) => group.length);
    const preservedIds = new Set([].concat.apply([], preservedGroups));
    const remainingIds = orderedCards.map((card) => card.id).filter((id) => !preservedIds.has(id));
    saved.groups = [...preservedGroups, ...chunkCardIds(remainingIds, groupSize)];
    saved.groupSize = groupSize;
    saved.totalSentenceCount = orderedCards.length;
    if (isReviewing) {
      saved.reviewingGroupIndex = Math.max(0, preservedGroups.length - 1);
      saved.currentGroupIndex = saved.reviewingGroupIndex;
    } else {
      saved.currentGroupIndex = preservedGroups.length;
      saved.reviewingGroupIndex = null;
    }
  }

  function repairResetCombinedSessions() {
    let changed = false;
    state.decks.forEach((deck) => {
      const key = sessionKey(deck.id, "combined");
      const saved = state.activeSessions[key];
      if (!saved || saved.mode !== "combined" || !Array.isArray(saved.groups) || !Array.isArray(saved.queue)) return;
      const orderedCards = deckCards(deck.id).slice().sort((a, b) => a.order - b.order);
      let knownPrefixCount = 0;
      while (knownPrefixCount < orderedCards.length && orderedCards[knownPrefixCount].status === "known") knownPrefixCount += 1;
      const groupSize = Math.max(1, Math.min(orderedCards.length || 1, Number(saved.groupSize) || 1));
      const looksLikeAccidentalReset = saved.phase === "review"
        && Number(saved.currentGroupIndex) === 0
        && knownPrefixCount > groupSize;
      if (!looksLikeAccidentalReset) return;

      const completedIds = orderedCards.slice(0, knownPrefixCount).map((card) => card.id);
      const remainingCards = orderedCards.slice(knownPrefixCount);
      saved.phase = "sentences";
      saved.groups = [completedIds, ...chunkCardIds(remainingCards.map((card) => card.id), groupSize)].filter((group) => group.length);
      saved.currentGroupIndex = completedIds.length ? 1 : 0;
      saved.reviewingGroupIndex = null;
      saved.queue = remainingCards.filter((card) => card.status !== "known").map((card) => card.id);
      saved.sentenceQueue = null;
      saved.completed = orderedCards.filter((card) => card.status === "known").length;
      saved.reviewCompleted = 0;
      saved.currentDraft = null;
      saved.logicVersion = 3;
      changed = true;
    });
    if (changed) saveState();
    return changed;
  }

  function startCombinedStudy(deckId, knownTarget, groupSize) {
    const deck = state.decks.find((item) => item.id === deckId);
    if (!deck) return;
    state.combinedKnownTarget = knownTarget;
    state.combinedGroupSize = groupSize;
    deckCards(deckId).forEach((card) => {
      if (card.status !== "known" && Number(card.rememberStreak) >= knownTarget) card.status = "known";
    });

    const saved = state.activeSessions[sessionKey(deckId, "combined")];
    const canResume = Boolean(
      saved &&
      saved.mode === "combined" &&
      Number(saved.logicVersion) >= 2 &&
      Array.isArray(saved.queue) &&
      Array.isArray(saved.groups)
    );

    if (canResume) {
      const orderedCards = deckCards(deckId).slice().sort((a, b) => a.order - b.order);
      if (Number(saved.groupSize) !== groupSize) regroupCombinedSession(saved, orderedCards, groupSize);
      session = {
        ...saved,
        deckId,
        deckName: `${deck.name} · 组合模式`,
        groupSize,
        knownTarget,
        totalSentenceCount: orderedCards.length,
        completed: orderedCards.filter((card) => card.status === "known").length,
        history: [],
        transitioning: false,
        revealed: false,
      };
      if (session.phase === "sentences") beginCombinedReviewIfReady();
    } else {
      const cards = deckCards(deckId).slice().sort((a, b) => a.order - b.order);
      const groups = [];
      for (let index = 0; index < cards.length; index += groupSize) {
        groups.push(cards.slice(index, index + groupSize).map((card) => card.id));
      }
      session = {
        mode: "combined",
        phase: "sentences",
        deckId,
        deckName: `${deck.name} · 组合模式`,
        queue: cards.filter((card) => card.status !== "known").map((card) => card.id),
        sentenceQueue: null,
        groups,
        currentGroupIndex: 0,
        reviewingGroupIndex: null,
        groupSize,
        totalSentenceCount: cards.length,
        initialCount: cards.length,
        completed: cards.filter((card) => card.status === "known").length,
        reviewCompleted: 0,
        remembered: 0,
        forgotten: 0,
        revealed: false,
        transitioning: false,
        history: [],
        currentDraft: null,
        activeStudyMs: 0,
        knownTarget,
      };
      beginCombinedReviewIfReady();
    }

    persistSession();
    $("study-deck-name").textContent = session.deckName;
    showView($("study-view"));
    startStudyTimer();
    lastRenderedReviewType = null;
    renderCard();
    if (canResume) toast("已恢复上次的组合模式进度");
  }

  function combinedGroupCards(groupIndex) {
    const ids = new Set(session.groups[groupIndex] || []);
    return state.cards.filter((card) => ids.has(card.id));
  }

  function combinedGroupIsKnown(groupIndex) {
    const cards = combinedGroupCards(groupIndex);
    return cards.length > 0 && cards.every((card) => card.status === "known");
  }

  function beginCombinedReviewIfReady() {
    if (!session || session.mode !== "combined" || session.phase !== "sentences") return false;
    while (session.currentGroupIndex < session.groups.length) {
      if (!combinedGroupIsKnown(session.currentGroupIndex)) return false;
      const groupIndex = session.currentGroupIndex;
      const words = knownWordItemsFromCards(combinedGroupCards(groupIndex));
      if (!words.length) {
        session.currentGroupIndex += 1;
        continue;
      }
      session.sentenceQueue = session.queue.slice();
      session.queue = words;
      session.phase = "review";
      session.reviewingGroupIndex = groupIndex;
      session.reviewCompleted = 0;
      session.currentDraft = null;
      return true;
    }
    return false;
  }

  function finishCombinedReviewPhase() {
    session.phase = "sentences";
    session.queue = Array.isArray(session.sentenceQueue) ? session.sentenceQueue : [];
    session.sentenceQueue = null;
    session.currentGroupIndex = Number(session.reviewingGroupIndex) + 1;
    session.reviewingGroupIndex = null;
    session.reviewCompleted = 0;
    session.currentDraft = null;
    beginCombinedReviewIfReady();
    persistSession();
    renderCard();
  }

  function openStudySettings(deckId) {
    const hasEligible = state.cards.some((card) => card.status !== "known" && (!deckId || card.deckId === deckId));
    if (!hasEligible) {
      toast("当前没有待学习卡片");
      return;
    }
    pendingDeckId = deckId || null;
    const savedSession = state.activeSessions[sessionKey(deckId)];
    const savedTarget = Number(savedSession && savedSession.knownTarget);
    const target = Number.isInteger(savedTarget) ? savedTarget : Number(state.learningTarget) || DEFAULT_KNOWN_TARGET;
    $("target-count-range").value = String(target);
    $("target-count-display").textContent = String(target);
    $("study-settings-modal").hidden = false;
    $("target-count-range").focus();
  }

  function closeStudySettings() {
    $("study-settings-modal").hidden = true;
    pendingDeckId = null;
  }

  function confirmStudySettings() {
    const deckId = pendingDeckId;
    const target = Math.max(1, Math.min(10, Number($("target-count-range").value) || DEFAULT_KNOWN_TARGET));
    $("study-settings-modal").hidden = true;
    pendingDeckId = null;
    startStudy(deckId, target);
  }

  function startStudy(deckId, knownTarget) {
    state.learningTarget = knownTarget;
    state.cards.forEach((card) => {
      if (card.status !== "known" && (!deckId || card.deckId === deckId) && Number(card.rememberStreak) >= knownTarget) {
        card.status = "known";
      }
    });
    const eligible = state.cards.filter((card) => card.status !== "known" && (!deckId || card.deckId === deckId));
    if (!eligible.length) {
      delete state.activeSessions[sessionKey(deckId)];
      saveState();
      renderDashboard();
      toast("当前没有待学习卡片");
      return;
    }
    const deck = deckId ? state.decks.find((item) => item.id === deckId) : null;
    const savedSession = state.activeSessions[sessionKey(deckId)];
    const eligibleIds = new Set(eligible.map((card) => card.id));
    const savedQueue = savedSession && Number(savedSession.logicVersion) >= 2 && Array.isArray(savedSession.queue)
      ? savedSession.queue.filter((id) => eligibleIds.has(id))
      : [];
    const isResuming = savedQueue.length > 0;

    session = isResuming ? {
      mode: "normal",
      deckId: deckId || null,
      deckName: deck ? deck.name : "全部卡片",
      queue: savedQueue,
      initialCount: Math.max(savedQueue.length, Number(savedSession.initialCount) || savedQueue.length),
      completed: Number(savedSession.completed) || 0,
      remembered: Number(savedSession.remembered) || 0,
      forgotten: Number(savedSession.forgotten) || 0,
      revealed: false,
      transitioning: false,
      history: [],
      currentDraft: savedSession.currentDraft || null,
      activeStudyMs: Math.max(0, Number(savedSession.activeStudyMs) || 0),
      knownTarget,
    } : {
      mode: "normal",
      deckId: deckId || null,
      deckName: deck ? deck.name : "全部卡片",
      queue: eligible.map((card) => card.id),
      initialCount: eligible.length,
      completed: 0,
      remembered: 0,
      forgotten: 0,
      revealed: false,
      transitioning: false,
      history: [],
      currentDraft: null,
      activeStudyMs: 0,
      knownTarget,
    };
    persistSession();
    $("study-deck-name").textContent = session.deckName;
    showView($("study-view"));
    startStudyTimer();
    lastRenderedReviewType = null;
    renderCard();
    if (isResuming) toast("已从上次中断的位置继续");
  }

  function sessionKey(deckId, mode = "normal", fastMode = null) {
    if (mode === "knownReview") return `known-review:${deckId}`;
    if (mode === "easyReview") return fastMode === null ? `easy-review:${deckId}` : `easy-review-${fastMode ? "fast" : "combo"}:${deckId}`;
    if (mode === "screenStrengthen") return `screen-strengthen:${deckId}`;
    if (mode === "combined") return `combined:${deckId}`;
    return deckId ? `deck:${deckId}` : "all";
  }

  function installSharedProgress(projection, before, after) {
    const oldCards = new Map(state.cards.map((card) => [card.id, card]));
    const cards = new Map(projection.cards.map((card) => [card.id, card]));
    const decks = new Set(projection.decks.map((deck) => deck.id));
    const resetDecks = new Set();
    const resetEasy = new Set();
    for (const deckId of decks) {
      const previous = before.generations.get(deckId);
      const current = after.generations.get(deckId);
      if ((previous && previous.study || "") !== (current && current.study || "")) resetDecks.add(deckId);
      if ((previous && previous.easy || "") !== (current && current.easy || "")) resetEasy.add(deckId);
    }
    for (const [key, saved] of Object.entries(state.activeSessions)) {
      const deckId = key.slice(key.indexOf(":") + 1);
      const easy = key.startsWith("easy-review") || key.startsWith("screen-strengthen");
      if (!saved || (key === "all" ? resetDecks.size > 0 : !decks.has(deckId) || resetDecks.has(deckId) || (easy && resetEasy.has(deckId)))) {
        delete state.activeSessions[key];
        continue;
      }
      const validEntry = (item) => {
        const card = cards.get(typeof item === "string" ? item : item && item.sourceCardId);
        if (typeof item === "string") return card && card.status === "unknown";
        const oldCard = card && oldCards.get(card.id);
        return oldCard && card.content === oldCard.content;
      };
      const current = saved.queue && saved.queue[0];
      if (Array.isArray(saved.queue)) saved.queue = saved.queue.filter(validEntry);
      const oldCard = oldCards.get(current);
      const newCard = cards.get(current);
      if (saved.currentDraft && (current !== (saved.queue && saved.queue[0]) ||
        (typeof current === "string" && (!oldCard || !newCard || oldCard.content !== newCard.content)))) {
        saved.currentDraft = null;
      }
      if (Array.isArray(saved.sentenceQueue)) saved.sentenceQueue = saved.sentenceQueue.filter(validEntry);
      if (Array.isArray(saved.easyWaiting)) saved.easyWaiting = saved.easyWaiting.filter(validEntry);
      if (Array.isArray(saved.pipelineBatch)) saved.pipelineBatch = saved.pipelineBatch.filter(validEntry);
      if (Array.isArray(saved.groups)) saved.groups = saved.groups.map((group) =>
        Array.isArray(group) ? group.filter((id) => cards.has(id)) : []);
    }
    Object.assign(state, projection);
    renderDashboard();
  }

  function persistSession(action = null) {
    if (!session) return;
    state.activeSessions[sessionKey(session.deckId, session.mode, session.mode === "easyReview" ? session.fastMode : null)] = {
      mode: session.mode,
      queue: session.queue.slice(),
      initialCount: session.initialCount,
      completed: session.completed,
      remembered: session.remembered,
      forgotten: session.forgotten,
      currentDraft: session.currentDraft,
      activeStudyMs: Math.max(0, Number(session.activeStudyMs) || 0),
      knownTarget: session.knownTarget,
      fastMode: session.mode === "easyReview" && Boolean(session.fastMode),
      logicVersion: session.mode === "easyReview" ? 5 : 4,
      savedAt: Date.now(),
      ...(session.mode === "easyReview" ? {
        easyCoreKeys: session.easyCoreKeys.slice(),
        easyWaiting: session.easyWaiting.slice(),
        easyAttempts: { ...session.easyAttempts },
        easyLastMarks: { ...session.easyLastMarks },
        easyCarryAttempts: { ...(session.easyCarryAttempts || {}) },
        easyCarryMarks: { ...(session.easyCarryMarks || {}) },
        easyRoundNumber: session.easyRoundNumber,
        roundFinished: Boolean(session.roundFinished),
      } : {}),
      ...(session.mode === "screenStrengthen" ? {
        phase: session.phase,
        pipelineBatch: session.pipelineBatch.map((item) => ({ ...item })),
        pipelineHard: session.pipelineHard.slice(),
        pipelineScreenCounts: { ...session.pipelineScreenCounts },
        pipelineProgress: { ...session.pipelineProgress },
        batchFinished: Boolean(session.batchFinished),
        batchNumber: session.batchNumber,
      } : {}),
      ...(session.mode === "combined" ? {
        phase: session.phase,
        groups: session.groups.map((group) => group.slice()),
        sentenceQueue: session.sentenceQueue ? session.sentenceQueue.slice() : null,
        currentGroupIndex: session.currentGroupIndex,
        reviewingGroupIndex: session.reviewingGroupIndex,
        groupSize: session.groupSize,
        totalSentenceCount: session.totalSentenceCount,
        reviewCompleted: session.reviewCompleted || 0,
      } : {}),
    };
    saveState(action);
    return lastSyncOperation;
  }

  function currentCard() {
    if (!session || !session.queue.length) return null;
    if (isTermReviewPhase()) return reviewCardFromItem(session.queue[0]);
    return state.cards.find((card) => card.id === session.queue[0]) || null;
  }

  function isTermReviewPhase() {
    return Boolean(session && (
      session.mode === "knownReview" ||
      session.mode === "easyReview" ||
      session.mode === "screenStrengthen" ||
      (session.mode === "combined" && session.phase === "review")
    ));
  }

  function isReviewWordCard() {
    return Boolean(isTermReviewPhase() && session.queue[0] && session.queue[0].type === "word");
  }

  function isEasyFastReview() {
    return Boolean(session && session.mode === "easyReview" && session.fastMode);
  }

  function configureDecisionControls() {
    const english = state.language === "en";
    $("forgot-button").querySelectorAll("span")[1].textContent = pendingDecision === "ArrowLeft"
      ? (english ? "Confirm remembered" : "确认记住") : tr("remember");
    $("remember-button").querySelectorAll("span")[1].textContent = pendingDecision === "ArrowRight"
      ? (english ? "Confirm forgotten" : "确认遗忘") : tr("forgot");
    $("undo-button").querySelectorAll("span")[1].textContent = english ? "Undo" : "撤销";
  }

  function revealCurrentWordDetails() {
    if (!isReviewWordCard() || session.transitioning) return false;
    const item = session.queue[0];
    if (item.detailsRevealed) return false;
    item.detailsRevealed = true;
    setWordDetailsVisibility(true);
    configureDecisionControls();
    persistSession();
    return true;
  }

  function reviewCardFromItem(item) {
    if (!item) return null;
    if (item.type === "word") {
      return {
        id: item.id,
        deckId: session.deckId,
        content: item.word,
        status: "known",
        rememberStreak: 0,
        reviews: 0,
      };
    }
    const source = state.cards.find((card) => card.id === item.sourceCardId);
    if (!source) return null;
    let clozeIndex = 0;
    const content = source.content.replace(/\{\{([\s\S]*?)\}\}/g, (_, answer) => {
      const currentIndex = clozeIndex;
      clozeIndex += 1;
      return currentIndex === item.clozeIndex ? `{{${answer}}}` : answer;
    });
    return {
      id: item.id,
      deckId: session.deckId,
      content,
      status: "unknown",
      rememberStreak: 0,
      reviews: 0,
    };
  }

  function renderCard() {
    pendingDecision = null;
    if (session && session.mode === "easyReview" && !session.roundFinished && easyRoundReady()) {
      finishEasyRound();
      return;
    }
    const card = currentCard();
    if (!card) {
      if (session && session.mode === "screenStrengthen") {
        if (session.phase === "screen") enterPipelineStrengthening();
        else finishPipelineBatch();
        return;
      }
      if (session && session.mode === "combined" && session.phase === "review") {
        finishCombinedReviewPhase();
        return;
      }
      if (session && session.mode === "combined" && session.phase === "sentences" && beginCombinedReviewIfReady()) {
        persistSession();
        renderCard();
        return;
      }
      finishSession();
      return;
    }
    const reviewItem = isTermReviewPhase() ? session.queue[0] : null;
    const currentReviewType = reviewItem ? reviewItem.type : null;
    const isWordReview = currentReviewType === "word";
    if (androidApp) {
      $("study-kind-title").textContent = state.language === "en"
        ? (isWordReview ? "Word study" : "Sentence study") : (isWordReview ? "单词背诵" : "句子背诵");
      $("sentence-scroll-indicator").hidden = true;
      $("card-status").hidden = !reviewItem && session.mode !== "combined";
    }
    const shouldReleaseTextInput = isWordReview && lastRenderedReviewType !== "word";
    lastRenderedReviewType = currentReviewType;
    if (shouldReleaseTextInput) {
      const activeElement = document.activeElement;
      if (activeElement && typeof activeElement.blur === "function") activeElement.blur();
    }
    session.revealed = false;
    session.transitioning = false;
    clearTimeout(transitionTimer);
    const content = $("card-content");
    notifyNativeManagedTextInputFocus(false);
    content.innerHTML = "";
    $("reveal-tip").textContent = "";
    content.classList.remove("show-answers", "hide-answers");
    const wordDetails = $("word-details");
    wordDetails.hidden = true;
    wordDetails.textContent = "";
    if (!session.currentDraft || session.currentDraft.cardId !== card.id) {
      session.currentDraft = { cardId: card.id, values: [], solved: [] };
    }
    const draft = session.currentDraft;
    const pattern = /\{\{([\s\S]*?)\}\}/g;
    let lastIndex = 0;
    let match;
    let clozeIndex = 0;
    while ((match = pattern.exec(card.content)) !== null) {
      content.appendChild(document.createTextNode(card.content.slice(lastIndex, match.index)));
      const cloze = document.createElement("span");
      const fullAnswer = match[1].trim();
      const expectedEnglish = englishPart(fullAnswer);
      cloze.className = "cloze";
      if (draft.solved[clozeIndex]) cloze.classList.add("solved");

      const answer = document.createElement("span");
      answer.className = "cloze-answer";
      answer.textContent = fullAnswer;

      const input = document.createElement("input");
      input.className = "cloze-input";
      input.type = "text";
      input.autocomplete = "off";
      input.autocapitalize = "off";
      input.spellcheck = false;
      setTextInputModeForCurrentKeyboard(input);
      input.value = draft.values[clozeIndex] || "";
      input.setAttribute("aria-label", state.language === "en" ? `Spell: ${expectedEnglish.length} characters` : `拼写：${expectedEnglish.length} 个字符`);
      input.style.setProperty("--answer-length", `${Math.max(5, Math.min(26, expectedEnglish.length + 1))}ch`);
      const inputIndex = clozeIndex;
      input.addEventListener("beforeinput", (event) => {
        if (
          event.inputType &&
          event.inputType.startsWith("insert") &&
          typeof event.data === "string" &&
          filterClozeEnglishText(event.data) !== event.data
        ) {
          event.preventDefault();
        }
      });
      input.addEventListener("input", () => {
        sanitizeClozeEnglishInput(input);
        checkSpelling(cloze, input, expectedEnglish, inputIndex);
      });
      if (input.value && !draft.solved[clozeIndex] && normalizedSpelling(input.value) !== normalizedSpelling(expectedEnglish)) {
        input.classList.add("has-error");
      }

      cloze.append(answer, input);
      content.appendChild(cloze);
      lastIndex = pattern.lastIndex;
      clozeIndex += 1;
    }
    content.appendChild(document.createTextNode(card.content.slice(lastIndex)));
    $("flashcard").classList.toggle("word-card", isWordReview);
    if (reviewItem) {
      const isWord = reviewItem.type === "word";
      $("card-status").textContent = isWord
        ? (session.mode === "screenStrengthen"
          ? (state.language === "en" ? (session.phase === "screen" ? "Screening" : "Strengthening") : (session.phase === "screen" ? "速刷筛选" : "难词强化"))
          : (isEasyFastReview() ? tr("easyFastStart") : (session.mode === "easyReview"
          ? (state.language === "en" ? `Difficult · Group ${session.easyRoundNumber}` : `易忘词 · 第 ${session.easyRoundNumber} 组`)
          : tr("review"))))
        : (state.language === "en" ? "Source sentence" : "原句强化");
      $("remember-streak").textContent = isWord
        ? (session.mode === "screenStrengthen"
          ? (state.language === "en"
            ? `${session.phase === "screen" ? "Screening remembers" : "Memory progress"} ${session.phase === "screen" ? (Number(session.pipelineScreenCounts[reviewItem.key]) || 0) : (Number(session.pipelineProgress[reviewItem.key]) || 0)} / ${session.knownTarget}`
            : `${session.phase === "screen" ? "筛选已记住" : "强化记忆进度"} ${session.phase === "screen" ? (Number(session.pipelineScreenCounts[reviewItem.key]) || 0) : (Number(session.pipelineProgress[reviewItem.key]) || 0)} / ${session.knownTarget}`)
          : (session.mode === "easyReview"
          ? (state.language === "en"
            ? `Memory ${easyProgress(session.deckId, session.fastMode, reviewItem.key)} / ${session.knownTarget} · This round ${Number(session.easyAttempts[reviewItem.key]) || 0} / ${session.knownTarget}`
            : `记忆进度 ${easyProgress(session.deckId, session.fastMode, reviewItem.key)} / ${session.knownTarget} · 本轮已标记 ${Number(session.easyAttempts[reviewItem.key]) || 0} / ${session.knownTarget}`)
          : (state.language === "en" ? "View details, then confirm" : "先查看详情，再确认记住")))
        : (session.mode === "easyReview"
          ? (state.language === "en"
            ? `Masking ${reviewItem.word} · Memory ${easyProgress(session.deckId, session.fastMode, reviewItem.key)} / ${session.knownTarget} · This round ${Number(session.easyAttempts[reviewItem.key]) || 0} / ${session.knownTarget}`
            : `只遮挡 ${reviewItem.word} · 记忆进度 ${easyProgress(session.deckId, session.fastMode, reviewItem.key)} / ${session.knownTarget} · 本轮已标记 ${Number(session.easyAttempts[reviewItem.key]) || 0} / ${session.knownTarget}`)
          : (state.language === "en" ? `Masking: ${reviewItem.word}` : `只遮挡：${reviewItem.word}`));
      if (isWord) renderStudyWord(reviewItem, content, wordDetails);
      $("edit-card-button").disabled = true;
      $("edit-card-button").title = state.language === "en" ? "Review cards are generated from source cards; edit the source card in regular study" : "熟词复习卡由原句动态生成，请在普通学习中编辑原卡片";
    } else {
      if (session.mode === "combined") {
        const groupIndex = session.groups.findIndex((group) => group.includes(card.id));
        $("card-status").textContent = state.language === "en" ? `Group ${groupIndex + 1}` : `组合 · 第 ${groupIndex + 1} 组`;
      } else {
        $("card-status").textContent = card.status.toUpperCase();
      }
      $("remember-streak").textContent = state.language === "en"
        ? `Consecutive remembers ${card.rememberStreak} / ${session.knownTarget}`
        : `连续记住 ${card.rememberStreak} / ${session.knownTarget}`;
      $("edit-card-button").disabled = false;
      $("edit-card-button").removeAttribute("title");
    }
    if (session.mode === "combined") {
      const completedSentences = Math.max(0, Math.min(session.totalSentenceCount, Number(session.completed) || 0));
      $("study-progress").textContent = state.language === "en" ? `Sentences ${completedSentences} / ${session.totalSentenceCount}` : `句子 ${completedSentences} / ${session.totalSentenceCount}`;
      $("progress-bar").style.width = `${Math.min(100, completedSentences / session.totalSentenceCount * 100)}%`;
    } else if (session.mode === "screenStrengthen") {
      const done = session.phase === "screen"
        ? session.pipelineBatch.filter((item) => session.pipelineHard.includes(item.key) || easyWordStatus(session.deckId, item.key) === "known").length
        : session.pipelineHard.filter((key) => easyWordStatus(session.deckId, key) === "known").length;
      const total = session.phase === "screen" ? session.pipelineBatch.length : session.pipelineHard.length;
      $("study-progress").textContent = state.language === "en"
        ? `${session.phase === "screen" ? "Screened" : "Strengthened"} ${done} / ${total}`
        : `${session.phase === "screen" ? "已筛选" : "已强化"} ${done} / ${total}`;
      $("progress-bar").style.width = `${Math.min(100, done / Math.max(1, total) * 100)}%`;
    } else if (session.mode === "easyReview") {
      const processed = session.easyCoreKeys.filter((key) => easyWordStatus(session.deckId, key) === "known"
        || (Number(session.easyAttempts[key]) || 0) >= session.knownTarget).length;
      $("study-progress").textContent = state.language === "en"
        ? `This round ${processed} / ${session.easyCoreKeys.length}`
        : `本轮已处理 ${processed} / ${session.easyCoreKeys.length}`;
      $("progress-bar").style.width = `${Math.min(100, processed / Math.max(1, session.easyCoreKeys.length) * 100)}%`;
    } else {
      const completed = session.completed;
      $("study-progress").textContent = state.language === "en"
        ? `${reviewItem ? "Remembered" : "Mastered"} ${Math.min(completed, session.initialCount)} / ${session.initialCount}`
        : `${reviewItem ? "已记住" : "已掌握"} ${Math.min(completed, session.initialCount)} / ${session.initialCount}`;
      $("progress-bar").style.width = `${Math.min(100, completed / session.initialCount * 100)}%`;
    }
    $("edit-card-button").hidden = isWordReview;
    studyScroll.scrollTop = 0;
    configureDecisionControls();
    updateStudyFont();
    persistSession();
    if (clozeIndex > 0 && !content.querySelector(".cloze:not(.solved)")) scheduleAutoRemember();
    requestAnimationFrame(() => focusNextCloze());
    startCardSpeech();
  }

  function englishPart(fullAnswer) {
    return fullAnswer.split("/")[0].trim();
  }

  function normalizedSpelling(value) {
    return value
      .normalize("NFKC")
      .trim()
      .toLocaleLowerCase("en")
      .replace(/[‘’]/g, "'")
      .replace(/[‐‑–—]/g, "-")
      .replace(/\s+/g, " ");
  }

  function checkSpelling(cloze, input, expectedEnglish, inputIndex) {
    if (cloze.classList.contains("solved") || session.transitioning) return;
    session.currentDraft.values[inputIndex] = input.value;
    const typed = normalizedSpelling(input.value);
    const expected = normalizedSpelling(expectedEnglish);
    input.classList.toggle("has-error", typed.length > 0 && typed !== expected);
    if (!expected || typed !== expected) {
      persistSession();
      return;
    }

    $("card-content").classList.remove("show-answers", "hide-answers");
    session.revealed = false;
    cloze.classList.add("solved");
    session.currentDraft.solved[inputIndex] = true;
    input.classList.remove("has-error");
    persistSession();

    const next = document.querySelector(".cloze:not(.solved) .cloze-input");
    if (next) {
      focusTextInputForCurrentKeyboard(next);
      $("reveal-tip").textContent = state.language === "en" ? "Correct—continue spelling the next mask" : "正确，继续拼写下一个遮挡处";
      return;
    }

    scheduleAutoRemember();
  }

  function scheduleAutoRemember() {
    if (!session || session.transitioning) return;
    session.transitioning = true;
    $("reveal-tip").textContent = state.language === "en" ? "All correct—moving to the next card…" : "全部正确，正在进入下一张卡片…";
    transitionTimer = setTimeout(() => {
      if (!session || !session.transitioning) return;
      session.transitioning = false;
      applyRemembered();
    }, 550);
  }

  function isManagedTextInput(input) {
    return isClozeTextInput(input);
  }

  function isClozeTextInput(input) {
    return Boolean(input && input.classList && input.classList.contains("cloze-input"));
  }

  function isCardEditorTextInput(input) {
    return Boolean(input && input.id === "card-editor-textarea");
  }

  function isEditableStudyTextInput(input) {
    return isClozeTextInput(input) || isCardEditorTextInput(input);
  }

  function filterClozeEnglishText(value) {
    return Array.from(String(value || "")).filter((character) => (
      /^[\x20-\x7E\u00C0-\u024F\u0300-\u036F\u2010-\u201F]$/.test(character)
    )).join("");
  }

  function sanitizeClozeEnglishInput(input) {
    const original = String(input.value || "");
    const cleaned = filterClozeEnglishText(original);
    if (cleaned === original) return;
    const originalCaret = Number.isInteger(input.selectionStart) ? input.selectionStart : original.length;
    const cleanedCaret = filterClozeEnglishText(original.slice(0, originalCaret)).length;
    input.value = cleaned;
    if (typeof input.setSelectionRange === "function") {
      input.setSelectionRange(cleanedCaret, cleanedCaret);
    }
  }

  function insertNativePrintableText(rawText) {
    const input = document.activeElement;
    const text = filterClozeEnglishText(rawText);
    if (!text || !isClozeTextInput(input) || !input.isConnected || input.disabled || input.readOnly) return false;
    const cloze = input.closest(".cloze");
    if (cloze && cloze.classList.contains("solved")) return false;

    const value = String(input.value || "");
    const start = Number.isInteger(input.selectionStart) ? input.selectionStart : value.length;
    const end = Number.isInteger(input.selectionEnd) ? input.selectionEnd : start;
    input.setRangeText(text, start, end, "end");

    let inputEvent;
    try {
      inputEvent = new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: text,
      });
    } catch (_) {
      inputEvent = new Event("input", { bubbles: true });
    }
    input.dispatchEvent(inputEvent);
    return true;
  }

  window.handleNativePrintableText = insertNativePrintableText;

  function printableTextFromDomKey(event) {
    if (event.isComposing || event.metaKey || (event.ctrlKey && !event.altKey)) return "";
    const key = typeof event.key === "string" ? event.key : "";
    if (!key || key === "Dead" || key === "Unidentified") return "";
    const codePoints = Array.from(key);
    if (codePoints.length !== 1) return "";
    const codePoint = codePoints[0].codePointAt(0);
    return codePoint >= 32 && codePoint !== 127 ? key : "";
  }

  function resolveKeyboardKey(event) {
    const legacyKeys = {
      9: "Tab",
      32: "Space",
      37: "ArrowLeft",
      38: "ArrowUp",
      39: "ArrowRight",
      40: "ArrowDown",
    };
    const codeKeys = {
      Tab: "Tab",
      ArrowLeft: "ArrowLeft",
      ArrowUp: "ArrowUp",
      ArrowRight: "ArrowRight",
      ArrowDown: "ArrowDown",
    };
    let key = event.key;
    if (!key || key === "Unidentified") {
      key = legacyKeys[event.keyCode || event.which] || codeKeys[event.code] || key;
    }
    if (key === " " || key === "Spacebar" || key === "Space" || event.code === "Space") return "Space";
    return key;
  }

  function studyModalIsOpen() {
    return [
      "card-editor-modal",
      "study-settings-modal",
      "combined-settings-modal",
      "easy-words-modal",
      "easy-review-settings-modal",
      "deck-export-modal",
      "language-modal",
      "cloud-backup-modal",
    ].some((id) => !$(id).hidden);
  }

  function handlePhysicalSpace(shiftKey = false, target = document.activeElement) {
    // Let the focused input handle typing and undo through its native editor.
    if (isEditableStudyTextInput(target) || isEditableStudyTextInput(document.activeElement)) return false;
    const study = !$("study-view").hidden;
    const distance = (shiftKey ? -1 : 1) * Math.round((study ? studyScroll.clientHeight : window.innerHeight) * 2 / 3);
    if (study) studyScroll.scrollTop += distance;
    else window.scrollBy(0, distance);
    return true;
  }

  function nativeHardwareKeyboardConnected() {
    const bridge = window.AndroidFileBridge;
    if (!bridge || typeof bridge.hasHardwareKeyboard !== "function") return false;
    try {
      return Boolean(bridge.hasHardwareKeyboard());
    } catch (_) {
      return false;
    }
  }

  function setTextInputModeForCurrentKeyboard(input, hardwareConnected = nativeHardwareKeyboardConnected()) {
    if (!isManagedTextInput(input)) return hardwareConnected;
    input.setAttribute("inputmode", "text");
    return hardwareConnected;
  }

  function hideSoftKeyboardForHardwareInput() {
    const bridge = window.AndroidFileBridge;
    if (bridge && typeof bridge.hideSoftKeyboardIfHardwareKeyboard === "function") {
      bridge.hideSoftKeyboardIfHardwareKeyboard();
    }
  }

  function focusTextInputForCurrentKeyboard(input) {
    if (!input) return;
    if (input.classList.contains("cloze-input")) notifyNativeCardEditorFocus(false);
    const hardwareConnected = setTextInputModeForCurrentKeyboard(input);
    input.focus();
    notifyNativeManagedTextInputFocus(isClozeTextInput(input) && document.activeElement === input);
    if (hardwareConnected) hideSoftKeyboardForHardwareInput();
  }

  function focusNextCloze() {
    const input = document.querySelector(".cloze:not(.solved) .cloze-input");
    if (input && !$("card-content").classList.contains("show-answers")) {
      focusTextInputForCurrentKeyboard(input);
    }
  }

  window.onNativeHardwareKeyboardChanged = function (connected) {
    const hardwareConnected = Boolean(connected);
    document.querySelectorAll(".cloze-input").forEach((input) => {
      setTextInputModeForCurrentKeyboard(input, hardwareConnected);
    });
    $("card-editor-textarea").setAttribute("inputmode", "text");
    if (hardwareConnected) hideSoftKeyboardForHardwareInput();
  };

  function countClozes(content) {
    return (content.match(/\{\{[\s\S]*?\}\}/g) || []).length;
  }

  function updateEditorClozeCount() {
    const count = countClozes($("card-editor-textarea").value);
    $("editor-cloze-count").textContent = `${count} 个遮挡`;
  }

  function notifyNativeCardEditorFocus(focused) {
    if (window.AndroidFileBridge && typeof window.AndroidFileBridge.setCardEditorFocused === "function") {
      window.AndroidFileBridge.setCardEditorFocused(Boolean(focused));
    }
  }

  function notifyNativeManagedTextInputFocus(focused) {
    if (window.AndroidFileBridge && typeof window.AndroidFileBridge.setManagedTextInputFocused === "function") {
      window.AndroidFileBridge.setManagedTextInputFocused(Boolean(focused));
    }
  }

  function focusCardEditorInput() {
    const input = $("card-editor-textarea");
    input.setAttribute("inputmode", "text");
    notifyNativeManagedTextInputFocus(false);
    input.focus();
    notifyNativeCardEditorFocus(document.activeElement === input);
    if (nativeHardwareKeyboardConnected()) hideSoftKeyboardForHardwareInput();
  }

  function leaveCardEditorInput() {
    $("card-editor-textarea").blur();
    notifyNativeCardEditorFocus(false);
  }

  function openCardEditor() {
    const card = currentCard();
    if (!card || session.transitioning || isTermReviewPhase()) return;
    $("card-editor-textarea").value = card.content;
    updateEditorClozeCount();
    $("card-editor-modal").hidden = false;
    focusCardEditorInput();
  }

  function closeCardEditor() {
    leaveCardEditorInput();
    $("card-editor-modal").hidden = true;
    requestAnimationFrame(() => focusNextCloze());
  }

  function saveCardEdit() {
    const card = currentCard();
    if (!card) {
      closeCardEditor();
      return;
    }
    const content = $("card-editor-textarea").value.trim();
    if (!content) {
      toast("卡片内容不能为空");
      focusCardEditorInput();
      return;
    }
    card.content = content;
    session.currentDraft = null;
    persistSession();
    leaveCardEditorInput();
    $("card-editor-modal").hidden = true;
    renderCard();
    toast(state.language === "en" ? "Card updated; masks were re-detected" : "卡片已更新，遮挡内容已重新识别");
  }

  function setMask(revealed) {
    if (!currentCard() || session.transitioning) return;
    if (isReviewWordCard()) {
      const item = session.queue[0];
      if (revealed) {
        revealCurrentWordDetails();
      } else if (item.detailsRevealed) {
        item.detailsRevealed = false;
        setWordDetailsVisibility(false);
        configureDecisionControls();
        persistSession();
      }
      return;
    }
    const content = $("card-content");
    session.revealed = revealed;
    content.classList.toggle("show-answers", revealed);
    content.classList.toggle("hide-answers", !revealed);
    configureDecisionControls();
    persistSession();
    if (!revealed) requestAnimationFrame(() => focusNextCloze());
  }

  function markForgotten() {
    if (isTermReviewPhase()) {
      markKnownReviewForgotten();
      return;
    }
    const card = currentCard();
    if (!card || session.transitioning) return;
    const previous = rememberBeforeMark(card);
    card.rememberStreak = 0;
    card.status = "unknown";
    card.reviews += 1;
    session.forgotten += 1;
    session.currentDraft = null;
    const cardId = session.queue.shift();
    // 插到三张其他卡片之后；不足三张时放到队尾。
    session.queue.splice(Math.min(3, session.queue.length), 0, cardId);
    previous.syncRef = persistSession({
      kind: "review", grade: { deck: card.deckId, card: card.id, remembered: false, target: session.knownTarget },
    });
    renderCard();
  }

  function markRemembered() {
    if (!currentCard() || session.transitioning) return;
    applyRemembered();
  }

  function handleLeftDecision() {
    if (!currentCard() || session.transitioning) return;
    if (isReviewWordCard()) {
      if (!revealCurrentWordDetails()) markKnownReviewRemembered();
      return;
    }
    if (!session.revealed) setMask(true);
    else markRemembered();
  }

  function handleRightDecision() {
    if (isReviewWordCard()) {
      markKnownReviewForgotten();
      return;
    }
    markForgotten();
  }

  function applyRemembered() {
    if (isTermReviewPhase()) {
      markKnownReviewRemembered();
      return;
    }
    const card = currentCard();
    if (!card) return;
    const previous = rememberBeforeMark(card);
    card.rememberStreak += 1;
    card.reviews += 1;
    session.remembered += 1;
    session.currentDraft = null;
    const cardId = session.queue.shift();
    if (card.rememberStreak >= session.knownTarget) {
      card.status = "known";
      session.completed += 1;
    } else {
      // 与“忘记”使用相同的间隔规则：三张其他卡片后再次出现。
      session.queue.splice(Math.min(3, session.queue.length), 0, cardId);
    }
    if (session.mode === "combined" && session.phase === "sentences") beginCombinedReviewIfReady();
    previous.syncRef = persistSession({
      kind: "review", grade: { deck: card.deckId, card: card.id, remembered: true, target: session.knownTarget },
    });
    renderCard();
  }

  function reviewWordItem(item) {
    return { ...item, type: "word", id: `${item.relationId}-word`, detailsRevealed: false };
  }

  function reviewSentenceItem(item) {
    return { ...item, type: "sentence", id: `${item.relationId}-sentence` };
  }

  function insertAfterThreeWords(item) {
    if (session.mode === "easyReview") {
      let wordCount = session.queue.filter((candidate) => candidate.type === "word").length;
      while (wordCount < 3 && session.easyWaiting.length) {
        const next = session.easyWaiting.shift();
        if (!next || easyWordStatus(session.deckId, next.key) === "known") continue;
        if ((Number(session.easyAttempts[next.key]) || 0) >= session.knownTarget) continue;
        if (session.queue.some((candidate) => candidate.type === "word" && candidate.key === next.key)) continue;
        session.queue.push(next);
        wordCount += 1;
      }
    }
    let wordCount = 0;
    let insertIndex = session.queue.length;
    for (let index = 0; index < session.queue.length; index += 1) {
      if (session.queue[index].type === "word") wordCount += 1;
      if (wordCount === 3) {
        insertIndex = index + 1;
        break;
      }
    }
    session.queue.splice(insertIndex, 0, item);
  }

  function easyWordCanReturn(item) {
    return easyWordStatus(session.deckId, item.key) === "unknown"
      && (Number(session.easyAttempts[item.key]) || 0) < session.knownTarget;
  }

  function easyRoundReady() {
    if (!session.easyCoreKeys.every((key) => easyWordStatus(session.deckId, key) === "known"
      || (Number(session.easyAttempts[key]) || 0) >= session.knownTarget)) return false;
    return !session.queue.some((item) => item.type === "sentence" && session.easyCoreKeys.includes(item.key));
  }

  function finishEasyRound() {
    const core = new Set(session.easyCoreKeys);
    session.easyCarryAttempts = {};
    session.easyCarryMarks = {};
    Object.entries(session.easyAttempts).forEach(([key, count]) => {
      if (!core.has(key) && easyWordStatus(session.deckId, key) === "unknown") {
        session.easyCarryAttempts[key] = count;
        if (session.easyLastMarks[key]) session.easyCarryMarks[key] = session.easyLastMarks[key];
      }
    });
    session.roundFinished = true;
    session.queue = [];
    persistSession();
    finishSession();
  }

  function applyEasyWordMark(item, remembered) {
    const before = easyProgress(session.deckId, session.fastMode, item.key);
    const next = remembered ? before + 1 : Math.max(0, before - 1);
    setEasyProgress(session.deckId, session.fastMode, item.key, next);
    if (next >= session.knownTarget) setEasyWordStatus(session.deckId, item.key, "known");
    session.easyAttempts[item.key] = (Number(session.easyAttempts[item.key]) || 0) + 1;
    session.easyLastMarks[item.key] = remembered ? "remember" : "forget";
    return { deck: session.deckId, key: item.key, mode: easyModeName(session.fastMode), remembered, target: session.knownTarget };
  }

  function rememberBeforeReviewMark() {
    const item = session.queue[0];
    const snapshot = {
      review: true,
      queue: session.queue.map((item) => ({ ...item })),
      completed: session.completed,
      remembered: session.remembered,
      forgotten: session.forgotten,
      combinedState: combinedHistoryState(),
      easyWordState: (session.mode === "easyReview" || session.mode === "screenStrengthen") && item ? {
        deckId: session.deckId, key: item.key, status: easyWordStatus(session.deckId, item.key),
      } : null,
      easyProgress: session.mode === "easyReview" && item && item.type === "word" ? {
        deckId: session.deckId, fastMode: session.fastMode, key: item.key,
        value: easyProgress(session.deckId, session.fastMode, item.key),
      } : null,
      easyRoundState: session.mode === "easyReview" ? {
        easyWaiting: session.easyWaiting.map((entry) => ({ ...entry })),
        easyAttempts: { ...session.easyAttempts },
        easyLastMarks: { ...session.easyLastMarks },
        easyCarryAttempts: { ...(session.easyCarryAttempts || {}) },
        easyCarryMarks: { ...(session.easyCarryMarks || {}) },
        roundFinished: session.roundFinished,
      } : null,
      pipelineState: session.mode === "screenStrengthen" ? {
        phase: session.phase,
        pipelineHard: session.pipelineHard.slice(),
        pipelineScreenCounts: { ...session.pipelineScreenCounts },
        pipelineProgress: { ...session.pipelineProgress },
        batchFinished: session.batchFinished,
      } : null,
    };
    session.history.push(snapshot);
    return snapshot;
  }

  function markKnownReviewForgotten() {
    if (session.mode === "screenStrengthen") { markPipeline(false); return; }
    const item = session.queue[0];
    if (!item || session.transitioning) return;
    const previous = rememberBeforeReviewMark();
    const easy = session.mode === "easyReview" && item.type === "word" ? applyEasyWordMark(item, false) : null;
    if (item.type === "word" && (session.mode === "knownReview" || session.mode === "easyReview")) {
      const oldCount = wordForgetCount(session.deckId, item.key);
      previous.wordForgetCount = { deckId: session.deckId, key: item.key, count: oldCount };
      setWordForgetCount(session.deckId, item.key, oldCount + 1);
    }
    session.queue.shift();
    session.forgotten += 1;
    session.currentDraft = null;
    if (item.type === "word" && session.mode === "easyReview" && session.fastMode) {
      if (easyWordCanReturn(item)) insertAfterThreeWords(reviewWordItem(item));
    } else if (item.type === "word") {
      // 单词忘记后，原句紧接着出现。
      session.queue.unshift(reviewSentenceItem(item));
    } else if (item.type !== "word") {
      // 原句仍忘记时，经过三个其他词后再次强化原句。
      insertAfterThreeWords(reviewSentenceItem(item));
    }
    previous.syncRef = persistSession({ kind: "review", easy });
    renderCard();
  }

  function markKnownReviewRemembered() {
    if (session.mode === "screenStrengthen") { markPipeline(true); return; }
    const item = session.queue[0];
    if (!item) return;
    const previous = rememberBeforeReviewMark();
    const easy = session.mode === "easyReview" && item.type === "word" ? applyEasyWordMark(item, true) : null;
    session.queue.shift();
    session.remembered += 1;
    session.currentDraft = null;
    if (item.type === "word") {
      // 熟词确认记住，本轮永久退出。
      if (session.mode === "combined") session.reviewCompleted += 1;
      else if (session.mode !== "easyReview") session.completed += 1;
      if (session.mode === "easyReview" && easyWordCanReturn(item)) insertAfterThreeWords(reviewWordItem(item));
    } else {
      // 原句强化成功后，经过三个词再次测试该词。
      if (session.mode !== "easyReview" || easyWordCanReturn(item)) insertAfterThreeWords(reviewWordItem(item));
    }
    previous.syncRef = persistSession({ kind: "review", easy });
    renderCard();
  }

  function markPipeline(remembered) {
    const item = session.queue[0];
    if (!item || session.transitioning) return;
    const previous = rememberBeforeReviewMark();
    session.queue.shift();
    session.currentDraft = null;
    if (remembered) session.remembered += 1;
    else session.forgotten += 1;
    if (item.type === "sentence") {
      if (remembered) {
        if (easyWordStatus(session.deckId, item.key) === "unknown") insertAfterThreeWords(reviewWordItem(item));
      } else insertAfterThreeWords(reviewSentenceItem(item));
    } else {
      if (!remembered) {
        const count = wordForgetCount(session.deckId, item.key);
        previous.wordForgetCount = { deckId: session.deckId, key: item.key, count };
        setWordForgetCount(session.deckId, item.key, count + 1);
      }
      if (session.phase === "screen") {
        if (!remembered) {
          if (!session.pipelineHard.includes(item.key)) session.pipelineHard.push(item.key);
          session.pipelineProgress[item.key] = 0;
        } else {
          const count = (Number(session.pipelineScreenCounts[item.key]) || 0) + 1;
          session.pipelineScreenCounts[item.key] = count;
          if (count >= session.knownTarget) setEasyWordStatus(session.deckId, item.key, "known");
          else insertAfterThreeWords(reviewWordItem(item));
        }
      } else if (remembered) {
        const progress = (Number(session.pipelineProgress[item.key]) || 0) + 1;
        session.pipelineProgress[item.key] = progress;
        if (progress >= session.knownTarget) setEasyWordStatus(session.deckId, item.key, "known");
        else insertAfterThreeWords(reviewWordItem(item));
      } else {
        session.queue.unshift(reviewSentenceItem(item));
      }
    }
    previous.syncRef = persistSession({ kind: "review" });
    renderCard();
  }

  function rememberBeforeMark(card) {
    const previous = {
      queue: session.queue.slice(),
      cardId: card.id,
      cardState: {
        status: card.status,
        rememberStreak: card.rememberStreak,
        reviews: card.reviews,
      },
      completed: session.completed,
      remembered: session.remembered,
      forgotten: session.forgotten,
      combinedState: combinedHistoryState(),
    };
    session.history.push(previous);
    return previous;
  }

  function combinedHistoryState() {
    if (session.mode !== "combined") return null;
    return {
      phase: session.phase,
      sentenceQueue: session.sentenceQueue ? session.sentenceQueue.slice() : null,
      currentGroupIndex: session.currentGroupIndex,
      reviewingGroupIndex: session.reviewingGroupIndex,
      reviewCompleted: session.reviewCompleted || 0,
    };
  }

  function undoLastMark() {
    if (!session) return;
    if (session.transitioning) {
      clearTimeout(transitionTimer);
      session.transitioning = false;
      // 最后一处拼写完成但尚在跳转动画中时，先落下该标记，再立即撤回。
      applyRemembered();
    }
    const previous = session.history.pop();
    if (!previous) {
      focusNextCloze();
      return;
    }
    if (!previous.review) {
      const card = state.cards.find((item) => item.id === previous.cardId);
      if (card) Object.assign(card, previous.cardState);
    }
    session.queue = previous.queue;
    session.completed = previous.completed;
    session.remembered = previous.remembered;
    session.forgotten = previous.forgotten;
    session.currentDraft = null;
    if (previous.combinedState) Object.assign(session, previous.combinedState);
    if (previous.wordForgetCount) {
      setWordForgetCount(previous.wordForgetCount.deckId, previous.wordForgetCount.key, previous.wordForgetCount.count);
    }
    if (previous.easyWordState) {
      setEasyWordStatus(previous.easyWordState.deckId, previous.easyWordState.key, previous.easyWordState.status);
    }
    if (previous.easyProgress) {
      setEasyProgress(previous.easyProgress.deckId, previous.easyProgress.fastMode, previous.easyProgress.key, previous.easyProgress.value);
    }
    if (previous.easyRoundState) Object.assign(session, previous.easyRoundState);
    if (previous.pipelineState) Object.assign(session, previous.pipelineState);
    persistSession(previous.syncRef ? { kind: "undo", ref: previous.syncRef } : null);
    showView($("study-view"));
    renderCard();
  }

  function performStudyControl(key) {
    if (studyModalIsOpen()) return false;
    const canUndo = session && (!$("study-view").hidden || !$("complete-view").hidden);
    if (key === "Tab") {
      if (!canUndo) return false;
      pendingDecision = null;
      configureDecisionControls();
      undoLastMark();
      return true;
    }
    if ($("study-view").hidden) return false;
    if (key === "ArrowDown" || key === "ArrowUp") {
      pendingDecision = null;
      configureDecisionControls();
    }
    const actions = {
      ArrowUp: () => setMask(true),
      ArrowDown: () => setMask(false),
      ArrowLeft: handleLeftDecision,
      ArrowRight: handleRightDecision,
    };
    if (!actions[key]) return false;
    actions[key]();
    return true;
  }

  window.handleNativeStudyKey = function (key) {
    recordStudyActivity();
    return performStudyControl(key);
  };
  window.handleNativePhysicalKey = function (key, shiftKey) {
    recordStudyActivity();
    if (key === "Tab") return performStudyControl("Tab");
    if (key === "Space") return handlePhysicalSpace(Boolean(shiftKey));
    return false;
  };

  function finishSession() {
    if (!session) return;
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    notifyNativeManagedTextInputFocus(false);
    lastRenderedReviewType = null;
    stopStudyTimer();
    stopCardSpeech();
    const easyHasUnknown = (session.mode === "easyReview" || session.mode === "screenStrengthen")
      && easyWordItems(session.deckId).some((item) => easyWordStatus(session.deckId, item.key) === "unknown");
    if (easyHasUnknown) persistSession();
    else delete state.activeSessions[sessionKey(session.deckId, session.mode, session.mode === "easyReview" ? session.fastMode : null)];
    saveState();
    $("fast-review-summary").hidden = !(session.mode === "easyReview" && session.fastMode);
    if (session.mode === "knownReview") {
      $("complete-summary").textContent = state.language === "en"
        ? `Completed random review of ${session.initialCount} known words; remembered ${session.remembered} times and forgot ${session.forgotten} times this round.`
        : `已完成 ${session.initialCount} 个熟词的随机复习；本轮标记记住 ${session.remembered} 次，忘记 ${session.forgotten} 次。`;
      $("continue-button").hidden = true;
    } else if (session.mode === "easyReview") {
      const rememberedWords = session.easyCoreKeys.filter((key) => session.easyLastMarks[key] === "remember").length;
      const forgottenWords = session.easyCoreKeys.filter((key) => session.easyLastMarks[key] === "forget").length;
      const newlyKnown = session.easyCoreKeys.filter((key) => easyWordStatus(session.deckId, key) === "known").length;
      $("complete-summary").textContent = session.roundFinished
        ? (state.language === "en"
          ? `Final mark: remembered ${rememberedWords}, forgot ${forgottenWords}. Newly mastered: ${newlyKnown}.`
          : `本轮最后标记：记住 ${rememberedWords} 个，忘记 ${forgottenWords} 个；本轮新掌握 ${newlyKnown} 个。`)
        : (state.language === "en" ? "Round paused. Your progress has been saved." : "本轮已暂停，进度已保存。");
      if (session.fastMode) renderFastReviewSummary(session.deckId);
      $("continue-button").hidden = !easyHasUnknown;
    } else if (session.mode === "screenStrengthen") {
      const familiar = session.pipelineBatch.length - session.pipelineHard.length;
      const strengthened = session.pipelineHard.filter((key) => easyWordStatus(session.deckId, key) === "known").length;
      $("complete-summary").textContent = session.batchFinished
        ? (state.language === "en"
          ? `Screened ${session.pipelineBatch.length} words: ${familiar} familiar, ${session.pipelineHard.length} difficult; strengthened ${strengthened}.`
          : `本批筛选 ${session.pipelineBatch.length} 词：熟悉 ${familiar} 词、难词 ${session.pipelineHard.length} 词；强化掌握 ${strengthened} 词。`)
        : (state.language === "en" ? "Progress saved. Continue this batch when ready." : "进度已保存，可继续本批学习。");
      $("continue-button").hidden = !easyHasUnknown;
    } else if (session.mode === "combined") {
      $("complete-summary").textContent = state.language === "en"
        ? `Combined mode complete: all ${session.totalSentenceCount} sentence cards are known, with ${session.groups.length} word-review groups completed.`
        : `组合模式已完成：${session.totalSentenceCount} 张句子卡片均已掌握，并完成 ${session.groups.length} 组熟词复习。`;
      $("continue-button").hidden = true;
    } else {
      const known = state.cards.filter((card) => card.status === "known" && (!session.deckId || card.deckId === session.deckId)).length;
      $("complete-summary").textContent = state.language === "en"
        ? `Remembered ${session.remembered} times and forgot ${session.forgotten} times this round; ${known} cards are now known.`
        : `本轮记住 ${session.remembered} 次，忘记 ${session.forgotten} 次；当前已有 ${known} 张卡片达到 known。`;
      $("continue-button").hidden = !state.cards.some((card) => card.status !== "known" && (!session.deckId || card.deckId === session.deckId));
    }
    showView($("complete-view"));
  }

  function goHome() {
    clearTimeout(transitionTimer);
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    notifyNativeManagedTextInputFocus(false);
    lastRenderedReviewType = null;
    stopStudyTimer();
    stopCardSpeech();
    if (session && session.queue.length) persistSession();
    session = null;
    renderDashboard();
    showView($("dashboard-view"));
  }

  function renderFastReviewSummary(deckId) {
    const list = $("fast-review-summary-list");
    list.innerHTML = "";
    easyWordItems(deckId).forEach((item) => {
      const row = document.createElement("div");
      row.className = "easy-words-row";
      row.setAttribute("role", "row");
      const word = document.createElement("span");
      word.setAttribute("role", "cell");
      word.textContent = item.word;
      const count = document.createElement("strong");
      count.setAttribute("role", "cell");
      count.textContent = String(wordForgetCount(deckId, item.key));
      row.append(word, count);
      list.appendChild(row);
    });
  }

  function handleNativeBack() {
    if (sync && sync.backups && !$("cloud-backup-modal").hidden) {
      sync.backups.back();
      return true;
    }
    if (sync && !$("sync-modal").hidden) {
      sync.close();
      return true;
    }
    if (!$("card-editor-modal").hidden) {
      closeCardEditor();
      return true;
    }
    if (!$("study-settings-modal").hidden) {
      closeStudySettings();
      return true;
    }
    if (!$("combined-settings-modal").hidden) {
      closeCombinedSettings();
      return true;
    }
    if (!$("easy-words-modal").hidden) {
      closeEasyWords();
      return true;
    }
    if (!$("easy-review-settings-modal").hidden) {
      closeEasyReviewSettings();
      return true;
    }
    if (!$("deck-export-modal").hidden) {
      closeDeckExportModal();
      return true;
    }
    if (!$("language-modal").hidden) {
      closeLanguageSettings();
      return true;
    }
    if (!$("study-view").hidden || !$("complete-view").hidden) {
      goHome();
      return true;
    }
    return false;
  }

  window.handleNativeBack = handleNativeBack;

  function chooseFiles() { $("file-input").click(); }

  function openLanguageSettings() {
    updateLanguageSelection();
    $("language-modal").hidden = false;
  }

  function closeLanguageSettings() {
    $("language-modal").hidden = true;
  }

  function setLanguage(language) {
    if (language !== "zh" && language !== "en") return;
    state.language = language;
    saveState();
    closeLanguageSettings();
    applyLanguage(true);
    if (sync) sync.render();
  }

  $("add-button").addEventListener("click", chooseFiles);
  $("language-settings-button").addEventListener("click", openLanguageSettings);
  $("language-zh-button").addEventListener("click", () => setLanguage("zh"));
  $("language-en-button").addEventListener("click", () => setLanguage("en"));
  $("language-close-button").addEventListener("click", closeLanguageSettings);
  $("language-modal").addEventListener("click", (event) => {
    if (event.target === $("language-modal")) closeLanguageSettings();
  });
  $("export-current-button").addEventListener("click", safeAction(openDeckExportModal));
  $("empty-add-button").addEventListener("click", chooseFiles);
  $("file-input").addEventListener("change", (event) => importFiles(event.target.files));
  $("backup-button").addEventListener("click", downloadBackup);
  $("restore-button").addEventListener("click", chooseBackupFile);
  $("restore-file-input").addEventListener("change", (event) => restoreBackup(event.target.files[0]));
  $("start-all-button").addEventListener("click", () => openStudySettings(null));
  $("home-link").addEventListener("click", (event) => { event.preventDefault(); goHome(); });
  $("back-button").addEventListener("click", goHome);
  $("finish-button").addEventListener("click", goHome);
  $("complete-home-button").addEventListener("click", goHome);
  $("continue-button").addEventListener("click", () => {
    if (session && session.mode === "easyReview") startEasyReview(session.deckId, session.fastMode);
    else if (session && session.mode === "screenStrengthen") startPipeline(session.deckId);
    else startStudy(session && session.deckId, (session && session.knownTarget) || state.learningTarget);
  });
  $("tts-toggle-button").addEventListener("click", toggleTts);
  $("tts-speed-range").addEventListener("input", (event) => changeTtsRate(event.target.value));
  $("edit-card-button").addEventListener("click", openCardEditor);
  $("card-editor-textarea").addEventListener("input", updateEditorClozeCount);
  $("card-editor-textarea").addEventListener("focus", () => notifyNativeCardEditorFocus(true));
  $("card-editor-textarea").addEventListener("blur", () => notifyNativeCardEditorFocus(false));
  $("editor-save-button").addEventListener("click", saveCardEdit);
  $("editor-cancel-button").addEventListener("click", closeCardEditor);
  $("editor-close-button").addEventListener("click", closeCardEditor);
  $("card-editor-modal").addEventListener("click", (event) => {
    if (event.target === $("card-editor-modal")) closeCardEditor();
  });
  document.addEventListener("focusin", (event) => {
    if (isClozeTextInput(event.target)) notifyNativeManagedTextInputFocus(true);
  }, true);
  document.addEventListener("focusout", (event) => {
    if (!isClozeTextInput(event.target)) return;
    notifyNativeManagedTextInputFocus(isClozeTextInput(event.relatedTarget));
  }, true);
  $("target-count-range").addEventListener("input", (event) => {
    $("target-count-display").textContent = event.target.value;
  });
  $("settings-start-button").addEventListener("click", confirmStudySettings);
  $("settings-cancel-button").addEventListener("click", closeStudySettings);
  $("settings-close-button").addEventListener("click", closeStudySettings);
  $("study-settings-modal").addEventListener("click", (event) => {
    if (event.target === $("study-settings-modal")) closeStudySettings();
  });
  $("combined-target-range").addEventListener("input", (event) => {
    $("combined-target-value").textContent = state.language === "en" ? `${event.target.value} times` : `${event.target.value} 次`;
  });
  $("combined-group-range").addEventListener("input", (event) => {
    $("combined-group-value").textContent = state.language === "en" ? `${event.target.value} cards` : `${event.target.value} 张`;
  });
  $("combined-start-button").addEventListener("click", confirmCombinedSettings);
  $("combined-cancel-button").addEventListener("click", closeCombinedSettings);
  $("combined-close-button").addEventListener("click", closeCombinedSettings);
  $("combined-settings-modal").addEventListener("click", (event) => {
    if (event.target === $("combined-settings-modal")) closeCombinedSettings();
  });
  $("easy-words-start-button").addEventListener("click", confirmEasyWords);
  $("easy-words-fast-button").addEventListener("click", confirmEasyWordsFast);
  $("easy-words-pipeline-button").addEventListener("click", confirmEasyWordsPipeline);
  $("easy-words-reset-button").addEventListener("click", resetEasyWordStates);
  $("easy-words-cancel-button").addEventListener("click", closeEasyWords);
  $("easy-words-close-button").addEventListener("click", closeEasyWords);
  $("easy-words-modal").addEventListener("click", (event) => {
    if (event.target === $("easy-words-modal")) closeEasyWords();
  });
  $("easy-review-target").addEventListener("input", updateEasyReviewSettingsLabels);
  $("easy-review-size").addEventListener("input", updateEasyReviewSettingsLabels);
  $("easy-review-settings-confirm").addEventListener("click", confirmEasyReviewSettings);
  $("easy-review-settings-cancel").addEventListener("click", closeEasyReviewSettings);
  $("easy-review-settings-close").addEventListener("click", closeEasyReviewSettings);
  $("easy-review-settings-modal").addEventListener("click", (event) => {
    if (event.target === $("easy-review-settings-modal")) closeEasyReviewSettings();
  });
  $("deck-export-select-all").addEventListener("change", (event) => {
    $("deck-export-list").querySelectorAll('input[type="checkbox"]').forEach((box) => {
      box.checked = event.target.checked;
    });
    updateDeckExportSelection();
  });
  $("deck-export-confirm-button").addEventListener("click", safeAction(confirmDeckExport));
  $("deck-export-cancel-button").addEventListener("click", closeDeckExportModal);
  $("deck-export-close-button").addEventListener("click", closeDeckExportModal);
  $("deck-export-modal").addEventListener("click", (event) => {
    if (event.target === $("deck-export-modal")) closeDeckExportModal();
  });
  $("reveal-button").addEventListener("click", () => performStudyControl("ArrowUp"));
  $("hide-button").addEventListener("click", () => performStudyControl("ArrowDown"));
  $("forgot-button").addEventListener("click", () => handleStudyDecision("ArrowLeft"));
  $("remember-button").addEventListener("click", () => handleStudyDecision("ArrowRight"));
  $("undo-button").addEventListener("click", () => performStudyControl("Tab"));

  document.addEventListener("keydown", recordStudyActivity, true);
  document.addEventListener("pointerdown", handleStudyPointerDown, true);
  document.addEventListener("input", recordStudyActivity, true);
  window.flushLearningState = function () {
    if (session && session.queue.length) pauseStudyTimer();
    else saveState();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) window.flushLearningState();
  });
  if (!pageLifetime) window.addEventListener("pagehide", window.flushLearningState);

  document.addEventListener("keydown", (event) => {
    const key = resolveKeyboardKey(event);
    if (event.target === $("tts-speed-range") && key !== "Tab") return;
    const managedTarget = isManagedTextInput(event.target) ? event.target : document.activeElement;
    if (isClozeTextInput(managedTarget) && nativeHardwareKeyboardConnected()) {
      const printableText = printableTextFromDomKey(event);
      if (printableText && insertNativePrintableText(printableText)) {
        event.preventDefault();
        return;
      }
    }
    if (key === "Space" && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
      const target = managedTarget;
      if (isManagedTextInput(target)) return;
      if (handlePhysicalSpace(Boolean(event.shiftKey), target)) event.preventDefault();
      return;
    }
    if (!$("card-editor-modal").hidden) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCardEditor();
      }
      return;
    }
    if (key === "Tab" && event.repeat) {
      const canUndo = session && (!$("study-view").hidden || !$("complete-view").hidden);
      if (canUndo) event.preventDefault();
      return;
    }
    if (event.key === "Escape" && !$("study-settings-modal").hidden) {
      event.preventDefault();
      closeStudySettings();
      return;
    }
    if (event.key === "Escape" && !$("combined-settings-modal").hidden) {
      event.preventDefault();
      closeCombinedSettings();
      return;
    }
    if (event.key === "Escape" && !$("easy-words-modal").hidden) {
      event.preventDefault();
      closeEasyWords();
      return;
    }
    if (event.key === "Escape" && !$("easy-review-settings-modal").hidden) {
      event.preventDefault();
      closeEasyReviewSettings();
      return;
    }
    if (event.key === "Escape" && !$("deck-export-modal").hidden) {
      event.preventDefault();
      closeDeckExportModal();
      return;
    }
    if (event.key === "Escape" && !$("language-modal").hidden) {
      event.preventDefault();
      closeLanguageSettings();
      return;
    }
    if (performStudyControl(key)) {
      event.preventDefault();
    }
  });

  window.addEventListener("beforeunload", () => {
    stopStudyTimer();
    if (session && session.queue.length) persistSession();
    stopCardSpeech();
  });

  const repairedCombinedProgress = repairResetCombinedSessions();
  setupAppLayout();
  applyLanguage(false);
  renderDashboard();
  updateTtsButton();
  updateTtsRateControl();
  try {
    if (window.AnkiSyncClient) {
      sync = new window.AnkiSyncClient(state, {
        save: () => saveState(null, false),
        backup: serializeBackup,
        saveBackupFile,
        apply: installSharedProgress,
        mayApply: () => !session && !$("dashboard-view").hidden && !studyModalIsOpen(),
        signal: pageSignal,
      });
      void sync.applyRemote();
    }
  } catch (error) {
    console.error("Sync initialization failed", error);
  }
  if (!sync) {
    $("sync-button").hidden = false;
    $("sync-button").addEventListener("click", () =>
      toast(state.language === "en" ? "Sync could not start. Reopen the app or update it." : "同步组件启动失败，请重新打开应用或更新安装包。"));
  }
  if (/^https?:$/.test(location.protocol) && navigator.serviceWorker && !window.AndroidFileBridge) {
    navigator.serviceWorker.register("./sw.js?drive").catch(() => {});
  }
  await loadBundledFiles();
  if (pageSignal && pageSignal.aborted) return;
  app.hidden = false;
  if (repairedCombinedProgress) setTimeout(() => toast("已自动恢复组合模式进度，请继续学习"), 150);
})();
