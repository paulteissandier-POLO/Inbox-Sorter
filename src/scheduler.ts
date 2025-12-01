import { runInboxAutomation } from "./pipeline";
import { BATCH_SIZE, PROCESSING_DELAY_MS } from "./config";

/**
 * Scheduler that runs inbox automation periodically.
 * 
 * This is useful for:
 * - Running on laptop startup (via Windows Task Scheduler)
 * - Running every X hours automatically
 * - Batch processing emails when you're not using the computer
 * 
 * Usage:
 *   npm run scheduler              - Run once, then exit
 *   npm run scheduler -- --watch   - Run every 30 minutes continuously
 */
async function runScheduled() {
  const args = process.argv.slice(2);
  const watchMode = args.includes("--watch") || args.includes("-w");
  const intervalMinutes = 30; // Default: check every 30 minutes

  console.log("=".repeat(60));
  console.log("Gmail Automation Scheduler");
  console.log("=".repeat(60));
  if (watchMode) {
    console.log(`Mode: Continuous (runs every ${intervalMinutes} minutes)`);
    console.log("Press Ctrl+C to stop");
  } else {
    console.log("Mode: Single run");
  }
  console.log("");

  async function runOnce() {
    try {
      console.log(`[${new Date().toLocaleString()}] Starting automation...`);
      await runInboxAutomation({
        maxEmails: 20, // Process more emails in scheduled mode
        batchSize: BATCH_SIZE,
        delayBetweenEmails: PROCESSING_DELAY_MS,
      });
      console.log(`[${new Date().toLocaleString()}] ✓ Automation completed\n`);
    } catch (err) {
      console.error(`[${new Date().toLocaleString()}] ✗ Error:`, err);
    }
  }

  // Run immediately
  await runOnce();

  if (watchMode) {
    // Then run every intervalMinutes
    setInterval(async () => {
      await runOnce();
    }, intervalMinutes * 60 * 1000);
  }
}

runScheduled().catch((err) => {
  console.error("Scheduler error:", err);
  process.exit(1);
});


