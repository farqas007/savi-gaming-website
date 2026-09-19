(function () {
  "use strict";

  var prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var header = document.querySelector(".site-header");
  var navToggle = document.querySelector(".nav-toggle");
  var navMenu = document.querySelector(".nav-menu");
  var body = document.body;

  function updateHeader() {
    if (header) {
      header.classList.toggle("scrolled", window.scrollY > 12);
    }
  }
  updateHeader();
  window.addEventListener("scroll", updateHeader, { passive: true });

  function closeMenu(restoreFocus) {
    if (!navMenu || !navToggle) return;
    var wasOpen = navMenu.classList.contains("open");
    navMenu.classList.remove("open");
    navToggle.setAttribute("aria-expanded", "false");
    navToggle.setAttribute("aria-label", "Open menu");
    body.classList.remove("nav-open");
    if (wasOpen || restoreFocus) {
      // Return focus to the toggle that opened the menu (accessibility).
      try { navToggle.focus({ preventScroll: true }); } catch (err) { navToggle.focus(); }
    }
  }

  function focusableInMenu() {
    if (!navMenu) return [];
    return Array.prototype.slice.call(
      navMenu.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
    ).filter(function (el) { return el.offsetParent !== null || el.offsetWidth || el.offsetHeight; });
  }

  function trapFocus(event) {
    if (!navMenu || !navMenu.classList.contains("open")) return;
    if (event.key !== "Tab") return;
    var items = focusableInMenu();
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function toggleMenu() {
    if (!navMenu || !navToggle) return;
    var open = navMenu.classList.toggle("open");
    navToggle.setAttribute("aria-expanded", open ? "true" : "false");
    navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    body.classList.toggle("nav-open", open);
    if (open) {
      document.addEventListener("keydown", trapFocus);
      var firstItem = focusableInMenu()[0];
      if (firstItem) {
        try { firstItem.focus({ preventScroll: true }); } catch (err) { firstItem.focus(); }
      } else {
        try { navToggle.focus({ preventScroll: true }); } catch (err) { navToggle.focus(); }
      }
    } else {
      document.removeEventListener("keydown", trapFocus);
    }
  }

  if (navToggle && navMenu) {
    navToggle.addEventListener("click", toggleMenu);

    navMenu.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", closeMenu);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeMenu();
    });

    document.addEventListener("click", function (event) {
      if (navMenu.classList.contains("open") && !navMenu.contains(event.target) && !navToggle.contains(event.target)) {
        closeMenu();
      }
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 860) closeMenu();
    });
  }

  var sections = [];
  document.querySelectorAll("main section[id]").forEach(function (section) {
    sections.push(section);
  });

  var navLinks = [];
  document.querySelectorAll(".nav-link").forEach(function (link) {
    navLinks.push(link);
  });

  if ("IntersectionObserver" in window && sections.length && navLinks.length) {
    var sectionObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            var id = entry.target.id;
            navLinks.forEach(function (link) {
              var isActive = link.getAttribute("href") === "#" + id;
              link.classList.toggle("active", isActive);
              if (isActive) {
                link.setAttribute("aria-current", "true");
              } else {
                link.removeAttribute("aria-current");
              }
            });
          }
        });
      },
      { rootMargin: "-45% 0px -50% 0px", threshold: 0 }
    );
    sections.forEach(function (section) {
      sectionObserver.observe(section);
    });
  }

  var revealEls = document.querySelectorAll("[data-reveal]");

  if (prefersReducedMotion.matches) {
    revealEls.forEach(function (el) {
      el.classList.add("is-visible");
    });
  } else if ("IntersectionObserver" in window) {
    var revealObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    revealEls.forEach(function (el) {
      revealObserver.observe(el);
    });
  } else {
    revealEls.forEach(function (el) {
      el.classList.add("is-visible");
    });
  }

  var canvas = document.getElementById("particles");

  if (canvas && !prefersReducedMotion.matches) {
    var ctx = canvas.getContext("2d");
    var particles = [];
    var rafId = null;
    var width = 0;
    var height = 0;

    var COLORS = ["255,46,116", "176,38,255", "238,195,92", "255,255,255"];

    function getSize() {
      return Math.min(window.devicePixelRatio || 1, 2);
    }

    function resize() {
      var rect = canvas.parentElement.getBoundingClientRect();
      var dpr = getSize();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    }

    function seed() {
      var target = Math.min(70, Math.max(24, Math.round((width * height) / 16000)));
      particles = [];
      for (var i = 0; i < target; i++) {
        particles.push(makeParticle());
      }
    }

    function makeParticle() {
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        r: Math.random() * 2.2 + 0.8,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        base: Math.random() * 0.75 + 0.25,
        tw: Math.random() * Math.PI * 2
      };
    }

    function step() {
      ctx.clearRect(0, 0, width, height);

      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.tw += 0.02;

        if (p.x < -10) p.x = width + 10;
        if (p.x > width + 10) p.x = -10;
        if (p.y < -10) p.y = height + 10;
        if (p.y > height + 10) p.y = -10;

        var alpha = p.base + Math.sin(p.tw) * 0.22;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 3, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + p.color + "," + alpha * 0.12 + ")";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + p.color + "," + Math.max(0.08, alpha) + ")";
        ctx.fill();

        for (var j = i + 1; j < particles.length; j++) {
          var q = particles[j];
          var dx = p.x - q.x;
          var dy = p.y - q.y;
          var dist = dx * dx + dy * dy;
          if (dist < 120 * 120) {
            var strength = 1 - Math.sqrt(dist) / 120;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = "rgba(255,46,116," + strength * 0.08 + ")";
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }

      rafId = window.requestAnimationFrame(step);
    }

    function pause() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function play() {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(step);
      }
    }

    var heroSection = document.getElementById("home");
    var heroInView = true;

    if ("IntersectionObserver" in window && heroSection) {
      var heroObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            heroInView = entry.isIntersecting;
            if (heroInView) play();
            else pause();
          });
        },
        { threshold: 0 }
      );
      heroObserver.observe(heroSection);
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) pause();
      else if (heroInView) play();
    });

    window.addEventListener("resize", resize, { passive: true });
    resize();
    play();
  }

  var yearEl = document.getElementById("year");
  if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
  }
})();