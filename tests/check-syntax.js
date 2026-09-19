#!/usr/bin/env node
/* Syntax-check every JavaScript file in the repo.
 * Run with: npm run check
 */
"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const dirs = ["public/js", "workers", "tests", "tools"];
const files = [];

dirs.forEach((dir) => {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return;
  fs.readdirSync(full).forEach((name) => {
    if (name.endsWith(".js")) files.push(path.join(full, name));
  });
});

let failed = 0;
files.forEach((file) => {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    console.log("ok  " + path.relative(root, file));
  } catch (err) {
    failed += 1;
    const msg = (err.stderr && err.stderr.toString()) || err.message;
    console.error("ERR " + path.relative(root, file) + "\n" + msg);
  }
});

console.log("\n" + files.length + " files checked, " + failed + " failed");
if (failed > 0) process.exit(1);