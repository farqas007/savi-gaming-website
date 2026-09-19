#!/usr/bin/env node
/* Lightweight, dependency-free validation tests for the Savi Gaming site.
 * Run with: npm test  (or: node tests/run.mjs)
 *
 * util.js / storage.js are CommonJS, so they are loaded via createRequire.
 * The worker (workers/api.js) is ESM and is imported from a data: URL so the
 * module type is honoured regardless of the nearest package.json.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const util = require("../public/js/util.js");
const storage = require("../public/js/storage.js");

let passed = 0;
let failed = 0;

function section(name) {
  console.log("\n\u2014\u2014 " + name + " \u2014\u2014");
}

function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed += 1;
  } else {
    failed += 1;
    console.error("  FAIL " + label + "\n    expected: " + e + "\n    actual:   " + a);
  }
}

function ok(condition, label) {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.error("  FAIL " + label);
  }
}

/* ---------- Worker pure functions ---------- */

function loadWorkerApi() {
  const code = readFileSync(path.join(__dirname, "..", "workers", "api.js"), "utf8");
  const dataUrl = "data:text/javascript;base64," + Buffer.from(code, "utf8").toString("base64");
  return import(dataUrl);
}

section("validateVideoId");
{
  const { validateVideoId } = await loadWorkerApi();
  ok(validateVideoId("dQw4w9WgXcQ"), "valid 11-char id");
  ok(!validateVideoId("short"), "too short");
  ok(!validateVideoId("0123456789K".replace("K", "!")), "bad chars rejected");
  ok(!validateVideoId(null), "null rejected");
  ok(!validateVideoId(""), "empty rejected");
  ok(!validateVideoId(12345678901), "non-string rejected");
}

section("parseISO8601Duration");
{
  const { parseISO8601Duration } = await loadWorkerApi();
  eq(parseISO8601Duration("PT1H2M3S"), 3723, "1H2M3S");
  eq(parseISO8601Duration("PT3M45S"), 225, "3M45S");
  eq(parseISO8601Duration("PT1H"), 3600, "1H");
  eq(parseISO8601Duration("P1DT2H30M"), 95400, "1D2H30M");
  eq(parseISO8601Duration("PT0S"), 0, "PT0S");
  eq(parseISO8601Duration("garbage"), null, "garbage");
  eq(parseISO8601Duration(null), null, "null");
  eq(parseISO8601Duration(""), null, "empty string");
}

section("formatDuration");
{
  const { formatDuration } = await loadWorkerApi();
  eq(formatDuration(0), "0:00", "zero");
  eq(formatDuration(65), "1:05", "1:05");
  eq(formatDuration(3723), "1:02:03", "with hours");
  eq(formatDuration(null), "", "null");
  eq(formatDuration(-1), "", "negative");
}

