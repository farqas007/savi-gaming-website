/* Savi Gaming-only search.
 *
 * - searches are always scoped to the Savi Gaming channel (server-side)
 * - query is mirrored into the URL (readable / shareable, restored on load)
 * - paginated with the Worker's nextPageToken and a "Load more" button
 * - explicit loading / empty / error / retry states
 */
(function (window, document) {
  "use strict";

  var util = window.SaviUtil;
  var MAX_PAGES = 6;
  var currentQuery = "";
  var pageState = { page: 0, nextPageToken: null, seen: {} };

  function performSearch(q) {
    var results = document.getElementById("search-results");
    var summary = document.getElementById("search-summary");
    if (!results || !q) return;

    currentQuery = q;
    pageState = { page: 0, nextPageToken: null, seen: {} };
    updateUrl(q);
    results.setAttribute("aria-busy", "true");
    results.textContent = "";
    results.appendChild(util.makeVideoState("loading", "Searching Savi Gaming videos\u2026"));
    renderSummary("");

    fetchSearch(q, null)
      .then(function (data) {
        var videos = dedupe(data.videos);
        render(results, videos);
        pageState.nextPageToken = data.nextPageToken || null;
        renderSummary(countLabel(data.totalResults, videos.length));
        syncLoadMore();
        if (!videos.length) {
          setState(results, "empty", "No Savi Gaming videos found for \u201c" + q + "\u201d.");
        }
      })
      .catch(function () {
        setState(results, "error", "Search is unavailable right now. Please try again later.", true);
      })
      .then(function () {
        results.removeAttribute("aria-busy");
      });
  }

  function loadMore() {
    var results = document.getElementById("search-results");
    if (!results) return;
    if (!pageState.nextPageToken) return;
    if (pageState.page + 1 >= MAX_PAGES) {
      hideLoadMore();
      return;
    }
    var button = document.getElementById("search-more");
    var token = pageState.nextPageToken;
    pageState.page += 1;
    if (button) {
      button.disabled = true;
      button.textContent = "Loading\u2026";
    }
    fetchSearch(currentQuery, token)
      .then(function (data) {
        var videos = dedupe(data.videos);
        render(results, videos);
        pageState.nextPageToken = data.nextPageToken || null;
        syncLoadMore();
        if (!pageState.nextPageToken) hideLoadMore();
      })
      .catch(function () {
        // Keep what we have; let the user retry by clicking again.
        pageState.page -= 1;
        syncLoadMore();
      })
      .then(function () {
        if (button) {
          button.disabled = false;
          button.textContent = "Load more results";
        }
      });
  }

  function fetchSearch(q, pageToken) {
    var url = "/api/search?q=" + encodeURIComponent(q);
    if (pageToken) url += "&pageToken=" + encodeURIComponent(pageToken);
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

  function dedupe(videos) {
    var out = [];
    videos.forEach(function (video) {
      if (!video || !video.id || pageState.seen[video.id]) return;
      pageState.seen[video.id] = true;
      out.push(video);
    });
    return out;
  }

  function render(results, videos) {
    var fragment = document.createDocumentFragment();
    videos.forEach(function (video) {
      fragment.appendChild(util.makeVideoCard(video));
    });
    results.appendChild(fragment);
  }

  function countLabel(total, shown) {
    if (total == null) return "";
    if (total <= 0) return "No results";
    return "About " + total.toLocaleString() + (shown != null && shown < total ? " results" : " result" + (total === 1 ? "" : "s"));
  }

  function renderSummary(label) {
    var summary = document.getElementById("search-summary");
    if (!summary) return;
    summary.textContent = label;
  }

  function syncLoadMore() {
    var button = document.getElementById("search-more");
    if (!button) return;
    if (pageState.nextPageToken && pageState.page + 1 < MAX_PAGES) {
      button.hidden = false;
    } else {
      button.hidden = true;
    }
  }

  function hideLoadMore() {
    var button = document.getElementById("search-more");
    if (button) button.hidden = true;
  }

  function setState(results, type, message, withRetry) {
    results.textContent = "";
    results.removeAttribute("aria-busy");
    results.appendChild(util.makeVideoState(type, message, withRetry, function () {
      performSearch(currentQuery);
    }));
    hideLoadMore();
  }

  function updateUrl(q) {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set("q", q);
      history.replaceState(null, "", url.toString());
    } catch (err) { /* noop */ }
  }

  function clearUrl() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete("q");
      history.replaceState(null, "", url.toString());
    } catch (err) { /* noop */ }
  }

  function clearSearch() {
    var input = document.getElementById("search-input");
    var results = document.getElementById("search-results");
    var summary = document.getElementById("search-summary");
    currentQuery = "";
    pageState = { page: 0, nextPageToken: null, seen: {} };
    clearUrl();
    if (input) input.value = "";
    if (results) {
      results.textContent = "";
      results.removeAttribute("aria-busy");
    }
    if (summary) summary.textContent = "";
    hideLoadMore();
    if (input) input.focus();
  }

  function init() {
    var form = document.getElementById("search-form");
    if (!form) return;

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var input = document.getElementById("search-input");
      var q = (input ? input.value : "").trim();
      if (!q) {
        if (input) input.focus();
        return;
      }
      performSearch(q);
    });

    var reset = form.querySelector(".search-reset");
    if (reset) reset.addEventListener("click", clearSearch);

    var more = document.getElementById("search-more");
    if (more) more.addEventListener("click", loadMore);

    // Restore a query from the URL (?q=) so shared searches re-run.
    var params = new URLSearchParams(window.location.search);
    var q = (params.get("q") || "").trim();
    if (q) {
      var input = document.getElementById("search-input");
      if (input) input.value = q;
      performSearch(q);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window, document);