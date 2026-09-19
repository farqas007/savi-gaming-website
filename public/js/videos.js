/* Homepage / watch-page video feed loader.
 *
 * Renders video cards (shared util.makeVideoCard), supports loading more pages
 * using the Worker's nextPageToken while never duplicating videos, and exposes
 * loading / error / empty states with a retry action.
 */
(function (window, document) {
  "use strict";

  var util = window.SaviUtil;
  var MAX_PAGES = 6;
  var FEED_CACHE_TTL = 5 * 60 * 1000;
  var gridStates = new WeakMap();
  var sentinelObserver = null;

  // Shared latest-feed cache. The first grid on a page starts a single
  // /api/videos request; every other grid reuses the same in-flight response
  // (sliced to its own limit) instead of firing its own request. A fresh
  // cached page is also reused on retries / repeat loads.
  var feedCache = { limit: 0, videos: [], nextPageToken: null, totalResults: null, fetchedAt: 0 };
  var feedInflight = null;

  function stateFor(grid) {
    if (!gridStates.has(grid)) {
      gridStates.set(grid, {
        page: 0,
        nextPageToken: null,
        seen: {},
        loading: false,
        done: false,
        sentinel: null
      });
    }
    return gridStates.get(grid);
  }

  function setState(grid, type, message, withRetry) {
    grid.textContent = "";
    grid.removeAttribute("aria-busy");
    var state = util.makeVideoState(type, message, withRetry, function () {
      loadFresh(grid);
    });
    grid.appendChild(state);
  }

  function render(grid, videos) {
    var state = stateFor(grid);
    var fragment = document.createDocumentFragment();
    var added = 0;
    videos.forEach(function (video) {
      if (!video || !video.id || state.seen[video.id]) return;
      state.seen[video.id] = true;
      fragment.appendChild(util.makeVideoCard(video));
      added++;
    });
    if (added) grid.appendChild(fragment);
    grid.removeAttribute("aria-busy");
  }

  function readConfig(grid) {
    return {
      limit: clampLimit(parseInt(grid.getAttribute("data-video-limit") || "9", 10)),
      exclude: (grid.getAttribute("data-exclude") || "").trim()
    };
  }

  function clampLimit(limit) {
    if (isNaN(limit) || limit < 1) return 9;
    return Math.min(limit, 50);
  }

  function applyExcludes(list, exclude) {
    if (!exclude) return list;
    return list.filter(function (video) { return video.id !== exclude; });
  }

  function getNextPageToken(grid) {
    return stateFor(grid).nextPageToken;
  }

  function setNextPageToken(grid, token) {
    stateFor(grid).nextPageToken = token || null;
  }

  function setLoading(grid, loading) {
    var state = stateFor(grid);
    state.loading = loading;
    if (grid) {
      if (loading) grid.setAttribute("aria-busy", "true");
      else grid.removeAttribute("aria-busy");
    }
  }

  function fetchFeed(limit, token) {
    var url = "/api/videos?limit=" + limit;
    if (token) url += "&pageToken=" + encodeURIComponent(token);
    return fetch(url)
      .then(function (response) {
        if (!response.ok) throw new Error("request-failed");
        return response.json();
      })
      .then(function (data) {
        if (!data || data.ok !== true || !Array.isArray(data.videos)) throw new Error("bad-response");
        return data;
      });
  }

  function fetchPage(grid, token) {
    return fetchFeed(readConfig(grid).limit, token);
  }

  function feedFresh() {
    return Array.isArray(feedCache.videos) && feedCache.videos.length > 0 &&
      (Date.now() - feedCache.fetchedAt) < FEED_CACHE_TTL;
  }

  // Pack one fetched page into the shape a grid needs. When the grid wants
  // fewer videos than the shared page holds, it can't continue its own token
  // chain (tokens advance by the shared page size), so it is page-1-only.
  function shareEntry(entry, neededLimit) {
    var limited = neededLimit < entry.limit;
    return {
      videos: limited ? entry.videos.slice(0, neededLimit) : entry.videos,
      nextPageToken: limited ? null : entry.nextPageToken,
      totalResults: entry.totalResults,
      pageLimited: limited
    };
  }

  function requestSharedFeed(neededLimit) {
    if (feedInflight) {
      return feedInflight.then(function (entry) {
        if (neededLimit <= entry.limit) return shareEntry(entry, neededLimit);
        return fetchFeed(neededLimit, null).then(function (data) {
          return { videos: data.videos, nextPageToken: data.nextPageToken, totalResults: data.totalResults, pageLimited: false };
        });
      });
    }
    if (feedFresh() && neededLimit <= feedCache.limit) {
      return Promise.resolve(shareEntry(feedCache, neededLimit));
    }
    feedInflight = fetchFeed(neededLimit, null)
      .then(function (data) {
        feedCache = {
          limit: neededLimit,
          videos: data.videos,
          nextPageToken: data.nextPageToken,
          totalResults: data.totalResults,
          fetchedAt: Date.now()
        };
        feedInflight = null;
        return data;
      })
      .catch(function (err) {
        feedInflight = null;
        throw err;
      });
    return feedInflight.then(function (entry) {
      return shareEntry(entry, neededLimit);
    });
  }

  function loadFresh(grid) {
    var config = readConfig(grid);
    var state = stateFor(grid);
    state.page = 0;
    state.seen = {};
    state.done = false;
    setLoading(grid, true);
    grid.textContent = "";
    grid.appendChild(util.makeVideoState("loading", "Loading latest videos\u2026"));
    return requestSharedFeed(config.limit)
      .then(function (entry) {
        var reconfig = readConfig(grid);
        var list = applyExcludes(entry.videos, reconfig.exclude);
        var st = stateFor(grid);
        st.nextPageToken = entry.pageLimited ? null : entry.nextPageToken;
        if (!list.length) {
          st.done = true;
          hideSentinel(grid);
          setState(grid, "empty", "No videos to show right now. Check back soon.");
          return;
        }
        render(grid, list);
        if (st.nextPageToken && st.page + 1 < MAX_PAGES) showSentinel(grid);
        else { st.done = true; hideSentinel(grid); }
      })
      .catch(function () {
        stateFor(grid).done = true;
        hideSentinel(grid);
        setState(grid, "error", "Videos are unavailable right now. Please try again later.", true);
      });
  }

  function loadMore(grid) {
    var state = stateFor(grid);
    if (state.loading || !state.nextPageToken || state.done) return;
    if (state.page + 1 >= MAX_PAGES) {
      state.done = true;
      hideSentinel(grid);
      return;
    }
    var token = state.nextPageToken;
    state.loading = true;
    setLoading(grid, true);
    return fetchPage(grid, token)
      .then(function (data) {
        var config = readConfig(grid);
        var list = applyExcludes(data.videos, config.exclude);
        state.page += 1;
        state.nextPageToken = data.nextPageToken || null;
        render(grid, list);
        if (state.nextPageToken && state.page + 1 < MAX_PAGES) showSentinel(grid);
        else { state.done = true; hideSentinel(grid); }
      })
      .catch(function () {
        // Keep existing content; surface a small retry state.
        var s = stateFor(grid);
        s.done = true;
        hideSentinel(grid);
        if (grid.parentElement) {
          var el = document.createElement("div");
          el.className = "video-sentinel";
          el.setAttribute("role", "alert");
          el.appendChild(util.makeVideoState(
            "error",
            "Couldn\u2019t load more videos.",
            true,
            function () {
              if (el.parentNode) el.parentNode.removeChild(el);
              s.done = false;
              loadMore(grid);
            }
          ));
          grid.parentElement.appendChild(el);
        }
      })
      .then(function () {
        setLoading(grid, false);
      });
  }

  function showSentinel(grid) {
    var state = stateFor(grid);
    if (state.sentinel || !grid.parentElement) return;
    var el = document.createElement("div");
    el.className = "video-sentinel";
    el.setAttribute("role", "status");
    el.appendChild(util.makeVideoState("loading", "Loading more videos\u2026"));
    grid.parentElement.appendChild(el);
    state.sentinel = el;
    observeSentinel(grid);
  }

  function hideSentinel(grid) {
    var state = stateFor(grid);
    if (state.sentinel) {
      stopObservingSentinel(state.sentinel);
      if (state.sentinel.parentNode) state.sentinel.parentNode.removeChild(state.sentinel);
      state.sentinel = null;
    }
  }

  function observeSentinel(grid) {
    if (!sentinelObserver) return;
    var state = stateFor(grid);
    if (!state.sentinel) return;
    stopObservingSentinel(state.sentinel);
    sentinelObserver.observe(state.sentinel);
  }

  function stopObservingSentinel(el) {
    if (sentinelObserver) sentinelObserver.unobserve(el);
  }

  window.SaviVideos = window.SaviVideos || {};
  window.SaviVideos.load = loadFresh;
  window.SaviVideos.loadMore = loadMore;
  window.SaviVideos.render = render;
  window.SaviVideos.getNextPageToken = getNextPageToken;
  window.SaviVideos.setNextPageToken = setNextPageToken;

  function init() {
    if ("IntersectionObserver" in window && !sentinelObserver) {
      sentinelObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var el = entry.target;
          document.querySelectorAll(".video-grid").forEach(function (grid) {
            var state = stateFor(grid);
            if (state.sentinel === el) loadMore(grid);
          });
        });
      }, { rootMargin: "240px 0px" });
    }
    document.querySelectorAll(".video-grid").forEach(function (grid) {
      loadFresh(grid);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window, document);