section("videoFromSnippet thumbnail");
{
  const { videoFromSnippet } = await loadWorkerApi();
  const id = "dQw4w9WgXcQ";
  const plainSnippet = {
    title: "Test video",
    description: "desc",
    publishedAt: "2020-01-01T00:00:00Z",
    channelId: "UCl9xAVm-OEIifsacGDMzHLg",
    channelTitle: "Savi Gaming"
  };
  const noThumbs = videoFromSnippet(id, plainSnippet);
  ok(typeof noThumbs.thumbnail === "string" && noThumbs.thumbnail.length > 0, "non-empty thumbnail when snippet lacks thumbnails");
  eq(noThumbs.thumbnail, "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", "fallback built from video id");
  eq(noThumbs.id, id, "id preserved");

  const withThumbs = videoFromSnippet(id, {
    ...plainSnippet,
    thumbnails: { medium: { url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg" } }
  });
  eq(withThumbs.thumbnail, "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg", "valid snippet thumbnail preserved");
}

/* ---------- util.js ---------- */

section("util.parseTimestamps");
{
  const text = "00:00 Intro\n1:23 Gameplay\n1:02:45 The finale\nplain line";
  const chapters = util.parseTimestamps(text);
  eq(chapters.length, 3, "three chapters");
  eq(chapters[0].seconds, 0, "first chapter 0s");
  eq(chapters[1].seconds, 83, "second chapter 83s");
  eq(chapters[2].seconds, 3765, "third chapter includes hours");
  eq(chapters[0].title, "Intro", "chapter title");
}

section("util.buildDescriptionLines");
{
  const lines = util.buildDescriptionLines("00:00 Start\nregular line\n10:00 End");
  ok(lines.length === 3, "three lines");
  ok(lines[0].isChapter === true && lines[0].time === "0:00" && lines[0].rest === "Start", "chapter line split");
  ok(lines[1].isChapter === false && lines[1].text === "regular line", "plain line preserved");
}

section("util.formatting");
{
  eq(util.formatCount(42), "42", "plain number");
  eq(util.formatCount(1234), "1.2K", "thousands");
  eq(util.formatCount(12500), "13K", "rounded thousands");
  eq(util.formatCount(2_300_000), "2.3M", "millions");
  eq(util.formatCount(null), "", "null count");
  eq(util.formatDuration(90), "1:30", "90 seconds");
  eq(util.isValidVideoId("dQw4w9WgXcQ"), true, "valid id");
  eq(util.isValidVideoId("nope!"), false, "invalid id");
}

/* ---------- storage.js ---------- */

function makeStore() {
  const data = {};
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
    data: data
  };
}

const fakeVideo = {
  id: "dQw4w9WgXcQ",
  title: "Test video",
  thumbnail: "https://i.ytimg.com/hqdefault.jpg",
  channelTitle: "Savi Gaming",
  durationSeconds: 213,
  isLive: false
};

section("storage.watch later");
{
  const store = makeStore();
  const r1 = storage.addWatchLater(fakeVideo, store);
  ok(r1.added === true, "add returns added");
  ok(storage.isWatchLater(fakeVideo.id, store) === true, "now saved");
  const r2 = storage.addWatchLater(fakeVideo, store);
  ok(r2.exists === true && r2.added === false, "duplicate not re-added");
  ok(storage.removeWatchLater(fakeVideo.id, store) === true, "removed");
  ok(storage.isWatchLater(fakeVideo.id, store) === false, "no longer saved");
}

section("storage.history");
{
  const store = makeStore();
  storage.addToHistory(fakeVideo, store, 3);
  storage.addToHistory({ id: "BqfUcZOQPjk", title: "v2" }, store, 3);
  storage.addToHistory({ id: "C7mc7Hl1OKE", title: "v3" }, store, 3);
  let history = storage.getHistory(store);
  ok(history.length === 3, "three history entries");
  eq(history[0].id, "C7mc7Hl1OKE", "most recent first");
  storage.addToHistory({ id: "DINusJaNBDk", title: "v4" }, store, 3);
  history = storage.getHistory(store);
  ok(history.length === 3, "history capped at max");
  ok(!history.some((e) => e.id === "dQw4w9WgXcQ"), "least recent evicted");
  storage.addToHistory(fakeVideo, store, 3);
  const dupes = storage.getHistory(store).filter((e) => e.id === "dQw4w9WgXcQ");
  ok(dupes.length === 1, "re-watch does not duplicate");
}

section("storage.corrupt data");
{
  const store = makeStore();
  store.setItem(storage.KEYS.watchLater, "not json");
  eq(storage.getWatchLater(store), [], "malformed JSON ignored");
  store.setItem(storage.KEYS.watchLater, JSON.stringify([{ id: "bad", title: "x" }, fakeVideo]));
  const list = storage.getWatchLater(store);
  ok(list.length === 1 && list[0].id === fakeVideo.id, "invalid entries filtered");
  store.setItem(storage.KEYS.watchLater, JSON.stringify({ not: "an array" }));
  eq(storage.getWatchLater(store), [], "non-array ignored");
}

/* ---------- Summary ---------- */

console.log("\n" + (passed + failed) + " checks, " + failed + " failed");
if (failed > 0) process.exit(1);