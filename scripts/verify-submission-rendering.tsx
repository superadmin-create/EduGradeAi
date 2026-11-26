import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import Submissions from "../client/src/pages/submissions";

// Server rendering verifies the actual component without bypassing app auth.
// No real student data is used or written.
Object.assign(globalThis, { React });
const rows = Array.from({ length: 8000 }, (_, i) => ({
  id: `verification-${i}`, assignmentId: i % 2 ? "assignment-a" : "assignment-b",
  assignmentTitle: i % 2 ? "Assignment A" : "Assignment B",
  studentName: `Verification ${i}`, studentId: String(i),
  studentEmail: "verification@example.invalid", submittedAt: "2026-11-24T00:00:00.000Z",
  isGraded: true, fileName: "verification.pdf",
}));

for (const selected of ["all", "assignment-a", "nonexistent"]) {
  Object.assign(globalThis, { window: { location: { search: selected === "all" ? "" : `?assignment=${selected}` } } });
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  client.setQueryData(["/api/submissions/all"], rows);
  client.setQueryData(["/api/assignments"], [
    { id: "assignment-a", title: "Assignment A" }, { id: "assignment-b", title: "Assignment B" },
  ]);
  client.setQueryData(["/api/cross-similarity/flagged"], []);
  client.setQueryData(["/api/cross-similarity/progress"], { running: false });
  const start = performance.now();
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Router hook={() => ["/submissions", () => undefined]} searchHook={() => selected === "all" ? "" : `assignment=${selected}`}><Submissions /></Router>
    </QueryClientProvider>
  );
  const cards = (html.match(/data-testid="card-submission-/g) || []).length;
  assert.equal(cards, selected === "nonexistent" ? 0 : 50);
  if (selected === "all") assert.match(html, /8,000 submissions/);
  if (selected === "assignment-a") assert.match(html, /4,000 submissions/);
  console.log("PASS: actual submissions component render", {
    filter: selected, renderedCards: cards, datasetSize: rows.length, elapsedMs: Math.round(performance.now() - start),
  });
  client.clear();
}
