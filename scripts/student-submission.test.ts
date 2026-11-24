import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import multer from "multer";
import { submitStudentAssignment } from "../client/src/lib/student-submission";
import { requestErrorHandler } from "../server/http-error-handler";

const url = "/api/public/TEST/assignments/assignment-a/submit";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "Content-Type": "application/json" },
});
function form() {
  const data = new FormData();
  data.append("studentEmail", "student@example.invalid");
  data.append("file", new Blob(["sample PDF bytes"], { type: "application/pdf" }), "submission.pdf");
  return data;
}
const options = (fetchImpl: typeof fetch) => ({ fetchImpl, retryDelayMs: 0, timeoutMs: 100 });

test("snapshots a mobile file and preserves its name, type, and contents", async () => {
  const result = await submitStudentAssignment(url, form(), options(async (_url, init) => {
    const file = (init!.body as FormData).get("file") as File;
    assert.equal(file.name, "submission.pdf");
    assert.equal(file.type, "application/pdf");
    assert.equal(await file.text(), "sample PDF bytes");
    return json({ submissionId: "received" }, 201);
  }));
  assert.equal(result.submissionId, "received");
});

test("lost success response is recovered from saved submission without re-uploading", async () => {
  let uploads = 0;
  const result = await submitStudentAssignment(url, form(), options(async (input, init) => {
    if (init?.method === "POST") {
      uploads++;
      throw new TypeError("Failed to fetch");
    }
    assert.ok(String(input).startsWith("/api/public/TEST/assignments/assignment-a/check-email?"));
    return json({ alreadySubmitted: true });
  }));
  assert.equal(result.alreadyReceived, true);
  assert.equal(uploads, 1);
});

test("a slow first receipt check is polled before retrying the upload", async () => {
  let uploads = 0, checks = 0;
  const result = await submitStudentAssignment(url, form(), options(async (_input, init) => {
    if (init?.method === "POST") { uploads++; throw new TypeError("Failed to fetch"); }
    return json({ alreadySubmitted: ++checks === 2 });
  }));
  assert.equal(result.alreadyReceived, true);
  assert.equal(uploads, 1);
});

test("a genuine temporary server outage retries and can succeed", async () => {
  let uploads = 0;
  const result = await submitStudentAssignment(url, form(), options(async (_input, init) => {
    if (init?.method !== "POST") return json({ alreadySubmitted: false });
    return ++uploads === 1 ? new Response("Temporarily unavailable", { status: 503 }) : json({ submissionId: "received" }, 201);
  }));
  assert.equal(result.submissionId, "received");
  assert.equal(uploads, 2);
});

test("a duplicate response after a lost connection confirms the original upload", async () => {
  let uploads = 0, checks = 0;
  const result = await submitStudentAssignment(url, form(), options(async (_input, init) => {
    if (init?.method === "POST") {
      if (++uploads === 1) throw new TypeError("Failed to fetch");
      return json({ message: "Already submitted" }, 409);
    }
    return json({ alreadySubmitted: ++checks > 2 });
  }));
  assert.equal(result.alreadyReceived, true);
  assert.equal(uploads, 2);
});

for (const status of [400, 403, 409, 410, 413]) {
  test(`HTTP ${status} is shown immediately and never blindly retried`, async () => {
    let calls = 0;
    await assert.rejects(submitStudentAssignment(url, form(), options(async () => {
      calls++;
      return json({ message: `Helpful ${status} error` }, status);
    })), new RegExp(`Helpful ${status} error`));
    assert.equal(calls, 1);
  });
}

test("unconfirmed server connection errors do not falsely blame the student's internet", async () => {
  let uploads = 0;
  await assert.rejects(submitStudentAssignment(url, form(), options(async (_input, init) => {
    if (init?.method === "POST") uploads++;
    throw new TypeError("Failed to fetch");
  })), /even with a working internet connection/);
  assert.equal(uploads, 3);
});

test("a request timeout is distinguished from a lost internet connection", async () => {
  await assert.rejects(submitStudentAssignment(url, form(), {
    retryDelayMs: 0, timeoutMs: 5,
    fetchImpl: async (_input, init) => new Promise((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }),
  }), /server took too long/);
});

test("a stale mobile file is detected before any request is sent", async () => {
  const data = form();
  const prototype = Object.getPrototypeOf(data.get("file"));
  const original = prototype.arrayBuffer;
  prototype.arrayBuffer = async () => { throw new DOMException("File is no longer available", "NotReadableError"); };
  try {
    await assert.rejects(submitStudentAssignment(url, data, options(async () => {
      assert.fail("Must not send an unreadable file");
    })), /Save it to your device/);
  } finally {
    if (original) prototype.arrayBuffer = original;
    else delete prototype.arrayBuffer;
  }
});

test("upload middleware errors return JSON and the server still accepts the next request", async () => {
  const app = express();
  app.post("/upload", multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 } }).single("file"), (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/health", (_req, res) => { res.json({ ok: true }); });
  app.get("/error", (_req, _res, next) => next(new Error("Private server error")));
  app.use(requestErrorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const response = await fetch(`${base}/upload`, { method: "POST", body: form() });
    assert.equal(response.status, 413);
    assert.match((await response.json()).message, /10 MB/);
    assert.equal((await fetch(`${base}/error`)).status, 500);
    assert.equal((await fetch(`${base}/health`)).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
