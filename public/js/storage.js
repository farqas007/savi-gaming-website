/* Local, dependency-free storage for Savi Gaming's watch-later list and watch
 * history. Persisted in localStorage; an injectable store keeps this testable
 * in Node. All reads are validated before use so a corrupt localStorage can
 * never break the page.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.SaviStorage = api;
  }
})(typeof self !== "undefined" ? self : null, function () {
  "use strict";

  var KEYS = {
    watchLater: "savi_watch_later",
    history: "savi_history"
  };
  var HISTORY_MAX = 20;
  var LIST_MAX = 200;
  var ID_RE = /^[A-Za-z0-9_-]{11}$/;

  function defaultStore() {
    try {
      if (typeof localStorage !== "undefined" && localStorage) return localStorage;
    } catch (err) {
      // Private mode or blocked storage.
    }
    return null;
  }

  function parseArray(store, key) {
    if (!store) return [];
    var raw;
    try {
      raw = store.getItem(key);
    } catch (err) {
      return [];
    }
    if (!raw) return [];
    try {
      var value = JSON.parse(raw);
      if (!Array.isArray(value)) return [];
      return value.filter(isValidEntry).slice(0, LIST_MAX);
    } catch (err) {
      return [];
    }
  }

  function isValidEntry(entry) {
    return !!entry &&
      typeof entry === "object" &&
      typeof entry.id === "string" &&
      ID_RE.test(entry.id) &&
      typeof entry.title === "string";
  }

  function write(store, key, entries) {
    if (!store) return false;
    try {
      store.setItem(key, JSON.stringify(entries));
      return true;
    } catch (err) {
      return false;
    }
  }

  /* Convert a video object into the small shape we store locally. */
  function toEntry(video) {
    var clean = {
      id: String(video && video.id || ""),
      title: String(video && video.title || "").slice(0, 200),
      thumbnail: String(video && video.thumbnail || "").slice(0, 500),
      channelTitle: String(video && video.channelTitle || "Savi Gaming").slice(0, 100),
      publishedAt: String(video && video.publishedAt || ""),
      durationSeconds: typeof video.durationSeconds === "number" ? video.durationSeconds : null,
      isLive: !!(video && video.isLive)
    };
    return clean;
  }

  /* Watch later */
  function getWatchLater(store) {
    return parseArray(store || defaultStore(), KEYS.watchLater);
  }

  function addWatchLater(video, store) {
    var s = store || defaultStore();
    var entry = toEntry(video);
    if (!isValidEntry(entry)) return { added: false };
    var list = parseArray(s, KEYS.watchLater);
    var exists = list.some(function (e) { return e.id === entry.id; });
    if (!exists) {
      list.unshift(entry);
      write(s, KEYS.watchLater, list.slice(0, LIST_MAX));
      return { added: true, exists: false };
    }
    return { added: false, exists: true };
  }

  function removeWatchLater(id, store) {
    var s = store || defaultStore();
    var list = parseArray(s, KEYS.watchLater);
    var next = list.filter(function (e) { return e.id !== id; });
    if (next.length !== list.length) {
      write(s, KEYS.watchLater, next);
      return true;
    }
    return false;
  }

  function isWatchLater(id, store) {
    var s = store || defaultStore();
    return parseArray(s, KEYS.watchLater).some(function (e) { return e.id === id; });
  }

  function clearWatchLater(store) {
    var s = store || defaultStore();
    if (s) {
      try { s.removeItem(KEYS.watchLater); } catch (err) { /* noop */ }
    }
  }

  /* Watch history */
  function getHistory(store) {
    return parseArray(store || defaultStore(), KEYS.history);
  }

  function addToHistory(video, store, max) {
    var s = store || defaultStore();
    var entry = toEntry(video);
    if (!isValidEntry(entry)) return;
    var list = parseArray(s, KEYS.history);
    var filtered = list.filter(function (e) { return e.id !== entry.id; });
    var watchedAt = new Date().toISOString();
    entry.watchedAt = watchedAt;
    filtered.unshift(entry);
    write(s, KEYS.history, filtered.slice(0, max || HISTORY_MAX));
  }

  function clearHistory(store) {
    var s = store || defaultStore();
    if (s) {
      try { s.removeItem(KEYS.history); } catch (err) { /* noop */ }
    }
  }

  return {
    KEYS: KEYS,
    HISTORY_MAX: HISTORY_MAX,
    getWatchLater: getWatchLater,
    addWatchLater: addWatchLater,
    removeWatchLater: removeWatchLater,
    isWatchLater: isWatchLater,
    clearWatchLater: clearWatchLater,
    getHistory: getHistory,
    addToHistory: addToHistory,
    clearHistory: clearHistory,
    isValidEntry: isValidEntry,
    toEntry: toEntry
  };
});