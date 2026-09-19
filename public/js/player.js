/* Savi Gaming custom video player built on the YouTube IFrame Player API.
 *
 * - Hides YouTube's native controls (controls=0) so no native timeline or
 *   control bar is shown inside the iframe.
 * - Provides the full custom "rainbow trail + animated cat playhead" timeline
 *   and control bar below the player (play/pause, mute, volume, seek,
 *   playback speed, fullscreen, picture-in-picture when supported).
 * - The iframe's own keyboard handling is disabled (disablekb=1) so the
 *   document-level custom shortcuts below are the single source of input and
 *   actions never fire twice.
 * - Syncs the timeline with the player using requestAnimationFrame while
 *   playing, and stops the loop whenever the player is paused, ended, hidden
 *   or scrolled out of view.
 * - If the IFrame Player API fails to load, we fall back to a plain YouTube
 *   embed (also controls=0) so playback is never broken.
 */
(function (window) {
  "use strict";

  var READY = 1, PLAYING = 1, PAUSED = 2, ENDED = 0, CUED = 5;

  var CAT_SVG = '<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">' +
    '<g class="cat-ghost">' +
    '<ellipse cx="20" cy="36" rx="13" ry="3.4" opacity="0.25"/>' +
    '</g>' +
    '<g class="cat-body">' +
    '<path class="cat-tail" d="M30 16c5 1 7 6 5 10-1 2-2 3-3 3" fill="none" stroke="#ff0d6b" stroke-width="3" stroke-linecap="round"/>' +
    '<circle cx="20" cy="20" r="11" fill="#ff0d6b"/>' +
    '<circle cx="20" cy="20" r="11" fill="none" stroke="#fff" stroke-width="1.2" opacity="0.15"/>' +
    '<ellipse cx="20" cy="23" rx="7" ry="6.4" fill="#e3005d"/>' +
    '<circle cx="16.4" cy="17.5" r="1.9" fill="#fff"/><circle cx="23.6" cy="17.5" r="1.9" fill="#fff"/>' +
    '<circle cx="17" cy="17.9" r=".9" fill="#111"/><circle cx="23" cy="17.9" r=".9" fill="#111"/>' +
    '<path class="cat-mouth" d="M18 22.5c1.2 1.4 2.8 1.4 4 0" fill="none" stroke="#50002a" stroke-width="1.2" stroke-linecap="round"/>' +
    '<path d="M13 13l-2.5-4M20 10l.5-5M27 13l2.5-4" stroke="#ff0d6b" stroke-width="2" stroke-linecap="round" fill="none"/>' +
    '<path d="M9.5 13.5 5.5 11M30.5 13.5 34.5 11" stroke="#ff2e74" stroke-width="2" stroke-linecap="round" fill="none"/>' +
    '<path d="M13 20c-2-.5-3.5-.5-5.5.5M27 20c2-.5 3.5-.5 5.5.5" stroke="#ff2e74" stroke-width="1.6" stroke-linecap="round" fill="none"/>' +
    '<g class="cat-legs">' +
    '<rect x="15" y="27" width="3.4" height="6" rx="1.6" fill="#ff0d6b" class="leg leg-a"/>' +
    '<rect x="21.6" y="27" width="3.4" height="6" rx="1.6" fill="#e3005d" class="leg leg-b"/>' +
    '</g>' +
    '</g>' +
    '</svg>';

  function fmt(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0));
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    if (h > 0) return h + ":" + pad2(m) + ":" + pad2(s);
    return m + ":" + pad2(s);
  }
  function pad2(n) { return String(n).length < 2 ? "0" + n : "" + n; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  var loading = false;
  var loadTimer = null;
  var callbacks = [];

  function loadApi(callback) {
    callbacks.push(callback);
    if (loading) return;
    loading = true;
    if (window.YT && window.YT.Player) {
      loading = false;
      flushCallbacks();
      return;
    }
    var tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.async = true;
    document.head.appendChild(tag);
  }

  function flushCallbacks() {
    var pending = callbacks;
    callbacks = [];
    pending.forEach(function (cb) {
      try { cb(); } catch (err) { /* noop */ }
    });
  }

  window.onYouTubeIframeAPIReady = function () {
    loading = false;
    flushCallbacks();
  };

  function Player() {
    this.videoId = null;
    this.player = null;
    this.playerEl = null;
    this.chromeEl = null;
    this.ready = false;
    this.apiReady = false;
    this.destroyed = false;
    this.active = false;
    this.pageVisible = true;
    this.playerVisible = true;
    this.isDragging = false;
    this.rafId = null;
    this.durationSecs = 0;
    this.lastFrac = -1;
    this.pendingSeek = null;
    this.state = -1;
    this.onError = null;
    this.onReady = null;
    this.reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.timeline = null;
    this.els = {};
    this._hideTimer = null;
    this._hideDelay = 2800;
    this._isFullscreen = false;
    this._sensorEl = null;
    this._controlsVisible = true;
  }

  Player.prototype.init = function (opts) {
    this.videoId = opts.videoId;
    this.playerEl = opts.playerEl;
    this.chromeEl = opts.chromeEl;
    this.fsWrapper = opts.fsWrapper || null;
    this.onError = opts.onError || null;
    this.onReady = opts.onReady || null;
    if (this.chromeEl) {
      this.timeline = this.chromeEl.querySelector(".nyan-timeline");
      if (this.timeline) this.buildTimeline();
      this.cacheControls();
      this.bindControls();
      this.bindKeyboard();
      this.bindVisibility();
      this.bindViewport();
      this.showChrome(false);
    }
    this.bindFullscreenShortcuts();
    this.bindFullscreen();
    this._setupAutoHide();
    if (!this.playerEl) return;
    this.showLoading();
    // Fallback embed if the API is too slow or fails entirely.
    var self = this;
    loadTimer = window.setTimeout(function () {
      if (!self.apiReady && !self.destroyed) self.loadFallback();
    }, 8000);
    loadApi(function () {
      if (self.destroyed) return;
      try {
        self.createPlayer();
      } catch (err) {
        self.loadFallback();
      }
    });
  };

  Player.prototype.cacheControls = function () {
    var els = this.els;
    els.play = this.chromeEl.querySelector("#btn-play");
    els.playIcon = this.chromeEl.querySelector("#icon-play");
    els.pauseIcon = this.chromeEl.querySelector("#icon-pause");
    els.mute = this.chromeEl.querySelector("#btn-mute");
    els.vol = this.chromeEl.querySelector("#vol-slider");
    els.cur = this.chromeEl.querySelector("#cur-time");
    els.dur = this.chromeEl.querySelector("#dur-time");
    els.speed = this.chromeEl.querySelector("#speed-select");
    els.pip = this.chromeEl.querySelector("#btn-pip");
    els.fs = this.chromeEl.querySelector("#btn-fs");
    els.played = this.timeline.querySelector(".tl-played");
    els.buffered = this.timeline.querySelector(".tl-buffered");
    els.cat = this.timeline.querySelector(".tl-cat");
    els.hoverTime = this.timeline.querySelector(".tl-hover-time");
    if (els.pip) els.pip.hidden = !(window.document && document.pictureInPictureEnabled);
  };

  Player.prototype.bindControls = function () {
    var self = this;
    var els = this.els;
    if (els.play) els.play.addEventListener("click", function () { self.togglePlay(); });
    if (els.mute) els.mute.addEventListener("click", function () { self.toggleMute(); });
    if (els.vol) els.vol.addEventListener("input", function () {
      self.setVolume(parseInt(this.value, 10) || 0);
    });
    if (els.speed) els.speed.addEventListener("change", function () {
      var rate = parseFloat(this.value);
      if (self.player && rate > 0) {
        try { self.player.setPlaybackRate(rate); } catch (e) { /* noop */ }
      }
    });
    if (els.pip && els.pip.hidden !== true) {
      els.pip.addEventListener("click", function () { self.togglePip(); });
    }
    if (els.fs) els.fs.addEventListener("click", function () { self.toggleFullscreen(); });
  };

  Player.prototype.buildTimeline = function () {
    var self = this;
    var tl = this.timeline;
    if (!tl) return;
    tl.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      self.isDragging = true;
      tl.classList.add("is-dragging");
      try { tl.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      self.seekFromPointer(e.clientX);
      if (self._isFullscreen) {
        self._cancelHideTimer();
        self._showControls();
      }
    });
    tl.addEventListener("pointermove", function (e) {
      if (!self.isDragging) { self.previewAt(e.clientX); return; }
      self.seekFromPointer(e.clientX);
    });
    tl.addEventListener("pointerup", function () {
      self.isDragging = false;
      tl.classList.remove("is-dragging");
      self.hideHoverTime();
      self.syncLoop();
      if (self._isFullscreen && self.state === PLAYING) {
        self._startHideTimer();
      }
    });
    tl.addEventListener("pointerleave", function () {
      if (!self.isDragging) self.hideHoverTime();
    });
    tl.addEventListener("pointercancel", function () {
      self.isDragging = false;
      tl.classList.remove("is-dragging");
      self.hideHoverTime();
      self.syncLoop();
      if (self._isFullscreen && self.state === PLAYING) {
        self._startHideTimer();
      }
    });
    if (this.reduceMotion) tl.classList.add("reduce-motion");
  };

  Player.prototype.seekFromPointer = function (clientX) {
    var tl = this.timeline;
    if (!tl) return;
    var rect = tl.getBoundingClientRect();
    var ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    ratio = clamp(ratio, 0, 1);
    var target = ratio * this.durationSecs;
    this.seekTo(target);
    this.setHoverTime(ratio * this.durationSecs, ratio);
    this.updateUI();
  };

  Player.prototype.setHoverTime = function (seconds, ratio) {
    var el = this.els.hoverTime;
    if (!el) return;
    el.textContent = fmt(seconds);
    el.style.left = (ratio != null ? (ratio * 100).toFixed(3) + "%" : "50%");
    el.hidden = false;
  };

  Player.prototype.hideHoverTime = function () {
    var el = this.els.hoverTime;
    if (el) el.hidden = true;
  };

  Player.prototype.previewAt = function (clientX) {
    var tl = this.timeline;
    if (!tl) return;
    var rect = tl.getBoundingClientRect();
    var ratio = rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) : 0;
    this.setHoverTime(ratio * this.durationSecs, ratio);
  };

  Player.prototype.createPlayer = function () {
    var self = this;
    this.apiReady = true;
    if (loadTimer) { window.clearTimeout(loadTimer); loadTimer = null; }
    if (this.playerEl) {
      this.playerEl.innerHTML = "";
      this.playerEl.classList.remove("player-loading");
    }
    this.player = new window.YT.Player(this.playerEl, {
      videoId: this.videoId,
      playerVars: {
        controls: 0,
        disablekb: 1,
        rel: 0,
        playsinline: 1,
        enablejsapi: 1,
        origin: window.location.origin,
        modestbranding: 1
      },
      events: {
        onReady: function () {
          self.ready = true;
          self.showChrome(true);
          self.hideLoading();
          self.syncControls();
          if (self.pendingSeek != null) {
            self.seekTo(self.pendingSeek);
            self.pendingSeek = null;
          }
          if (self.onReady) self.onReady();
        },
        onStateChange: function (event) {
          self.state = event.data;
          self.syncControls();
          if (event.data === PLAYING) {
            self.active = true;
            self.startLoop();
            if (self._isFullscreen) {
              self._showControls();
              self._startHideTimer();
            }
          } else {
            self.active = false;
            self.stopLoop();
            self.updateUI();
            if (self._isFullscreen) {
              self._cancelHideTimer();
              self._showControls();
            }
          }
        },
        onPlaybackRateChange: function (event) {
          if (self.els.speed && event.data) self.els.speed.value = String(event.data);
        },
        onError: function () {
          self.showPlayerError();
          if (self.onError) self.onError();
        }
      }
    });
  };

  Player.prototype.loadFallback = function () {
    if (this.destroyed || this.ready || this.playerElHelperBusy) return;
    this.playerElHelperBusy = true;
    if (this.playerEl) {
      this.playerEl.innerHTML = "";
      this.playerEl.classList.remove("player-loading");
      var iframe = document.createElement("iframe");
      iframe.className = "watch-player-frame";
      iframe.src = "https://www.youtube.com/embed/" + encodeURIComponent(this.videoId) + "?rel=0&playsinline=1&controls=1&disablekb=1";
      iframe.title = "YouTube video player";
      iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
      iframe.setAttribute("allowfullscreen", "");
      iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
      this.playerEl.appendChild(iframe);
    }
    this.hideLoading();
  };

  Player.prototype.showLoading = function () {
    if (!this.playerEl) return;
    this.playerEl.classList.add("player-loading");
  };

  Player.prototype.hideLoading = function () {
    if (!this.playerEl) return;
    this.playerEl.classList.remove("player-loading");
  };

  Player.prototype.showChrome = function (show) {
    if (this.chromeEl) this.chromeEl.hidden = !show;
  };

  Player.prototype.updateUI = function () {
    var p = this.player;
    if (!p || this.destroyed) return;
    var current = 0;
    var duration = 0;
    try {
      current = p.getCurrentTime() || 0;
      duration = p.getDuration() || 0;
    } catch (e) {
      return;
    }
    this.durationSecs = duration || this.durationSecs;
    var frac = duration > 0 ? clamp(current / duration, 0, 1) : 0;
    var els = this.els;

    if (els.cur) els.cur.textContent = fmt(current);
    if (els.dur) els.dur.textContent = fmt(duration);
    if (this.timeline) {
      this.timeline.setAttribute("aria-valuemin", "0");
      this.timeline.setAttribute("aria-valuemax", String(Math.round(duration)));
      this.timeline.setAttribute("aria-valuenow", String(Math.round(current)));
      this.timeline.setAttribute("aria-valuetext", fmt(current) + " of " + fmt(duration));
    }
    if (els.played) els.played.style.width = (frac * 100).toFixed(3) + "%";
    if (els.cat) {
      els.cat.style.left = (frac * 100).toFixed(3) + "%";
      els.cat.setAttribute("aria-hidden", "true");
    }
    // Buffered portion (YouTube reports how much of the video has loaded).
    var loaded = 0;
    try { loaded = p.getVideoLoadedFraction() || 0; } catch (e) { loaded = 0; }
    if (els.buffered) els.buffered.style.width = (clamp(loaded, 0, 1) * 100).toFixed(3) + "%";
    if (this.lastFrac !== frac) {
      this.lastFrac = frac;
    }
  };

  Player.prototype.syncControls = function () {
    var els = this.els;
    var p = this.player;
    var state = this.state;
    if (!p || !this.ready) return;
    if (els.play) {
      var playing = state === PLAYING;
      if (els.playIcon) els.playIcon.hidden = playing;
      if (els.pauseIcon) els.pauseIcon.hidden = !playing;
      els.play.setAttribute("aria-label", playing ? "Pause" : "Play");
      els.play.setAttribute("aria-pressed", playing ? "true" : "false");
    }
    var muted = false;
    var volume = 100;
    try { muted = !!p.isMuted(); } catch (e) { /* noop */ }
    try { volume = p.getVolume(); } catch (e) { /* noop */ }
    if (els.mute) {
      els.mute.setAttribute("aria-label", muted ? "Unmute" : "Mute");
      els.mute.setAttribute("aria-pressed", muted ? "true" : "false");
    }
    if (els.vol && document.activeElement !== els.vol) els.vol.value = String(volume);
  };

  Player.prototype.startLoop = function () {
    var self = this;
    if (this.rafId !== null || this.destroyed) return;
    if (!this.pageVisible || !this.playerVisible) return;
    var tick = function () {
      self.updateUI();
      self.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  };

  Player.prototype.stopLoop = function () {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  };

  Player.prototype.syncLoop = function () {
    if (this.active && this.pageVisible && this.playerVisible && !this.isDragging) this.startLoop();
    else this.stopLoop();
  };

  Player.prototype.bindVisibility = function () {
    var self = this;
    document.addEventListener("visibilitychange", function () {
      self.pageVisible = !document.hidden;
      self.syncLoop();
    });
  };

  Player.prototype.bindViewport = function () {
    var self = this;
    var playerEl = this.playerEl;
    if (!playerEl || !("IntersectionObserver" in window)) {
      this.playerVisible = true;
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        self.playerVisible = entry.isIntersecting;
        self.syncLoop();
      });
    }, { threshold: 0 });
    observer.observe(playerEl);
  };

  Player.prototype.togglePlay = function () {
    if (!this.player || !this.ready) return;
    try {
      if (this.player.getPlayerState() === PLAYING) this.player.pauseVideo();
      else this.player.playVideo();
    } catch (e) { /* noop */ }
  };

  Player.prototype.play = function () {
    if (!this.player || !this.ready) return;
    try { this.player.playVideo(); } catch (e) { /* noop */ }
  };

  Player.prototype.pause = function () {
    if (!this.player || !this.ready) return;
    try { this.player.pauseVideo(); } catch (e) { /* noop */ }
  };

  Player.prototype.seekTo = function (seconds) {
    if (typeof seconds !== "number" || isNaN(seconds)) return;
    if (!this.player || !this.ready) {
      this.pendingSeek = seconds;
      return;
    }
    try { this.player.seekTo(seconds, true); } catch (e) { /* noop */ }
    this.updateUI();
  };

  Player.prototype.toggleMute = function () {
    if (!this.player || !this.ready) return;
    try {
      if (this.player.isMuted()) this.player.unMute();
      else this.player.mute();
      this.syncControls();
    } catch (e) { /* noop */ }
  };

  Player.prototype.setVolume = function (value) {
    if (!this.player || !this.ready) return;
    value = clamp(Math.round(value), 0, 100);
    try {
      if (value > 0 && this.player.isMuted()) this.player.unMute();
      this.player.setVolume(value);
      this.syncControls();
    } catch (e) { /* noop */ }
  };

  Player.prototype.toggleFullscreen = function () {
    if (!this.player || !this.ready) return;
    try {
      var fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
      if (fsEl) {
        var exitFn = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
        if (exitFn) {
          var result = exitFn.call(document);
          if (result && typeof result.catch === "function") result.catch(function (err) { console.error("SaviPlayer: fullscreen exit failed", err); });
        }
        return;
      }
      var target = this.fsWrapper || this.playerEl;
      if (!target) { console.error("SaviPlayer: no fullscreen target"); return; }
      var fsFn = target.requestFullscreen || target.webkitRequestFullscreen || target.mozRequestFullScreen || target.msRequestFullscreen;
      if (fsFn) {
        var result = fsFn.call(target);
        if (result && typeof result.catch === "function") result.catch(function (err) { console.error("SaviPlayer: fullscreen request failed", err); });
      } else {
        console.error("SaviPlayer: Fullscreen API not supported on target");
      }
    } catch (e) { console.error("SaviPlayer: fullscreen error", e); }
  };

  Player.prototype.togglePip = function () {
    var self = this;
    try {
      var iframe = this.player && this.player.getIframe();
      if (!iframe) return;
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(function () { /* noop */ });
        return;
      }
      // Cross-origin: probing the inner video element may fail; that means
      // programmatic PIP is not available and we hide the button instead of
      // pretending it works.
      var doc = null;
      try { doc = iframe.contentWindow && iframe.contentWindow.document; } catch (e) { doc = null; }
      var video = doc ? doc.querySelector("video") : null;
      if (video && video.requestPictureInPicture) {
        video.requestPictureInPicture().catch(function () { /* noop */ });
      } else if (self.els.pip) {
        self.els.pip.hidden = true;
      }
    } catch (e) {
      if (self.els.pip) self.els.pip.hidden = true;
    }
  };

  Player.prototype.bindKeyboard = function () {
    var self = this;
    document.addEventListener("keydown", function (e) {
      if (!self.player || !self.ready) return;
      var target = e.target;
      var tag = target && target.tagName ? target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || (target && target.isContentEditable)) return;
      // Don't steal shortcuts while a control element has focus.
      if (self.chromeEl && self.chromeEl.contains(target) && tag === "button") return;
      var key = e.key;
      switch (key) {
        case " ":
        case "k":
          e.preventDefault();
          self.togglePlay();
          break;
        case "m":
          e.preventDefault();
          self.toggleMute();
          break;
        case "f":
          e.preventDefault();
          self.toggleFullscreen();
          break;
        case "ArrowLeft":
          e.preventDefault();
          self.seekTo((self.player.getCurrentTime() || 0) - 5);
          break;
        case "ArrowRight":
          e.preventDefault();
          self.seekTo((self.player.getCurrentTime() || 0) + 5);
          break;
        case "ArrowUp":
          e.preventDefault();
          self.setVolume((self.player.getVolume() || 0) + 10);
          break;
        case "ArrowDown":
          e.preventDefault();
          self.setVolume((self.player.getVolume() || 0) - 10);
          break;
        default:
          break;
      }
    });
  };

  Player.prototype.bindFullscreenShortcuts = function () {
    // Document-level keyboard shortcuts must not fire when the user is typing
    // in search inputs on the same page; the guard above covers that.
  };

  Player.prototype.bindFullscreen = function () {
    var self = this;
    var handler = function () {
      var isFs = !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
      self._isFullscreen = isFs;
      if (self.els.fs) {
        self.els.fs.setAttribute("aria-label", isFs ? "Exit fullscreen" : "Fullscreen");
      }
      if (isFs) {
        self._showControls();
        self._startHideTimer();
      } else {
        self._cancelHideTimer();
        self._showControls();
        self._removeSensor();
      }
    };
    document.addEventListener("fullscreenchange", handler);
    document.addEventListener("webkitfullscreenchange", handler);
    document.addEventListener("mozfullscreenchange", handler);
    document.addEventListener("MSFullscreenChange", handler);
  };

  Player.prototype._setupAutoHide = function () {
    var self = this;
    if (!this.fsWrapper) return;

    this.fsWrapper.addEventListener("mousemove", function () {
      if (!self._isFullscreen) return;
      self._onActivity();
    });

    this.fsWrapper.addEventListener("mouseenter", function () {
      if (!self._isFullscreen) return;
      self._onActivity();
    });

    this.fsWrapper.addEventListener("mouseleave", function () {
      if (!self._isFullscreen) return;
      self._startHideTimer();
    });

    this.fsWrapper.addEventListener("pointerdown", function (e) {
      if (!self._isFullscreen) return;
      if (self._isSeeking(e) || self._hasControlFocus()) return;
      self._onActivity();
    });
  };

  Player.prototype._isSeeking = function (e) {
    if (!this.timeline) return false;
    if (this.isDragging) return true;
    if (e && e.target && this.timeline.contains(e.target)) return true;
    return false;
  };

  Player.prototype._hasControlFocus = function () {
    var active = document.activeElement;
    if (!active || !this.chromeEl) return false;
    return this.chromeEl.contains(active);
  };

  Player.prototype._onActivity = function () {
    if (!this._controlsVisible) {
      this._showControls();
      this._enableSensorPassthrough();
    }
    this._startHideTimer();
  };

  Player.prototype._startHideTimer = function () {
    var self = this;
    this._cancelHideTimer();
    if (this.state !== PLAYING) return;
    this._hideTimer = setTimeout(function () {
      if (self.state !== PLAYING) return;
      if (self._isSeeking() || self._hasControlFocus()) {
        self._startHideTimer();
        return;
      }
      self._hideControls();
    }, this._hideDelay);
  };

  Player.prototype._cancelHideTimer = function () {
    if (this._hideTimer !== null) {
      clearTimeout(this._hideTimer);
      this._hideTimer = null;
    }
  };

  Player.prototype._hideControls = function () {
    if (!this._isFullscreen) return;
    if (this._isSeeking() || this._hasControlFocus()) return;
    this._controlsVisible = false;
    if (this.fsWrapper) {
      this.fsWrapper.classList.add("controls-hidden");
    }
    this._createSensor();
  };

  Player.prototype._showControls = function () {
    this._controlsVisible = true;
    if (this.fsWrapper) {
      this.fsWrapper.classList.remove("controls-hidden");
    }
  };

  Player.prototype._createSensor = function () {
    var self = this;
    if (this._sensorEl) return;
    if (!this.fsWrapper) return;
    var sensor = document.createElement("div");
    sensor.className = "fs-interaction-sensor";
    sensor.setAttribute("aria-hidden", "true");
    sensor.setAttribute("tabindex", "-1");

    sensor.addEventListener("pointermove", function () {
      self._onActivity();
    });

    sensor.addEventListener("click", function () {
      self._onActivity();
      self.togglePlay();
    });

    this.fsWrapper.appendChild(sensor);
    this._sensorEl = sensor;

    requestAnimationFrame(function () {
      if (self._sensorEl) self._sensorEl.setAttribute("aria-hidden", "false");
    });
  };

  Player.prototype._removeSensor = function () {
    if (this._sensorEl && this._sensorEl.parentNode) {
      this._sensorEl.parentNode.removeChild(this._sensorEl);
    }
    this._sensorEl = null;
  };

  Player.prototype._enableSensorPassthrough = function () {
    if (this._sensorEl) {
      this._sensorEl.setAttribute("aria-hidden", "true");
    }
  };

  Player.prototype.showPlayerError = function () {
    if (!this.playerEl) return;
    var wrap = this.playerEl;
    wrap.innerHTML = "";
    var state = document.createElement("div");
    state.className = "video-state video-state--error player-error";
    state.setAttribute("role", "alert");
    var msg = document.createElement("p");
    msg.className = "video-state-msg";
    msg.textContent = "The video couldn't be played here. It may have been removed or is unavailable.";
    state.appendChild(msg);
    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn btn--small btn--ghost video-state-btn";
    retry.textContent = "Reload player";
    retry.addEventListener("click", function () {
      window.location.reload();
    });
    state.appendChild(retry);
    wrap.appendChild(state);
  };

  Player.prototype.getCurrent = function () {
    if (!this.player || !this.ready) return { seconds: 0, duration: this.durationSecs, state: this.state };
    try {
      return {
        seconds: this.player.getCurrentTime() || 0,
        duration: this.player.getDuration() || this.durationSecs,
        state: this.state
      };
    } catch (e) {
      return { seconds: 0, duration: this.durationSecs, state: this.state };
    }
  };

  Player.prototype.destroy = function () {
    this.destroyed = true;
    this.stopLoop();
    this._cancelHideTimer();
    this._removeSensor();
    if (loadTimer) { window.clearTimeout(loadTimer); loadTimer = null; }
    if (this.player) {
      try { this.player.destroy(); } catch (e) { /* noop */ }
      this.player = null;
    }
  };

  window.SaviPlayer = {
    init: function (opts) {
      var p = new Player();
      p.init(opts);
      return p;
    }
  };
})(window);