// Crash-test helper: claim a disposable submission in a separate OS process.
import { claimSubmission, saveExtractedContent } from "../server/services/submissionQueue";

const receipt = await claimSubmission(process.argv[2]);
if (!receipt) throw new Error("Could not claim crash-test fixture");
if (process.argv[3] === "checkpoint") {
  await saveExtractedContent(receipt.id, receipt.processingToken!, "Checkpointed answer from original");
}
process.send?.({ claimed: true });
setInterval(() => {}, 1000);
