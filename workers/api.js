const CHANNEL_ID = "UCl9xAVm-OEIifsacGDMzHLg";
const YT_BASE = "https://www.googleapis.com/youtube/v3";
// Canonical origin used for server-rendered /watch links and structured data.
// Update this if the site is ever served from a custom domain.
const SITE_ORIGIN = "https://savi-gaming-api.farqas007.workers.dev";
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 50;
const SEARCH_LIMIT = 12;
const SEARCH_LIMIT_MAX = 20;
const COMMENT_LIMIT = 20;
const COMMENT_LIMIT_MAX = 40;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PAGE_TOKEN_RE = /^[A-Za-z0-9_\-=]{4,300}$/;
// The uploads playlist ID is a constant property of the (fixed) channel, so it
// is cached in-memory for the life of an isolate instead of being looked up on
// every /api/videos request. If the cache is cold or expired, the channel is
// looked up fresh, so stale data can never block correct video results.
const UPLOADS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let uploadsPlaylistCache = { id: null, fetchedAt: 0 };
const UPLOADS_SEARCH_CACHE_TTL_MS = 60 * 60 * 1000;
let uploadsSearchCache = { items: null, fetchedAt: 0 };
const DEFAULT_CACHE = "public, s-maxage=600, stale-while-revalidate=86400";
const SEARCH_CACHE = "public, s-maxage=120, stale-while-revalidate=600";
const COMMENTS_CACHE = "public, s-maxage=120, stale-while-revalidate=600";
const CHANNEL_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400";
const SSR_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400";

const CSP =
  "default-src 'self'; " +
  "img-src 'self' data: blob: https://i.ytimg.com https://yt3.googleusercontent.com https://yt3.ggpht.com; " +
  "media-src 'self' blob:; " +
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com; " +
  "script-src 'self' https://www.youtube.com https://s.ytimg.com; " +
  "style-src 'self' 'unsafe-inline'; " +
  "connect-src 'self' https://www.youtube.com https://*.google.com; " +
  "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; " +
  "upgrade-insecure-requests";

const SECURITY_HEADERS = {
  "content-security-policy": CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()"
};

// Bot / crawler / social-network user agents that benefit from server-rendered
// /watch preview pages (Open Graph / Twitter Cards / structured data).
const BOT_RE = /bot\b|spider|crawl|slurp|facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|discordbot|whatsapp|telegrambot|pinterest|vkshare|redditbot|snapchat|bingbot|googlebot|yandex|headlesschrome|google-inspectiontool|mediapartners-google|duckduckbot|baiduspider|embedly|iframely|oembed|curl|wget/i;

const HTML_ESCAPE_RE = /[&<>"']/g;
const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(HTML_ESCAPE_RE, function (c) {
    return HTML_ESCAPE_MAP[c];
  });
}

function sendJson(data, status, cacheControl) {
  const code = status || (data && data.ok ? 200 : 500);
  const cc = code >= 400 ? "private, no-store" : cacheControl || DEFAULT_CACHE;
  return new Response(JSON.stringify(data), {
    status: code,
    headers: Object.assign({}, SECURITY_HEADERS, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cc
    })
  });
}

async function ytGet(env, resource, params) {
  const query = new URLSearchParams(params);
  query.set("key", env.YOUTUBE_API_KEY);
  const response = await fetch(YT_BASE + "/" + resource + "?" + query.toString());
  let body = null;
  try {
    body = await response.json();
  } catch (err) {
    body = null;
  }
  return { response, body };
}

function parseLimit(request, fallback, max) {
  const raw = parseInt(new URL(request.url).searchParams.get("limit") || String(fallback), 10);
  if (isNaN(raw) || raw < 1) return fallback;
  return Math.min(raw, max || MAX_LIMIT);
}

function parsePageToken(request, name) {
  const raw = (new URL(request.url).searchParams.get(name || "pageToken") || "").trim();
  if (!raw) return null;
  if (!PAGE_TOKEN_RE.test(raw)) return null;
  return raw;
}

function validateVideoId(id) {
  return typeof id === "string" && VIDEO_ID_RE.test(id);
}

function thumbnailUrl(snippet) {
  const thumbs = (snippet && snippet.thumbnails) || {};
  const pick = thumbs.high || thumbs.medium || thumbs.standard || thumbs.maxres || thumbs.default;
  return pick ? pick.url || null : null;
}

