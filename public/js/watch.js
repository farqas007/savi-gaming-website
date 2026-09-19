/* Watch page controller: player wiring, video info, chapters, play queue,
 * channel card, comments, share, watch-later, and watch history.
 */
(function (window, document) {
  "use strict";

  var util = window.SaviUtil;
  var storage = window.SaviStorage;

  var ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var params = new URLSearchParams(window.location.search);
  var videoId = (params.get("v") || "").trim();

  var stage = document.getElementById("watch-stage");
  var infoWrap = document.getElementById("watch-info");
  var playerEl = document.getElementById("watch-player");
  var chromeEl = document.getElementById("player-chrome");
  var actionsRow = document.getElementById("watch-actions-row");
  var navWrap = document.getElementById("watch-nav");
  var channelCard = document.getElementById("channel-card");
  var commentsSection = document.getElementById("comments");
  var commentsList = document.getElementById("comments-list");
  var commentsMore = document.getElementById("comments-more");
  var commentsTotal = document.getElementById("comments-total");
  var laterSection = document.getElementById("watch-later-section");
  var historySection = document.getElementById("history-section");

  // Set data-exclude synchronously so videos.js never loads the current
  // video into #more-videos before watch.js's DOMContentLoaded handler runs.
  var moreGridEl = document.getElementById("more-videos");
  if (moreGridEl && videoId) moreGridEl.setAttribute("data-exclude", videoId);

  var currentVideo = null;
  var player = null;

  /* ---------- Player ---------- */

  function initPlayer() {
    if (!playerEl || !chromeEl) return;
    var fsWrapper = document.getElementById("fs-wrapper");
    player = window.SaviPlayer.init({
      playerEl: playerEl,
      chromeEl: chromeEl,
      fsWrapper: fsWrapper,
      videoId: videoId
    });
  }

  /* ---------- Errors ---------- */

  function showError(message, href, label) {
    if (stage) {
      stage.innerHTML = "";
      var state = document.createElement("div");
      state.className = "video-state video-state--error";
      state.setAttribute("role", "alert");
      var p = document.createElement("p");
      p.className = "watch-error-msg";
      p.textContent = message;
      state.appendChild(p);
      if (href) {
        var link = document.createElement("a");
        link.className = "btn btn--small btn--ghost video-state-btn";
        link.href = href;
        link.textContent = label || "Back to videos";
        state.appendChild(link);
      }
      stage.appendChild(state);
    }
    if (playerEl) {
      playerEl.innerHTML = "";
      playerEl.classList.remove("player-loading");
      var overlay = document.createElement("div");
      overlay.className = "video-state video-state--error player-error";
      overlay.setAttribute("role", "alert");
      var msg = document.createElement("p");
      msg.className = "video-state-msg";
      msg.textContent = message;
      overlay.appendChild(msg);
      if (href) {
        var back = document.createElement("a");
        back.className = "btn btn--small btn--ghost video-state-btn";
        back.href = href;
        back.textContent = label || "Back to videos";
        overlay.appendChild(back);
      }
      playerEl.appendChild(overlay);
    }
  }

  function showInfoBranch() {
    if (!infoWrap || currentVideo) return;
    infoWrap.textContent = "";
    infoWrap.appendChild(util.makeVideoState("loading", "Loading video details\u2026"));
  }

  /* ---------- Video info ---------- */

  function renderInfo(video) {
    currentVideo = video;
    if (!infoWrap) return;
    infoWrap.textContent = "";

    var title = document.createElement("h1");
    title.className = "watch-title";
    title.textContent = video.title;
    infoWrap.appendChild(title);

    var meta = document.createElement("p");
    meta.className = "watch-meta";
    var metaParts = [];
    if (video.channelTitle) metaParts.push(video.channelTitle);
    var dateText = util.formatDate(video.publishedAt, { year: "numeric", month: "long", day: "numeric" });
    if (dateText) metaParts.push(dateText);
    if (video.durationText) metaParts.push(video.durationText);
    if (video.viewCount != null) metaParts.push(util.formatCount(video.viewCount) + " views");
    if (video.isLive) metaParts.push("Live");
    meta.textContent = metaParts.join(" \u00b7 ");
    infoWrap.appendChild(meta);

    renderActions(video);
    renderChaptersAndDescription(video);
    renderQueue(video);

    document.title = video.title + " \u2014 Savi Gaming";
    updateMeta(video);
    updateJsonLd(video);

    storage.addToHistory(video);
    syncWatchLaterButton();
  }

  function renderActions(video) {
    if (!actionsRow) return;
    actionsRow.textContent = "";

    var svgShare = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>';
    var svgLink = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
    var svgSave = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';

    var share = document.createElement("button");
    share.type = "button";
    share.className = "btn btn--small btn--ghost watch-action";
    share.setAttribute("aria-label", "Share this video");
    share.innerHTML = svgShare;
    share.appendChild(document.createTextNode(" Share"));
    share.addEventListener("click", function () { shareVideo(); });

    var copy = document.createElement("button");
    copy.type = "button";
    copy.className = "btn btn--small btn--ghost watch-action";
    copy.setAttribute("aria-label", "Copy video link");
    copy.innerHTML = svgLink;
    copy.appendChild(document.createTextNode(" Copy link"));
    copy.addEventListener("click", function () { copyLink(); });

    var save = document.createElement("button");
    save.type = "button";
    save.className = "btn btn--small btn--ghost watch-action watch-later-btn";
    save.id = "btn-watch-later";
    save.setAttribute("aria-pressed", storage.isWatchLater(video.id) ? "true" : "false");
    save.innerHTML = svgSave;
    save.appendChild(document.createTextNode(" "));
    var saveText = document.createElement("span");
    saveText.className = "watch-later-label";
    saveText.textContent = storage.isWatchLater(video.id) ? "Saved" : "Save for later";
    save.appendChild(saveText);
    save.addEventListener("click", function () { toggleWatchLater(video, this); });

    actionsRow.appendChild(share);
    actionsRow.appendChild(copy);
    actionsRow.appendChild(save);
  }

  function renderChaptersAndDescription(video) {
    var description = document.createElement("div");
    description.className = "watch-description";

    var lines = util.buildDescriptionLines(video.description || "");
    var chapters = util.parseTimestamps(video.description || "");
    if (chapters.length) {
      var chaptersBox = document.createElement("div");
      chaptersBox.className = "watch-chapters";
      var chaptersTitle = document.createElement("h3");
      chaptersTitle.className = "watch-chapters-title";
      chaptersTitle.textContent = "Chapters";
      chaptersBox.appendChild(chaptersTitle);
      var listEl = document.createElement("ul");
      listEl.className = "watch-chapters-list";
      chapters.forEach(function (chapter) {
        var li = document.createElement("li");
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chapter-btn";
        btn.textContent = chapter.time;
        btn.setAttribute("aria-label", "Jump to " + chapter.time + ": " + chapter.title);
        btn.addEventListener("click", function () {
          if (player) player.seekTo(chapter.seconds);
          else showToast("Player isn't ready yet.");
        });
        li.appendChild(btn);
        li.appendChild(document.createTextNode(" " + chapter.title));
        listEl.appendChild(li);
      });
      chaptersBox.appendChild(listEl);
      description.appendChild(chaptersBox);
    }

    lines.forEach(function (part) {
      var line = document.createElement("p");
      line.className = "watch-desc-line";
      if (part.isChapter) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chapter-btn chapter-btn--inline";
        btn.textContent = part.time;
        btn.setAttribute("aria-label", "Jump to " + part.time);
        btn.addEventListener("click", function () {
          if (player) player.seekTo(part.seconds);
          else showToast("Player isn't ready yet.");
        });
        line.appendChild(btn);
        line.appendChild(document.createTextNode(" " + part.rest));
      } else {
        line.textContent = part.text;
      }
      description.appendChild(line);
    });

    infoWrap.appendChild(description);
  }

  /* ---------- Queue (previous / next / up next) ---------- */

  function renderQueue(video) {
    if (!navWrap) return;
    var container = document.createElement("div");
    container.className = "watch-queue";

    fetch("/api/videos?limit=50")
      .then(function (response) {
        if (!response.ok) throw new Error("request-failed");
        return response.json();
      })
      .then(function (data) {
        if (!data || data.ok !== true || !Array.isArray(data.videos)) throw new Error("bad-response");
        var list = data.videos.filter(function (v) { return v.id !== video.id; });
        var full = data.videos;
        var realIdx = full.findIndex(function (v) { return v.id === video.id; });
        var upNext = null;
        var prev = null;
        var next = null;
        if (realIdx >= 0) {
          prev = realIdx > 0 ? full[realIdx - 1] : null;
          next = realIdx < full.length - 1 ? full[realIdx + 1] : null;
          upNext = next || prev;
        } else if (full.length) {
          upNext = full[0];
        }

        if (upNext) {
          var upHead = document.createElement("h3");
          upHead.className = "watch-queue-title";
          upHead.textContent = "Up Next";
          container.appendChild(upHead);
          var upCard = util.makeVideoCard(upNext);
          upCard.classList.add("watch-upnext-card");
          container.appendChild(upCard);
        }

        if (prev || next) {
          var navRow = document.createElement("div");
          navRow.className = "watch-prevnext";
          if (prev) {
            var prevBtn = document.createElement("a");
            prevBtn.className = "btn btn--small btn--ghost";
            prevBtn.href = "watch.html?v=" + encodeURIComponent(prev.id);
            prevBtn.textContent = "\u2190 Previous video";
            navRow.appendChild(prevBtn);
          }
          if (next) {
            var nextBtn = document.createElement("a");
            nextBtn.className = "btn btn--small btn--ghost";
            nextBtn.href = "watch.html?v=" + encodeURIComponent(next.id);
            nextBtn.textContent = "Next video \u2192";
            navRow.appendChild(nextBtn);
          }
          container.appendChild(navRow);
        }

        if (!container.childNodes.length) {
          container = null;
        }
        if (container) {
          navWrap.textContent = "";
          navWrap.appendChild(container);
        }
      })
      .catch(function () {
        // Queue is optional; ignore failures silently.
        if (navWrap) navWrap.textContent = "";
      });
  }

  /* ---------- Channel card ---------- */

  function loadChannel() {
    if (!channelCard) return;
    channelCard.appendChild(util.makeVideoState("loading", "Loading channel\u2026"));
    fetch("/api/channel")
      .then(function (response) {
        if (!response.ok) throw new Error("request-failed");
        return response.json();
      })
      .then(function (data) {
        if (!data || data.ok !== true || !data.channel) throw new Error("bad-response");
        renderChannel(data.channel);
      })
      .catch(function () {
        channelCard.textContent = "";
      });
  }

  function renderChannel(channel) {
    if (!channelCard) return;
    channelCard.textContent = "";

    var card = document.createElement("div");
    card.className = "channel-card";

    var avatar = document.createElement("img");
    avatar.className = "channel-avatar";
    avatar.src = channel.avatar || "assets/images/logo-nav.png";
    avatar.alt = channel.title + " avatar";
    avatar.width = 64;
    avatar.height = 64;
    card.appendChild(avatar);

    var info = document.createElement("div");
    info.className = "channel-info";

    var name = document.createElement("a");
    name.className = "channel-name";
    name.href = "https://www.youtube.com/@savigaming06";
    name.target = "_blank";
    name.rel = "noopener noreferrer";
    name.textContent = channel.title || "Savi Gaming";
    info.appendChild(name);

    var meta = document.createElement("p");
    meta.className = "channel-meta";
    var metaParts = [];
    if (channel.customUrl) metaParts.push(channel.customUrl);
    if (channel.subscriberCount != null) metaParts.push(util.formatCount(channel.subscriberCount) + " subscribers");
    if (channel.videoCount != null) metaParts.push(util.formatCount(channel.videoCount) + " videos");
    meta.textContent = metaParts.join(" \u00b7 ");
    info.appendChild(meta);

    if (channel.description) {
      var desc = document.createElement("p");
      desc.className = "channel-desc";
      desc.textContent = util.truncate(channel.description, 140);
      info.appendChild(desc);
    }

    var subscribe = document.createElement("a");
    subscribe.className = "btn btn--small btn--primary channel-subscribe";
    subscribe.href = "https://www.youtube.com/@savigaming06";
    subscribe.target = "_blank";
    subscribe.rel = "noopener noreferrer";
    subscribe.textContent = "Subscribe on YouTube";
    card.appendChild(info);
    card.appendChild(subscribe);

    channelCard.appendChild(card);
  }

  /* ---------- Comments ---------- */

  var commentsState = { page: 0, nextPageToken: null, loaded: false };

  function loadComments(pageToken) {
    if (!commentsList || !commentsSection) return;
    if (!commentsState.loaded && !pageToken) {
      commentsList.textContent = "";
      commentsList.appendChild(util.makeVideoState("loading", "Loading comments\u2026"));
    }
    var url = "/api/comments?videoId=" + encodeURIComponent(videoId);
    if (pageToken) url += "&pageToken=" + encodeURIComponent(pageToken);
    fetch(url)
      .then(function (response) {
        if (!response.ok) throw new Error("request-failed");
        return response.json();
      })
      .then(function (data) {
        if (!data || data.ok !== true || !Array.isArray(data.comments)) throw new Error("bad-response");
        commentsState.loaded = true;
        commentsState.nextPageToken = data.nextPageToken || null;
        if (data.totalResults != null && commentsTotal) {
          commentsTotal.textContent = data.totalResults + " comments";
        } else if (commentsTotal) {
          commentsTotal.textContent = "Comments";
        }
        if (!data.comments.length) {
          renderCommentsEmpty();
          return;
        }
        data.comments.forEach(renderComment);
        syncCommentsMore();
      })
      .catch(function () {
        commentsState.loaded = true;
        if (commentsList) {
          commentsList.textContent = "";
          commentsList.appendChild(util.makeVideoState("error", "Comments are unavailable right now. Please try again later.", true, function () {
            loadComments(null);
          }));
        }
      });
  }

  function renderCommentsEmpty() {
    if (!commentsList) return;
    commentsList.textContent = "";
    var state = document.createElement("div");
    state.className = "comments-empty";
    var p = document.createElement("p");
    p.textContent = "No comments yet. Be the first to share your thoughts.";
    state.appendChild(p);
    var link = commentOnYouTubeLink();
    link.className = "btn btn--small btn--ghost";
    state.appendChild(link);
    commentsList.appendChild(state);
  }

  function renderComment(item) {
    if (!commentsList) return;
    var article = document.createElement("article");
    article.className = "comment";

    var avatar = document.createElement("img");
    avatar.className = "comment-avatar";
    avatar.src = item.avatar || "assets/images/logo-nav.png";
    avatar.alt = item.author + " avatar";
    avatar.width = 36;
    avatar.height = 36;
    avatar.loading = "lazy";
    avatar.decoding = "async";
    article.appendChild(avatar);

    var body = document.createElement("div");
    body.className = "comment-body";

    var head = document.createElement("p");
    head.className = "comment-head";
    var author = document.createElement("strong");
    author.textContent = item.author;
    head.appendChild(author);
    var date = util.formatDate(item.publishedAt);
    if (date) {
      head.appendChild(document.createTextNode(" \u00b7 " + date));
    }
    body.appendChild(head);

    var text = document.createElement("p");
    text.className = "comment-text";
    text.textContent = item.text;
    body.appendChild(text);

    var foot = document.createElement("p");
    foot.className = "comment-foot";
    if (item.likeCount != null && item.likeCount > 0) {
      foot.appendChild(document.createTextNode(util.formatCount(item.likeCount) + " likes"));
    }
    if (item.replyCount > 0) {
      if (foot.textContent) foot.appendChild(document.createTextNode(" \u00b7 "));
      foot.appendChild(document.createTextNode(item.replyCount + " repl" + (item.replyCount === 1 ? "y" : "ies")));
    }
    if (foot.childNodes.length) body.appendChild(foot);

    article.appendChild(body);
    commentsList.appendChild(article);
  }

  function commentOnYouTubeLink() {
    var link = document.createElement("a");
    link.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Comment on YouTube";
    return link;
  }

  function syncCommentsMore() {
    if (!commentsMore) return;
    if (commentsState.nextPageToken) {
      commentsMore.hidden = false;
      commentsMore.textContent = "Load more comments";
    } else {
      commentsMore.hidden = true;
    }
  }

  /* ---------- Share / copy ---------- */

  function shareVideo() {
    if (!currentVideo) return;
    var data = {
      title: currentVideo.title + " \u2014 Savi Gaming",
      text: currentVideo.title,
      url: window.location.href
    };
    if (navigator.share) {
      navigator.share(data).catch(function () {
        copyLink();
      });
    } else {
      copyLink();
    }
  }

  function copyLink() {
    var url = window.location.href;
    var done = function () { showToast("Link copied"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () { legacyCopy(url, done); });
    } else {
      legacyCopy(url, done);
    }
  }

  function legacyCopy(text, onDone) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      if (onDone) onDone();
    } catch (err) {
      showToast("Couldn't copy link automatically");
    }
    document.body.removeChild(ta);
  }

  /* ---------- Watch later ---------- */

  function toggleWatchLater(video, button) {
    var res = storage.addWatchLater(video);
    if (res.exists) {
      storage.removeWatchLater(video.id);
      showToast("Removed from watch later");
    } else {
      showToast("Saved to watch later");
    }
    syncWatchLaterButton();
    renderWatchLaterSection();
  }

  function syncWatchLaterButton() {
    var btn = document.getElementById("btn-watch-later");
    var label = document.querySelector(".watch-later-label");
    if (!btn) return;
    var saved = storage.isWatchLater(videoId);
    btn.setAttribute("aria-pressed", saved ? "true" : "false");
    if (label) label.textContent = saved ? "Saved" : "Save for later";
  }

  function renderWatchLaterSection() {
    if (!laterSection) return;
    laterSection.textContent = "";
    var items = storage.getWatchLater();
    if (!items.length) return;

    var head = document.createElement("div");
    head.className = "section-block-head";
    var heading = document.createElement("h2");
    heading.className = "section-title";
    heading.textContent = "Watch later";
    head.appendChild(heading);
    var clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "btn btn--small btn--ghost";
    clearBtn.textContent = "Clear watch later";
    clearBtn.addEventListener("click", function () {
      storage.clearWatchLater();
      renderWatchLaterSection();
      syncWatchLaterButton();
    });
    head.appendChild(clearBtn);
    laterSection.appendChild(head);

    var grid = document.createElement("div");
    grid.className = "video-grid";
    items.forEach(function (entry) {
      grid.appendChild(util.makeVideoCard(entry));
    });
    laterSection.appendChild(grid);
  }

  /* ---------- History ---------- */

  function renderHistorySection() {
    if (!historySection) return;
    historySection.textContent = "";
    var items = storage.getHistory();
    if (!items.length) return;

    var head = document.createElement("div");
    head.className = "section-block-head";
    var heading = document.createElement("h2");
    heading.className = "section-title";
    heading.textContent = "Recently watched";
    head.appendChild(heading);
    var clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "btn btn--small btn--ghost";
    clearBtn.textContent = "Clear history";
    clearBtn.addEventListener("click", function () {
      storage.clearHistory();
      renderHistorySection();
    });
    head.appendChild(clearBtn);
    historySection.appendChild(head);

    var grid = document.createElement("div");
    grid.className = "video-grid";
    items.forEach(function (entry) {
      grid.appendChild(util.makeVideoCard(entry));
    });
    historySection.appendChild(grid);
  }

  /* ---------- Meta / structured data ---------- */

  function updateMeta(video) {
    var desc = document.querySelector('meta[name="description"]');
    if (desc) {
      desc.setAttribute("content", (video.title + ". " + fmtDesc(video.description)).slice(0, 300));
    }
    var canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) {
      canonical.setAttribute("href", window.location.origin + window.location.pathname + "?v=" + encodeURIComponent(video.id));
    }
    var byId = {
      "og-title": video.title + " \u2014 Savi Gaming",
      "tw-title": video.title + " \u2014 Savi Gaming",
      "og-desc": fmtDesc(video.description).slice(0, 200),
      "tw-desc": fmtDesc(video.description).slice(0, 200),
      "og-image": video.thumbnail || "",
      "tw-image": video.thumbnail || "",
      "og-url": window.location.href
    };
    Object.keys(byId).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && byId[id]) el.setAttribute("content", byId[id]);
    });
  }

  function fmtDesc(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function updateJsonLd(video) {
    var script = document.getElementById("video-jsonld");
    if (!script) return;
    var data = {
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: video.title,
      description: video.description,
      thumbnailUrl: video.thumbnail ? [video.thumbnail] : [],
      uploadDate: video.publishedAt || "",
      embedUrl: window.location.origin + "/watch?v=" + video.id,
      contentUrl: "https://www.youtube.com/watch?v=" + video.id,
      publisher: {
        "@type": "Person",
        name: "Savi Gaming",
        url: "https://www.youtube.com/@savigaming06"
      }
    };
    if (video.duration) data.duration = video.duration;
    script.textContent = JSON.stringify(data);
  }

  /* ---------- Toast ---------- */

  function showToast(message) {
    var existing = document.querySelector(".toast");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    var toast = document.createElement("div");
    toast.className = "toast";
    toast.setAttribute("role", "status");
    toast.textContent = message;
    document.body.appendChild(toast);
    window.setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 2600);
  }

  /* ---------- Boot ---------- */

  function loadVideoDetail(id) {
    showInfoBranch();
    fetch("/api/video?id=" + encodeURIComponent(id))
      .then(function (response) {
        if (!response.ok) throw new Error("request-failed");
        return response.json();
      })
      .then(function (data) {
        if (!data || data.ok !== true || !data.video) throw new Error("bad-response");
        renderInfo(data.video);
      })
      .catch(function () {
        if (infoWrap) infoWrap.textContent = "";
        showError("This video is unavailable right now. Please try again later.", "index.html#videos", "Back to videos");
      });
  }

  function init() {
    var moreGrid = document.getElementById("more-videos");
    var backLink = document.getElementById("watch-back");
    if (!videoId || !util.isValidVideoId(videoId)) {
      showError("We couldn\u2019t find that video. Please head back to the homepage to browse Savi Gaming videos.", "index.html#videos", "Back to videos");
      return;
    }

    if (moreGrid) moreGrid.setAttribute("data-exclude", videoId);
    if (backLink) backLink.href = "index.html#videos";

    initPlayer();
    loadVideoDetail(videoId);
    loadChannel();
    loadComments(null);

    var cm = document.getElementById("comments-more");
    if (cm) cm.addEventListener("click", function () {
      loadComments(commentsState.nextPageToken);
    });

    renderWatchLaterSection();
    renderHistorySection();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window, document);