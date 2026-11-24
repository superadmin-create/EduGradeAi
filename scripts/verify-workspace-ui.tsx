import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import Sidebar from "../client/src/components/layout/sidebar";
import Header from "../client/src/components/layout/header";
import StatsCards from "../client/src/components/dashboard/stats-cards";
import StudentPortalHeading from "../client/src/components/student-portal-heading";

// Render real components with synthetic query data; app authentication stays intact.
Object.assign(globalThis, { React });
for (const name of ["Leapup", "LEAP UP", "Leapup (Main Admin)", "SXCA College"]) {
  const html = renderToStaticMarkup(<StudentPortalHeading collegeName={name} />);
  assert.equal((html.match(/<img /g) || []).length, 1);
  assert.equal((html.match(/<h1 /g) || []).length, 1);
  assert.match(html, /Student Assignment Submission Portal/);
  if (name === "SXCA College") assert.match(html, /SXCA College/);
  else assert.ok(!html.includes(`>${name}<`), "Repeated brand text should be hidden");
}
console.log("PASS student portal keeps one logo and preserves other college names");
for (const quota of [null, 100, 0]) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  client.setQueryData(["/api/auth/session"], {
    user: { id: "test-user", name: "Test Instructor", role: "admin" },
    college: { id: "test-college", name: "Test College", code: "TEST", quota, usedQuota: 25 },
  });
  client.setQueryData(["/api/stats"], {
    totalAssignments: 20, pendingGrading: 4, totalStudents: 8000, averageGrade: 76,
    quotaUsed: 25, quotaTotal: quota,
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Router hook={() => ["/settings", () => undefined]}>
        <Sidebar mobileOpen={false} onMobileOpenChange={() => undefined} />
        <Header onMenuClick={() => undefined} />
        <StatsCards />
      </Router>
    </QueryClientProvider>
  );
  assert.match(html, /Open navigation menu/);
  assert.match(html, /aria-current="page"[^>]*data-testid="nav-settings"/);
  for (const route of ["/", "/assignments", "/submissions", "/upload", "/search", "/grading-results", "/settings"]) {
    assert.ok(html.includes(`href="${route}"`), `Missing navigation to ${route}`);
  }
  assert.match(html, /Manage your student portal and sharing links/);
  assert.match(html, /8,000/);
  assert.doesNotMatch(html, /NaN|Infinity|\+12%|\+3\.2%/);
  if (quota === null) {
    assert.match(html, /Unlimited/);
    assert.match(html, /No grading limit is set/);
    assert.doesNotMatch(html, /% of quota used/);
  } else {
    assert.match(html, new RegExp(`${quota === 100 ? "25" : "100"}% of quota used`));
  }
  client.clear();
  console.log(`PASS workspace navigation, factual summary, and ${quota === null ? "unlimited" : quota} quota rendering`);
}