function videoThumbnailUrl(id, snippet) {
  const fromSnippet = thumbnailUrl(snippet);
  if (fromSnippet) return fromSnippet;
  return "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
}

function parseISO8601Duration(iso) {
  if (!iso || typeof iso !== "string") return null;
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return null;
  const days = parseInt(match[1], 10) || 0;
  const hours = parseInt(match[2], 10) || 0;
  const minutes = parseInt(match[3], 10) || 0;
  const seconds = parseInt(match[4], 10) || 0;
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
}

function formatDuration(totalSeconds) {
  if (totalSeconds == null || isNaN(totalSeconds) || totalSeconds < 0) return "";
  const secs = Math.floor(totalSeconds);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return h + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  return m + ":" + String(s).padStart(2, "0");
}

function videoFromSnippet(id, snippet, details) {
  const video = {
    id: id,
    title: (snippet && snippet.title) || "",
    description: (snippet && snippet.description) || "",
    publishedAt: (snippet && snippet.publishedAt) || null,
    channelId: (snippet && snippet.channelId) || null,
    channelTitle: (snippet && snippet.channelTitle) || "",
    thumbnail: videoThumbnailUrl(id, snippet)
  };

  if (details) {
    const content = details.contentDetails || {};
    const stats = details.statistics || {};
    const live = details.liveStreamingDetails || {};
    const seconds = parseISO8601Duration(content.duration);
    video.duration = content.duration || null;
    video.durationSeconds = seconds;
    video.durationText = formatDuration(seconds);
    video.viewCount = stats.viewCount != null ? parseInt(stats.viewCount, 10) || 0 : null;
    video.likeCount = stats.likeCount != null ? parseInt(stats.likeCount, 10) || 0 : null;
    video.commentCount = stats.commentCount != null ? parseInt(stats.commentCount, 10) || 0 : null;
    video.liveBroadcastContent =
      (details.snippet && details.snippet.liveBroadcastContent) ||
      (snippet && snippet.liveBroadcastContent) ||
      "none";
    video.isLive = video.liveBroadcastContent === "live";
    video.actualStartTime = live.actualStartTime || null;
    video.scheduledStartTime = live.scheduledStartTime || null;
  }

  return video;
}

function buildDetailsMap(videosBody) {
  const map = {};
  const items = videosBody && videosBody.items;
  if (!items) return map;
  items.forEach(function (item) {
    if (item && item.id && item.snippet) {
      map[item.id] = {
        snippet: item.snippet,
        contentDetails: item.contentDetails || {},
        statistics: item.statistics || {},
        liveStreamingDetails: item.liveStreamingDetails || {}
      };
    }
  });
  return map;
}

function playlistVideo(item) {
  const snippet = item && item.snippet ? item.snippet : null;
  const resource = snippet && snippet.resourceId ? snippet.resourceId : null;
  if (!snippet || !resource) return null;
  if (resource.kind !== "youtube#video") return null;
  if (snippet.channelId !== CHANNEL_ID) return null;
  const id = resource.videoId;
  if (!id || !VIDEO_ID_RE.test(id)) return null;
  return videoFromSnippet(id, snippet);
}

function searchVideo(item) {
  const snippet = item && item.snippet ? item.snippet : null;
  const id = item && item.id ? item.id.videoId : null;
  if (!snippet || !id) return null;
  if (!item.id || item.id.kind !== "youtube#video") return null;
  if (snippet.channelId !== CHANNEL_ID) return null;
  if (!VIDEO_ID_RE.test(id)) return null;
  return videoFromSnippet(id, snippet);
}

