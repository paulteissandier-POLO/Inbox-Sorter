import { runInboxAutomation } from "./pipeline";
import { BATCH_SIZE, PROCESSING_DELAY_MS } from "./config";

/**
 * Main entry point for Gmail inbox automation.
 * 
 * Usage:
 *   npm run start              - Process up to 10 emails (default)
 *   npm run start -- --max=5   - Process up to 5 emails
 *   npm run start -- --batch   - Process in smaller batches (better for low RAM)
 */
async function main() {
  // Parse command line arguments
  const args = process.argv.slice(2);
  const maxEmailsArg = args.find((arg) => arg.startsWith("--max="));
  const maxEmails = maxEmailsArg
    ? parseInt(maxEmailsArg.split("=")[1], 10)
    : 10;

  const useBatchMode = args.includes("--batch") || args.includes("-b");

  console.log("=".repeat(60));
  console.log("Gmail Inbox Automation (Local LLM - Privacy First)");
  console.log("=".repeat(60));
  console.log(`Max emails to process: ${maxEmails}`);
  console.log(`Batch mode: ${useBatchMode ? "ON (memory optimized)" : "OFF"}`);
  console.log(`Processing delay: ${PROCESSING_DELAY_MS}ms between emails`);
  console.log("");

  // Check if Ollama is running (basic check)
  try {
    const { default: axios } = await import("axios");
    await axios.get(`${process.env.OLLAMA_BASE_URL || "http://localhost:11434"}/api/tags`, {
      timeout: 2000,
    });
    console.log("✓ Ollama is running");
  } catch (err) {
    console.warn(
      "⚠ WARNING: Could not connect to Ollama. Make sure it's running:",
    );
    console.warn("  - Download from https://ollama.ai");
    console.warn("  - Run: ollama pull llama3.2:3b");
    console.warn("  - Make sure Ollama is running (it should start automatically)");
    console.warn("");
  }

  try {
    const startTime = Date.now();
    const summary = await runInboxAutomation({
      maxEmails,
      batchSize: useBatchMode ? BATCH_SIZE : maxEmails,
      delayBetweenEmails: useBatchMode ? PROCESSING_DELAY_MS : 1000, // Shorter delay if not in batch mode
    });

    const duration = ((Date.now() - startTime) / 1000).toFixed(1);

    console.log("\n" + "=".repeat(60));
    console.log("=== Automation Summary ===");
    console.log("=".repeat(60));
    console.log(`Total unread emails processed: ${summary.totalUnreadProcessed}`);
    console.log(`Time taken: ${duration} seconds`);
    console.log("\nBy category:");
    for (const [category, count] of Object.entries(summary.byCategory)) {
      if (count > 0) {
        console.log(`  - ${category}: ${count}`);
      }
    }
    if (summary.importantHighlights.length > 0) {
      console.log("\nImportant highlights:");
      for (const line of summary.importantHighlights) {
        console.log(`  ${line}`);
      }
    }
    console.log("\n✓ All emails processed and labeled in Gmail");
    console.log("✓ Draft replies saved (check your Gmail drafts)");
  } catch (err) {
    console.error("\n❌ Error running inbox automation:", err);
    if (err instanceof Error) {
      console.error("Error message:", err.message);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Unexpected error in main:", err);
  process.exit(1);
});


