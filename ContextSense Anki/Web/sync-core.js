(function () {
  "use strict";

  const types = ["deck", "card", "study", "forget", "easy", "practice"];
  const emptyStudy = { status: "unknown", rememberStreak: 0, reviews: 0 };
  const emptyGeneration = { study: "", easy: "" };
  const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
  const sha256Pattern = /^[a-f0-9]{64}$/;
  const encoder = new TextEncoder();
  const maxContentBytes = 256 * 1024;
  const count = (value) => Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(value) || 0)));
  const status = (value) => value === "known" ? "known" : "unknown";
  const keyOf = (type, deck, key = "", mode = "") => JSON.stringify([type, deck, key, mode]);
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

  function randomHex(bytes) {
    return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function studyValue(card) {
    return { status: status(card.status), rememberStreak: count(card.rememberStreak), reviews: count(card.reviews) };
  }

  function project(state) {
    const rows = new Map();
    const put = (type, deck, key, mode, value) => rows.set(keyOf(type, deck, key, mode), value);
    for (const deck of state.decks) {
      put("deck", deck.id, "", "", { name: deck.name, createdAt: count(deck.createdAt) });
    }
    for (const card of state.cards) {
      put("card", card.deckId, card.id, "", { content: card.content, order: count(card.order) });
      const progress = studyValue(card);
      if (!same(progress, emptyStudy)) put("study", card.deckId, card.id, "", progress);
    }
    const forgetCounts = state.wordForgetCounts || {};
    const easyStates = state.easyWordStates || {};
    const easyProgress = state.easyWordProgress || {};
    for (const deck of state.decks) {
      for (const [key, value] of Object.entries(forgetCounts[deck.id] || {})) {
        if (count(value)) put("forget", deck.id, key, "", count(value));
      }
      for (const [key, value] of Object.entries(easyStates[deck.id] || {})) {
        if (value === "known") put("easy", deck.id, key, "", "known");
      }
      const progress = easyProgress[deck.id] || {};
      for (const mode of ["combo", "fast"]) {
        for (const [key, value] of Object.entries(progress[mode] || {})) {
          if (count(value)) put("practice", deck.id, key, mode, count(value));
        }
      }
    }
    return rows;
  }

  function nested(object, key) {
    if (!owns(object, key)) object[key] = Object.create(null);
    return object[key];
  }

  function materialize(rows) {
    const decks = [];
    const cards = [];
    const wordForgetCounts = Object.create(null);
    const easyWordStates = Object.create(null);
    const easyWordProgress = Object.create(null);
    for (const [identity, value] of rows) {
      const [type, deckId, key, mode] = JSON.parse(identity);
      if (!rows.has(keyOf("deck", deckId))) continue;
      if (type === "deck") decks.push({ id: deckId, name: value.name, createdAt: value.createdAt });
      if (type === "card") cards.push({
        id: key, deckId, content: value.content, order: value.order,
        ...studyValue(rows.get(keyOf("study", deckId, key)) || emptyStudy),
      });
      if (type === "forget") nested(wordForgetCounts, deckId)[key] = value;
      if (type === "easy") nested(easyWordStates, deckId)[key] = value;
      if (type === "practice") nested(nested(easyWordProgress, deckId), mode)[key] = value;
    }
    decks.sort((a, b) => a.createdAt - b.createdAt);
    cards.sort((a, b) => a.order - b.order);
    return { decks, cards, wordForgetCounts, easyWordStates, easyWordProgress };
  }

  function patch(type, deck, key, mode, value, view) {
    const generation = view.generations.get(deck) || emptyGeneration;
    const change = { type, deck, key, mode, value };
    if (type === "card" || type === "deck") change.base = view.versions.get(keyOf(type, deck, key, mode)) || "";
    else {
      change.studyGeneration = generation.study;
      if (type === "easy" || type === "practice") change.easyGeneration = generation.easy;
    }
    return change;
  }

  function changesBetween(previous, next, view, action) {
    const changes = [];
    const easy = action && action.easy;
    const grade = action && action.grade;
    const omit = (type, deck) => action && action.deck === deck && (
      action.kind === "deleteDeck" ||
      (action.kind === "resetDeck" && !["deck", "card"].includes(type)) ||
      (action.kind === "resetEasy" && ["easy", "practice"].includes(type))
    );
    for (const identity of new Set([...previous.keys(), ...next.keys()])) {
      const [type, deck, key, mode] = JSON.parse(identity);
      const before = previous.get(identity);
      const after = next.get(identity);
      if (same(before, after) || omit(type, deck)) continue;
      const easyMatch = easy && easy.deck === deck && easy.key === key;
      if (easyMatch && type === "easy") continue;
      const change = patch(type, deck, key, mode, after === undefined ? null : after, view);
      if (type === "study" && grade && grade.card === key && grade.deck === deck) {
        change.value = null;
        change.grade = { remembered: grade.remembered, target: grade.target };
      } else if (type === "study" && after && after.status === "known" && (before || emptyStudy).reviews === after.reviews &&
        (before || emptyStudy).rememberStreak === after.rememberStreak) {
        change.value = null;
        change.promote = true;
      } else if (type === "forget" && action && action.kind === "review") {
        change.value = null;
        change.delta = count(after) - count(before);
      } else if (type === "practice" && easyMatch && easy.mode === mode) {
        continue;
      }
      changes.push(change);
    }
    if (easy) {
      const { deck, key, mode, remembered, target } = easy;
      const change = patch("practice", deck, key, mode, null, view);
      change.grade = { remembered, target };
      changes.push(change);
    }
    return changes;
  }

  function orderedReview(previous, grade) {
    const before = previous || emptyStudy;
    const rememberStreak = grade.remembered ? count(before.rememberStreak + 1) : 0;
    return {
      status: grade.remembered && (before.status === "known" || rememberStreak >= grade.target) ? "known" : "unknown",
      rememberStreak,
      reviews: count(before.reviews + 1),
    };
  }

  function blankView() {
    return {
      rows: new Map(), generations: new Map(), versions: new Map(),
      deletedDecks: new Set(), deletedCards: new Set(), conflicts: new Map(), seen: new Set(),
    };
  }

  function replay(operations) {
    const view = blankView();
    const undone = new Set(operations.filter((op) => op.kind === "undo").map((op) => op.ref));
    for (const operation of operations) applyOperation(view, operation, undone);
    return view;
  }

  function applyOperation(view, operation, undone = new Set()) {
    if (view.seen.has(operation.id)) return;
    view.seen.add(operation.id);
    const { id, kind, deck } = operation;
    if (kind === "undo" || (kind === "review" && undone.has(id))) return;
    if (kind === "deleteDeck") {
      view.deletedDecks.add(deck);
      for (const key of view.rows.keys()) if (JSON.parse(key)[1] === deck) view.rows.delete(key);
      for (const [key, conflict] of view.conflicts) if (conflict.change.deck === deck) view.conflicts.delete(key);
      return;
    }
    if (kind === "resetDeck" || kind === "resetEasy") {
      if (view.deletedDecks.has(deck)) return;
      const generation = view.generations.get(deck) || emptyGeneration;
      const resetStudy = kind === "resetDeck";
      view.generations.set(deck, { study: resetStudy ? id : generation.study, easy: id });
      for (const key of view.rows.keys()) {
        const [type, rowDeck] = JSON.parse(key);
        if (rowDeck === deck && (["easy", "practice"].includes(type) || (resetStudy && ["study", "forget"].includes(type)))) {
          view.rows.delete(key);
        }
      }
      return;
    }
    for (const change of operation.changes || []) {
      if (view.deletedDecks.has(change.deck)) continue;
      const identity = keyOf(change.type, change.deck, change.key, change.mode);
      const cardIdentity = keyOf("card", change.deck, change.key);
      if (["card", "study"].includes(change.type) && view.deletedCards.has(cardIdentity)) continue;
      const generation = view.generations.get(change.deck) || emptyGeneration;
      const previous = view.rows.get(identity);
      if (change.type === "card" || change.type === "deck") {
        if (change.type === "card" && change.value === null) {
          view.deletedCards.add(identity);
          view.rows.delete(keyOf("study", change.deck, change.key));
        } else if (kind !== "seed" && change.base !== (view.versions.get(identity) || "") && !same(previous, change.value)) {
          view.conflicts.set(id, { change });
          continue;
        }
        view.versions.set(identity, id);
      } else if (change.studyGeneration !== generation.study ||
        (["easy", "practice"].includes(change.type) && change.easyGeneration !== generation.easy)) {
        continue;
      }
      if (kind === "resolve") view.conflicts.delete(operation.ref);
      let value = change.value;
      if (change.grade && change.type === "study") value = orderedReview(previous, change.grade);
      if (change.grade && change.type === "practice") {
        value = count(count(previous) + (change.grade.remembered ? 1 : -1));
        if (value >= change.grade.target) view.rows.set(keyOf("easy", change.deck, change.key), "known");
      }
      if (change.promote) value = { ...(previous || emptyStudy), status: "known" };
      if (change.delta !== undefined) value = count(count(previous) + change.delta);
      if (value === null || value === 0 || value === "unknown" || (change.type === "study" && same(value, emptyStudy))) {
        view.rows.delete(identity);
      } else {
        view.rows.set(identity, value);
      }
    }
  }

  function validId(value) {
    return typeof value === "string" && idPattern.test(value) && !owns(Object.prototype, value);
  }

  function validEntityId(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 256 && !owns(Object.prototype, value);
  }

  function validChange(change) {
    if (!isObject(change) || !types.includes(change.type) || !validEntityId(change.deck) ||
      typeof change.key !== "string" || typeof change.mode !== "string" || !owns(change, "value")) return false;
    const { type, key, mode, value } = change;
    if (type === "deck" ? key !== "" : ["card", "study"].includes(type) ? !validEntityId(key) : !key || key.length > 1024) return false;
    if (type === "practice" ? !["combo", "fast"].includes(mode) : mode !== "") return false;
    if (type === "card" || type === "deck") {
      if (change.base !== "" && !validId(change.base)) return false;
    } else {
      if (change.studyGeneration !== "" && !validId(change.studyGeneration)) return false;
      if (["easy", "practice"].includes(type) && change.easyGeneration !== "" && !validId(change.easyGeneration)) return false;
    }
    if (change.grade !== undefined && (!["study", "practice"].includes(type) || !isObject(change.grade) ||
      typeof change.grade.remembered !== "boolean" || !Number.isSafeInteger(change.grade.target) ||
      change.grade.target < 1 || change.grade.target > 10000)) return false;
    if (change.promote !== undefined && (type !== "study" || change.promote !== true)) return false;
    if (change.delta !== undefined && (type !== "forget" || !Number.isSafeInteger(change.delta) ||
      Math.abs(change.delta) > 1)) return false;
    if (value === null) return type !== "deck";
    if (type === "deck") return isObject(value) && typeof value.name === "string" && value.name.length <= 4096 && count(value.createdAt) === value.createdAt;
    if (type === "card") return isObject(value) && typeof value.content === "string" &&
      encoder.encode(value.content).length <= maxContentBytes && count(value.order) === value.order;
    if (type === "study") return isObject(value) && same(studyValue(value), {
      status: value.status, rememberStreak: value.rememberStreak, reviews: value.reviews,
    });
    if (type === "easy") return value === "known" || value === "unknown";
    return count(value) === value;
  }

  function validOperation(op) {
    if (!isObject(op) || !validId(op.id)) return false;
    if (["deleteDeck", "resetDeck", "resetEasy"].includes(op.kind)) return validEntityId(op.deck);
    if (op.kind === "undo") return validId(op.ref);
    if (!["seed", "patch", "review", "resolve"].includes(op.kind) ||
      !Array.isArray(op.changes) || !op.changes.length || op.changes.length > (op.kind === "review" ? 8 : 1)) return false;
    if (op.kind === "resolve" && (!validId(op.ref) || !op.changes[0] || !["card", "deck"].includes(op.changes[0].type))) return false;
    return op.changes.every(validChange);
  }

  const root = typeof window === "object" ? window : globalThis;
  root.AnkiSyncCore = {
    blankView, applyOperation, replay, project, materialize, changesBetween, patch, randomHex,
    keyOf, same, validOperation, sha256Pattern,
  };
})();