function commentFromThread(item) {
  const snippet = item && item.snippet ? item.snippet : null;
  const top = snippet && snippet.topLevelComment ? snippet.topLevelComment.snippet : null;
  if (!snippet || !top) return null;
  const id = item.id || null;
  const text = String(top.textOriginal || "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return {
    id: id,
    author: top.authorDisplayName || "YouTube user",
    avatar: (top.authorProfileImageUrl && top.authorProfileImageUrl.replace(/^http:\/\//i, "https://")) || null,
    text: text.slice(0, 1500),
    publishedAt: top.publishedAt || null,
    likeCount: top.likeCount != null ? parseInt(top.likeCount, 10) || 0 : null,
    replyCount: snippet.totalReplyCount != null ? parseInt(snippet.totalReplyCount, 10) || 0 : 0
  };
}

function channelFromItem(item) {
  const snippet = item && item.snippet ? item.snippet : null;
  const stats = item && item.statistics ? item.statistics : null;
  if (!item) return null;
  return {
    id: item.id || CHANNEL_ID,
    title: (snippet && snippet.title) || "",
    description: (snippet && snippet.description) || "",
    customUrl: (snippet && snippet.customUrl) || "",
    country: (snippet && snippet.country) || null,
    avatar: thumbnailUrl(snippet),
    subscriberCount: stats && stats.subscriberCount != null ? parseInt(stats.subscriberCount, 10) || 0 : null,
    videoCount: stats && stats.videoCount != null ? parseInt(stats.videoCount, 10) || 0 : null,
    viewCount: stats && stats.viewCount != null ? parseInt(stats.viewCount, 10) || 0 : null
  };
}

async function getUploadsPlaylistId(env) {
  const elapsed = Date.now() - uploadsPlaylistCache.fetchedAt;
  if (uploadsPlaylistCache.id && elapsed >= 0 && elapsed < UPLOADS_CACHE_TTL_MS) {
    return uploadsPlaylistCache.id;
  }
  const channelRes = await ytGet(env, "channels", { part: "contentDetails", id: CHANNEL_ID });
  if (channelRes.response.status !== 200) {
    return { error: "youtube-error" };
  }
  const item = channelRes.body && channelRes.body.items && channelRes.body.items[0];
  const uploads = item && item.contentDetails && item.contentDetails.relatedPlaylists
    ? item.contentDetails.relatedPlaylists.uploads
    : null;
  if (!uploads) {
    return { error: "no-uploads-playlist" };
  }
  uploadsPlaylistCache = { id: uploads, fetchedAt: Date.now() };
  return uploads;
}

async function fetchAllUploads(env) {
  var now = Date.now();
  if (uploadsSearchCache.items && (now - uploadsSearchCache.fetchedAt) < UPLOADS_SEARCH_CACHE_TTL_MS) {
    return uploadsSearchCache.items;
  }

  var uploadsPlaylistId = await getUploadsPlaylistId(env);
  if (typeof uploadsPlaylistId !== "string") {
    return null;
  }

  var allItems = [];
  var pageToken = null;
  var complete = true;

  do {
    var params = {
      part: "snippet",
      playlistId: uploadsPlaylistId,
      maxResults: "50"
    };
    if (pageToken) params.pageToken = pageToken;

    var result = await ytGet(env, "playlistItems", params);
    if (result.response.status !== 200) {
      complete = false;
      break;
    }

    var items = (result.body && result.body.items) || [];
    for (var i = 0; i < items.length; i++) {
      var video = playlistVideo(items[i]);
      if (video) allItems.push(video);
    }

    pageToken = (result.body && result.body.nextPageToken) || null;
  } while (pageToken);

  if (complete && allItems.length > 0) {
    uploadsSearchCache = { items: allItems, fetchedAt: Date.now() };
  }

  return allItems.length > 0 ? allItems : null;
}

function encodeSearchToken(offset) {
  return "srch" + String(offset);
}

function decodeSearchToken(token) {
  if (!token) return 0;
  var n = parseInt(token.slice(4), 10);
  return isNaN(n) || n < 0 ? 0 : n;
}

async function handleList(request, env) {
  const limit = parseLimit(request, DEFAULT_LIMIT, MAX_LIMIT);
  const pageToken = parsePageToken(request);

  const uploadsOrError = await getUploadsPlaylistId(env);
  if (uploadsOrError && uploadsOrError.error) {
    return sendJson({ ok: false, error: uploadsOrError.error }, 502);
  }

  const listParams = {
    part: "snippet",
    playlistId: uploadsOrError,
    maxResults: String(limit)
  };
  if (pageToken) listParams.pageToken = pageToken;

  const playlistRes = await ytGet(env, "playlistItems", listParams);
  if (playlistRes.response.status !== 200) {
    return sendJson({ ok: false, error: "youtube-error" }, 502);
  }

  const videos = ((playlistRes.body && playlistRes.body.items) || [])
    .map(playlistVideo)
    .filter(Boolean);

  const ids = videos.map(function (v) { return v.id; });

  // One batched `videos` call adds duration / statistics / live status for the
  // whole page (costs 1 unit regardless of video count, up to 50 ids).
  let details = {};
  if (ids.length <= MAX_LIMIT && ids.length > 0) {
    const detailsRes = await ytGet(env, "videos", {
      part: "contentDetails,statistics,liveStreamingDetails,snippet",
      id: ids.join(",")
    });
    if (detailsRes.response.status === 200) {
      details = buildDetailsMap(detailsRes.body);
    }
  }

  const enriched = videos.map(function (video) {
    const detail = details[video.id];
    if (!detail) return video;
    return videoFromSnippet(video.id, detail.snippet, detail);
  });

  return sendJson({
    ok: true,
    videos: enriched,
    nextPageToken: (playlistRes.body && playlistRes.body.nextPageToken) || null,
    totalResults: (playlistRes.body && playlistRes.body.pageInfo && playlistRes.body.pageInfo.totalResults) != null
      ? playlistRes.body.pageInfo.totalResults
      : enriched.length
  });
}

async function handleOne(request, env) {
  const id = ((new URL(request.url).searchParams.get("id")) || "").trim();
  if (!validateVideoId(id)) {
    return sendJson({ ok: false, error: "invalid-id" }, 400);
  }

  const { response, body } = await ytGet(env, "videos", {
    part: "snippet,contentDetails,statistics,liveStreamingDetails",
    id: id
  });
  if (response.status !== 200) {
    return sendJson({ ok: false, error: "youtube-error" }, 502);
  }

  const item = body && body.items && body.items[0];
  if (!item || !item.snippet || item.snippet.channelId !== CHANNEL_ID) {
    return sendJson({ ok: false, error: "not-found" }, 404);
  }

  const details = {
    snippet: item.snippet,
    contentDetails: item.contentDetails || {},
    statistics: item.statistics || {},
    liveStreamingDetails: item.liveStreamingDetails || {}
  };
  return sendJson({ ok: true, video: videoFromSnippet(id, item.snippet, details) });
}

async function handleSearch(request, env) {
  const q = (new URL(request.url).searchParams.get("q") || "").trim();
  if (!q || q.length > 200) {
    return sendJson({ ok: false, error: "missing-query" }, 400);
  }
  const limit = parseLimit(request, SEARCH_LIMIT, SEARCH_LIMIT_MAX);
  const pageToken = parsePageToken(request);
  const offset = pageToken ? decodeSearchToken(pageToken) : 0;

  const allItems = await fetchAllUploads(env);
  if (!allItems) {
    return sendJson({ ok: false, error: "youtube-error" }, 502);
  }

  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matched = [];
  for (let i = 0; i < allItems.length; i++) {
    const item = allItems[i];
    const haystack = (item.title + " " + item.description).toLowerCase();
    if (terms.every(function (t) { return haystack.indexOf(t) !== -1; })) {
      matched.push(item);
    }
  }

  const totalResults = matched.length;
  const page = matched.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  const nextToken = nextOffset < totalResults ? encodeSearchToken(nextOffset) : null;

  return sendJson({
    ok: true,
    videos: page,
    nextPageToken: nextToken,
    totalResults: totalResults
  }, 200, SEARCH_CACHE);
}

async function handleComments(request, env) {
  const videoId = ((new URL(request.url).searchParams.get("videoId")) || "").trim();
  if (!validateVideoId(videoId)) {
    return sendJson({ ok: false, error: "invalid-id" }, 400);
  }
  const limit = parseLimit(request, COMMENT_LIMIT, COMMENT_LIMIT_MAX);
  const pageToken = parsePageToken(request);

  // Confirm the video belongs to the Savi Gaming channel before returning
  // comments (prevents cross-channel comment reads on arbitrary IDs).
  const videoRes = await ytGet(env, "videos", { part: "snippet", id: videoId });
  if (videoRes.response.status !== 200) {
    return sendJson({ ok: false, error: "youtube-error" }, 502);
  }
  const vitem = videoRes.body && videoRes.body.items && videoRes.body.items[0];
  if (!vitem || !vitem.snippet || vitem.snippet.channelId !== CHANNEL_ID) {
    return sendJson({ ok: false, error: "not-found" }, 404);
  }

  const params = {
    part: "snippet",
    videoId: videoId,
    maxResults: String(limit),
    textFormat: "plainText"
  };
  if (pageToken) params.pageToken = pageToken;

  const { response, body } = await ytGet(env, "commentThreads", params);
  if (response.status !== 200) {
    return sendJson({ ok: false, error: "youtube-error" }, 502);
  }

  const comments = ((body && body.items) || [])
    .map(commentFromThread)
    .filter(Boolean);

  return sendJson({
    ok: true,
    comments: comments,
    videoId: videoId,
    nextPageToken: (body && body.nextPageToken) || null,
    totalResults: (body && body.pageInfo && body.pageInfo.totalResults) != null
      ? body.pageInfo.totalResults
      : comments.length
  }, 200, COMMENTS_CACHE);
}

async function handleChannel(request, env) {
  const { response, body } = await ytGet(env, "channels", {
    part: "snippet,statistics",
    id: CHANNEL_ID
  });
  if (response.status !== 200) {
    return sendJson({ ok: false, error: "youtube-error" }, 502);
  }

  const item = body && body.items && body.items[0];
  if (!item) {
    return sendJson({ ok: false, error: "not-found" }, 404);
  }

  return sendJson({ ok: true, channel: channelFromItem(item) }, 200, CHANNEL_CACHE);
}

function renderWatchSSRHead(video, id) {
  const title = (video ? video.title : "Savi Gaming — Watch") + "";
  const desc = (video && video.description ? video.description : "Watch Savi Gaming videos on the official showcase site.") + "";
  const image = video && video.thumbnail ? video.thumbnail : "";
  const durationISO = video && video.duration ? video.duration : "";
  const publish = video && video.publishedAt ? video.publishedAt : "";
  const canonical = SITE_ORIGIN + "/watch?v=" + encodeURIComponent(id);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: video ? video.title : "Savi Gaming video",
    description: video ? video.description : "",
    thumbnailUrl: video && video.thumbnail ? [video.thumbnail] : [],
    uploadDate: video && video.publishedAt ? video.publishedAt : "",
    embedUrl: canonical,
    contentUrl: video ? "https://www.youtube.com/watch?v=" + id : "",
    publisher: {
      "@type": "Person",
      name: "Savi Gaming",
      url: "https://www.youtube.com/@savigaming06"
    }
  };
  if (durationISO) jsonLd.duration = durationISO;

  return "" +
    "  <title>" + escapeHtml(title) + "</title>\n" +
    '  <meta name="description" content="' + escapeHtml(desc.slice(0, 200)) + '">\n' +
    '  <link rel="canonical" href="' + escapeHtml(canonical) + '">\n' +
    '  <meta property="og:type" content="video.other">\n' +
    '  <meta property="og:site_name" content="Savi Gaming">\n' +
    '  <meta property="og:title" content="' + escapeHtml(title) + '">\n' +
    '  <meta property="og:description" content="' + escapeHtml(desc.slice(0, 200)) + '">\n' +
    (image ? '  <meta property="og:image" content="' + escapeHtml(image) + '">\n' : "") +
    '  <meta property="og:url" content="' + escapeHtml(canonical) + '">\n' +
    '  <meta name="twitter:card" content="summary_large_image">\n' +
    '  <meta name="twitter:title" content="' + escapeHtml(title) + '">\n' +
    '  <meta name="twitter:description" content="' + escapeHtml(desc.slice(0, 200)) + '">\n' +
    (image ? '  <meta name="twitter:image" content="' + escapeHtml(image) + '">\n' : "") +
    '  <meta name="robots" content="index,follow">\n' +
    '  <script type="application/ld+json">' + JSON.stringify(jsonLd) + "</script>\n";
}

async function renderWatchSSR(request, env, id) {
  const url = new URL(request.url);
  let video = null;
  try {
    const { response, body } = await ytGet(env, "videos", {
      part: "snippet,contentDetails,statistics",
      id: id
    });
    if (response.status === 200 && body && body.items && body.items[0]) {
      const item = body.items[0];
      if (item.snippet && item.snippet.channelId === CHANNEL_ID) {
        const details = {
          snippet: item.snippet,
          contentDetails: item.contentDetails || {},
          statistics: item.statistics || {},
          liveStreamingDetails: {}
        };
        video = videoFromSnippet(id, item.snippet, details);
      }
    }
  } catch (err) {
    video = null;
  }

  // A valid-looking video id that doesn't exist (or isn't a Savi Gaming video)
  // is a real 404. Return the custom 404 page instead of a 200 "unavailable"
  // page so crawlers never index a dead URL.
  if (!video) {
    return serve404(request, env);
  }

  const html = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\">\n" +
    "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n" +
    renderWatchSSRHead(video, id) +
    "  <style>body{font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;background:#06060b;color:#f1eef9;margin:0;display:grid;place-items:center;min-height:100vh}main{text-align:center;padding:24px}a{color:#ff2e74;font-weight:700}.box{color:#a3a0b6}</style>\n" +
    "</head>\n<body>\n<main>\n  <h1>Savi Gaming</h1>\n  <p class=\"box\">" +
    (video ? escapeHtml(video.title) : "This video is unavailable.") +
    "</p>\n  <p><a href=\"" + escapeHtml(url.pathname === "/watch" ? "/watch.html" : "watch.html") + "?v=" + encodeURIComponent(id) + "\">Watch it here</a></p>\n" +
    "  <p><a rel=\"noopener\" href=\"https://www.youtube.com/watch?v=" + encodeURIComponent(id) + "\">Open on YouTube</a></p>\n" +
    "</main>\n</body>\n</html>\n";

  return new Response(html, {
    status: 200,
    headers: Object.assign({}, SECURITY_HEADERS, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": SSR_CACHE,
      "vary": "user-agent"
    })
  });
}

