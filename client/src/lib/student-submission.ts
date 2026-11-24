interface UploadOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryDelayMs?: number;
}

class SubmissionResponseError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly status = 0) {
    super(message);
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Read mobile document-provider files once, before starting the request. A stale
// WhatsApp/cloud file handle otherwise looks like a network failure in fetch().
async function snapshotUpload(source: FormData): Promise<FormData> {
  const result = new FormData();
  const copies: Promise<void>[] = [];
  source.forEach((value, key) => {
    if (typeof value === "string") {
      result.append(key, value);
    } else {
      copies.push((async () => {
        try {
          const bytes = await value.arrayBuffer();
          if (bytes.byteLength === 0) throw new Error("Empty file");
          result.append(key, new Blob([bytes], { type: value.type }), value.name);
        } catch {
          throw new Error("Your browser could not read the selected file. Save it to your device, then select it again.");
        }
      })());
    }
  });
  await Promise.all(copies);
  return result;
}

export async function submitStudentAssignment(url: string, source: FormData, options: UploadOptions = {}) {
  const { fetchImpl = fetch, timeoutMs = 90000, retryDelayMs = 1500 } = options;
  const formData = await snapshotUpload(source);
  const email = String(formData.get("studentEmail") || "").toLowerCase().trim();

  async function timedFetch(input: string, init?: RequestInit, limitMs = timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);
    try {
      const response = await fetchImpl(input, { ...init, signal: controller.signal, cache: "no-store" });
      const body = await response.json().catch(() => null);
      return { response, body };
    } finally {
      clearTimeout(timer);
    }
  }

  async function wasReceived() {
    if (!email) return false;
    try {
      const { response, body } = await timedFetch(
        `${url.replace(/\/submit$/, "/check-email")}?email=${encodeURIComponent(email)}`,
        undefined, Math.min(timeoutMs, 10000)
      );
      return response.ok && body?.alreadySubmitted === true;
    } catch {
      // A failed check is unknown, never evidence of a successful submission.
      return false;
    }
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { response, body } = await timedFetch(url, { method: "POST", body: formData });
      if (!response.ok) {
        const retryable = [408, 429, 500, 502, 503, 504].includes(response.status);
        throw new SubmissionResponseError(
          body?.message || (retryable
            ? "The submission server is temporarily unavailable. Please try again shortly."
            : `The upload was rejected (HTTP ${response.status}). Please check your file and try again.`),
          retryable, response.status
        );
      }
      if (!body?.submissionId) {
        throw new SubmissionResponseError("The server did not confirm receipt of your submission.", true);
      }
      return body;
    } catch (error) {
      if (error instanceof SubmissionResponseError && !error.retryable) {
        // A previous request can finish saving while this retry is uploading.
        if (attempt > 0 && error.status === 409 && await wasReceived()) {
          return { alreadyReceived: true };
        }
        throw error;
      }
      // The upload may have reached the server even if its response was lost.
      // Check the saved record before sending the same assignment again.
      for (let check = 0; check < 2; check++) {
        if (check > 0) await pause(retryDelayMs);
        if (await wasReceived()) return { alreadyReceived: true };
      }
      if (attempt === 2) {
        if (error instanceof SubmissionResponseError) throw error;
        if (error instanceof Error && error.name === "AbortError") {
          throw new Error("The server took too long to confirm your upload. Your file is still selected. Please try again shortly.");
        }
        throw new Error("We could not confirm that the server received your upload. This can happen even with a working internet connection. Your file is still selected; please try again shortly.");
      }
      await pause(retryDelayMs * (attempt + 1));
    }
  }
}
