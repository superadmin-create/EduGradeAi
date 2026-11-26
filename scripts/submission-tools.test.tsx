import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import JSZip from "jszip";
import SelectionToolbar from "../client/src/components/submissions/selection-toolbar";
import { sortSubmissions, archiveFileName, runSubmissionBatch } from "../client/src/lib/submission-tools";

Object.assign(globalThis, { React });
const rows = [
  { id: "old", studentName: "Zara", submittedAt: "2025-01-01T00:00:00Z", fileName: "work.pdf" },
  { id: "new", studentName: "Alex", submittedAt: "2026-11-24T00:00:00Z", fileName: "work.pdf" },
  { id: "mid", studentName: "Mina", submittedAt: "2026-01-17T00:00:00Z" },
];
test("newest first is chronological and does not mutate cached data", () => {
  assert.deepEqual(sortSubmissions(rows, "newest").map(r => r.id), ["new", "mid", "old"]);
  assert.deepEqual(rows.map(r => r.id), ["old", "new", "mid"]);
  assert.deepEqual(sortSubmissions(rows, "oldest").map(r => r.id), ["old", "mid", "new"]);
  assert.deepEqual(sortSubmissions(rows, "student").map(r => r.id), ["new", "mid", "old"]);
});
test("equal dates have stable IDs and bad dates do not break sorting", () => {
  assert.deepEqual(sortSubmissions([
    { ...rows[0], id: "z", submittedAt: "invalid" },
    { ...rows[1], id: "b" }, { ...rows[1], id: "a" },
  ], "newest").map(r => r.id), ["a", "b", "z"]);
});
test("batch runs serially and reports partial failure accurately", async () => {
  let active = 0;
  const progress: number[] = [];
  const result = await runSubmissionBatch(rows, async row => {
    active++;
    assert.equal(active, 1);
    await Promise.resolve();
    active--;
    if (row.id === "new") throw new Error("Quota exceeded");
  }, value => progress.push(value));
  assert.deepEqual(result.succeeded, ["old", "mid"]);
  assert.deepEqual(result.failed, [{ id: "new", name: "Alex", message: "Quota exceeded" }]);
  assert.equal(result.notAttempted, 0);
  assert.deepEqual(progress, [1, 2, 3]);
});
test("stop finishes current item and leaves remaining items unattempted", async () => {
  let stop = false;
  const result = await runSubmissionBatch(rows, async () => { stop = true; }, () => {}, () => stop);
  assert.deepEqual(result.succeeded, ["old"]);
  assert.equal(result.notAttempted, 2);
});
test("ZIP keeps original bytes and avoids duplicate filenames and path traversal", async () => {
  const zip = new JSZip();
  const original = new Uint8Array([0, 255, 18, 44]);
  for (const row of rows.slice(0, 2)) zip.file(archiveFileName(row), original);
  const unsafe = archiveFileName({ id: "../other", studentName: "../../", fileName: "../../work.pdf" });
  assert.ok(!unsafe.includes("../"));
  const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: "uint8array" }));
  const files = Object.keys(loaded.files).filter(key => !loaded.files[key].dir);
  assert.equal(files.length, 2);
  assert.deepEqual(await loaded.file(files[0])!.async("uint8array"), original);
});
test("toolbar supports page selection and includes selection on other pages", () => {
  const html = renderToStaticMarkup(<SelectionToolbar filtered={rows} visible={[rows[0]]}
    selected={new Set(["old", "new", "mid"])} onSelectionChange={() => {}} onBusyChange={() => {}}
    onSuccess={() => {}} onFinished={() => {}} />);
  assert.match(html, /Select this page/);
  assert.match(html, /3 selected/);
  assert.match(html, /Download ZIP \(2\)/);
  assert.match(html, /Grade \/ retry/);
  assert.match(html, /Recheck plagiarism/);
  assert.match(html, /Delete/);
});
