import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import Sidebar from "../client/src/components/layout/sidebar";
import Header from "../client/src/components/layout/header";
import StatsCards from "../client/src/components/dashboard/stats-cards";

// Render real components with synthetic query data; app authentication stays intact.
Object.assign(globalThis, { React });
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