async function serve404(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  try {
    const res = await env.ASSETS.fetch(new Request(origin + "/404.html"));
    if (res.status === 200) {
      return new Response(res.body, {
        status: 404,
        headers: Object.assign({}, SECURITY_HEADERS, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, s-maxage=300, stale-while-revalidate=3600"
        })
      });
    }
  } catch (err) {
    // Fall through to plain 404.
  }
  return new Response("Not found", {
    status: 404,
    headers: Object.assign({}, SECURITY_HEADERS, {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "private, no-store"
    })
  });
}

async function routeApi(request, env, pathname) {
  if (pathname === "/api/videos" || pathname === "/api/videos/") {
    return handleList(request, env);
  }
  if (pathname === "/api/video" || pathname === "/api/video/") {
    return handleOne(request, env);
  }
  if (pathname === "/api/search" || pathname === "/api/search/") {
    return handleSearch(request, env);
  }
  if (pathname === "/api/comments" || pathname === "/api/comments/") {
    return handleComments(request, env);
  }
  if (pathname === "/api/channel" || pathname === "/api/channel/") {
    return handleChannel(request, env);
  }
  return sendJson({ ok: false, error: "not-found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (request.method !== "GET" && request.method !== "HEAD") {
      return sendJson({ ok: false, error: "method-not-allowed" }, 405);
    }

    if (!env.YOUTUBE_API_KEY) {
      // Static assets can still be served even when the API key is missing,
      // but API requests should fail cleanly.
      if (pathname.startsWith("/api/")) {
        return sendJson({ ok: false, error: "server-not-configured" }, 500);
      }
    }

    if (pathname === "/api/" || pathname.startsWith("/api/")) {
      return routeApi(request, env, pathname);
    }

    // Server-render /watch preview pages for crawlers and social scrapers so
    // per-video Open Graph tags and structured data are available without
    // client-side JavaScript. `vary: user-agent` keeps humans on the SPA.
    if ((pathname === "/watch" || pathname === "/watch.html")) {
      const videoId = (url.searchParams.get("v") || "").trim();
      if (request.method === "GET" && videoId && validateVideoId(videoId)) {
        const ua = request.headers.get("user-agent") || "";
        if (BOT_RE.test(ua)) {
          if (!env.YOUTUBE_API_KEY) {
            return sendJson({ ok: false, error: "server-not-configured" }, 500);
          }
          return renderWatchSSR(request, env, videoId);
        }
      }
    }

    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status === 404) {
      return serve404(request, env);
    }
    return assetResponse;
  }
};

// Small pure functions exported for lightweight Node validation tests.
export {
  validateVideoId,
  parseISO8601Duration,
  formatDuration,
  videoFromSnippet,
  VIDEO_ID_RE,
  PAGE_TOKEN_RE
};