/* Shared helper utilities for the Savi Gaming site.
 * Works in the browser (window.SaviUtil) and in Node for tests (module.exports).
 * Everything here is DOM-safe: no innerHTML is ever used with untrusted data.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.SaviUtil = api;
  }
})(typeof self !== "undefined" ? self : null, function () {
  "use strict";

  var ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var TS_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(.+)$/;

  function createElement(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === "string") node.textContent = text;
    return node;
  }

  function formatDate(iso, opts) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, opts || { year: "numeric", month: "short", day: "numeric" });
  }

  function truncate(text, max) {
    var str = String(text || "").replace(/\s+/g, " ").trim();
    if (str.length <= max) return str;
    return str.slice(0, max - 1).replace(/[ ,;:.-]+$/, "") + "\u2026";
  }

  function formatCount(n) {
    if (n == null || isNaN(n) || n < 0) return "";
    if (n < 1000) return String(Math.floor(n));
    if (n < 1e6) {
      var k = n / 1e3;
      return (k >= 10 ? Math.round(k) : Math.round(k * 10) / 10) + "K";
    }
    var m = n / 1e6;
    return (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + "M";
  }

  function formatDuration(totalSeconds) {
    if (totalSeconds == null || isNaN(totalSeconds) || totalSeconds < 0) return "";
    var secs = Math.floor(totalSeconds);
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    if (h > 0) {
      return h + ":" + pad2(m) + ":" + pad2(s);
    }
    return m + ":" + pad2(s);
  }

  function pad2(n) {
    return String(n).length < 2 ? "0" + n : "" + n;
  }

  /* Parse chapters from description text. Every line that starts with a
   * timestamp like 0:00, 1:23, 12:34 or 1:02:45 followed by a title is
   * returned as { seconds, time, title }. */
  function parseTimestamps(text) {
    var out = [];
    if (!text || typeof text !== "string") return out;
    var lines = text.split(/\n/);
    for (var i = 0; i < lines.length; i++) {
      var match = TS_RE.exec(lines[i]);
      if (!match) continue;
      var m1 = parseInt(match[1], 10);
      var m2 = parseInt(match[2], 10);
      var m3 = match[3] ? parseInt(match[3], 10) : null;
      var seconds;
      var time;
      if (m3 !== null) {
        seconds = m1 * 3600 + m2 * 60 + m3;
        time = formatDuration(seconds);
      } else {
        seconds = m1 * 60 + m2;
        time = m1 + ":" + pad2(m2);
      }
      if (seconds < 0) continue;
      out.push({ seconds: seconds, time: time, title: match[4] });
    }
    return out;
  }

  function isValidVideoId(id) {
    return typeof id === "string" && ID_RE.test(id);
  }

  /* Split a description into safe, line-by-line parts. Every line that begins
   * with a timestamp followed by text becomes { isChapter, seconds, time, rest };
   * everything else is preserved verbatim as plain text. */
  function buildDescriptionLines(text) {
    var out = [];
    if (!text || typeof text !== "string") return out;
    var lines = text.split(/\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var match = TS_RE.exec(line);
      if (!match) {
        out.push({ isChapter: false, text: line });
        continue;
      }
      var m1 = parseInt(match[1], 10);
      var m2 = parseInt(match[2], 10);
      var m3 = match[3] ? parseInt(match[3], 10) : null;
      var seconds;
      var time;
      if (m3 !== null) {
        seconds = m1 * 3600 + m2 * 60 + m3;
        time = formatDuration(seconds);
      } else {
        seconds = m1 * 60 + m2;
        time = m1 + ":" + pad2(m2);
      }
      out.push({ isChapter: true, seconds: seconds, time: time, rest: match[4] });
    }
    return out;
  }

  function sanitizeVideo(video) {
    if (!video || typeof video !== "object") return null;
    if (!isValidVideoId(video.id)) return null;
    return {
      id: video.id,
      title: String(video.title || "").slice(0, 200),
      thumbnail: typeof video.thumbnail === "string" ? video.thumbnail.slice(0, 500) : "",
      channelTitle: String(video.channelTitle || "Savi Gaming").slice(0, 100),
      publishedAt: typeof video.publishedAt === "string" ? video.publishedAt : "",
      durationSeconds: typeof video.durationSeconds === "number" ? video.durationSeconds : null,
      isLive: video.isLive === true
    };
  }

  /* Build a video card element. Shared by the homepage feed, search results,
   * watch page "more videos", up-next and the local watch-later / history
   * sections. */
  function makeVideoCard(video) {
    var card = createElement("article", "video-card");
    var link = createElement("a", "video-thumb");
    link.href = "watch.html?v=" + encodeURIComponent(video.id);
    link.setAttribute("aria-label", "Watch: " + video.title);

    var img = createElement("img", "video-thumb-img");
    img.src = video.thumbnail || "";
    img.alt = video.title + " thumbnail";
    img.width = 640;
    img.height = 360;
    img.loading = "lazy";
    img.decoding = "async";

    var badges = createElement("span", "video-badges");
    if (video.isLive) {
      var live = createElement("span", "video-badge video-badge--live", "Live");
      live.setAttribute("aria-label", "Live now");
      badges.appendChild(live);
    }
    if (video.durationSeconds != null && video.durationSeconds > 0 && !video.isLive) {
      var dur = createElement("span", "video-badge video-badge--duration", formatDuration(video.durationSeconds));
      badges.appendChild(dur);
    }
    if (badges.childNodes.length) link.appendChild(badges);

    var play = document.createElement("span");
    play.className = "play-badge";
    play.setAttribute("aria-hidden", "true");
    play.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';

    link.appendChild(img);
    link.appendChild(play);

    var body = createElement("div", "video-card-body");
    body.appendChild(createElement("h3", "video-title", video.title));

    var metaParts = [];
    if (video.channelTitle) metaParts.push(video.channelTitle);
    var dateText = formatDate(video.publishedAt);
    if (dateText) metaParts.push(dateText);
    var views = formatCount(video.viewCount);
    if (views) metaParts.push(views + " views");
    if (metaParts.length) body.appendChild(createElement("p", "video-meta", metaParts.join(" \u00b7 ")));

    if (video.description) {
      body.appendChild(createElement("p", "video-desc", truncate(video.description, 120)));
    }

    card.appendChild(link);
    card.appendChild(body);
    return card;
  }

  function makeVideoState(type, message, withRetry, onRetry) {
    var state = createElement("div", "video-state video-state--" + type);
    state.setAttribute("role", type === "loading" ? "status" : "alert");
    if (type === "loading") {
      var spin = document.createElement("span");
      spin.className = "video-state-spin";
      spin.setAttribute("aria-hidden", "true");
      state.appendChild(spin);
    }
    state.appendChild(createElement("p", "video-state-msg", message));
    if (withRetry) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn--small btn--ghost video-state-btn";
      button.textContent = "Try again";
      if (typeof onRetry === "function") button.addEventListener("click", onRetry);
      state.appendChild(button);
    }
    return state;
  }

  function setBusy(el, busy) {
    if (!el) return;
    if (busy) el.setAttribute("aria-busy", "true");
    else el.removeAttribute("aria-busy");
  }

  return {
    createElement: createElement,
    formatDate: formatDate,
    truncate: truncate,
    formatCount: formatCount,
    formatDuration: formatDuration,
    parseTimestamps: parseTimestamps,
    buildDescriptionLines: buildDescriptionLines,
    isValidVideoId: isValidVideoId,
    sanitizeVideo: sanitizeVideo,
    makeVideoCard: makeVideoCard,
    makeVideoState: makeVideoState,
    setBusy: setBusy
  };
});