import {
  addLabelsToMessage,
  createDraftReply,
  fetchUnreadEmails,
  getHeader,
  getPlainTextBody,
} from "./gmail";
import {
  classifyEmailWithAI,
  draftReplyWithAI,
  extractInfoWithAI,
} from "./openai";
import { ClassifiedEmail, WeeklySummary } from "./types";
import { BATCH_SIZE, PROCESSING_DELAY_MS } from "./config";

export interface PipelineOptions {
  maxEmails?: number;
  batchSize?: number; // Process this many emails at a time
  delayBetweenEmails?: number; // Milliseconds to wait between emails (for memory)
  onEvent?: (event: any) => void; // Optional callback for real-time events (for web UI)
}

/**
 * Runs the full inbox automation pipeline.
 * Optimized for low memory: processes emails one at a time with delays.
 */
export async function runInboxAutomation(
  options: PipelineOptions = {},
): Promise<WeeklySummary> {
  const maxEmails = options.maxEmails ?? 10;
  const batchSize = options.batchSize ?? BATCH_SIZE;
  const delayMs = options.delayBetweenEmails ?? PROCESSING_DELAY_MS;
  const emit = options.onEvent || (() => {});

  emit({ type: "status", message: `Fetching up to ${maxEmails} unread emails...` });
  console.log(`Fetching up to ${maxEmails} unread emails...`);
  const rawMessages = await fetchUnreadEmails(maxEmails);

  if (rawMessages.length === 0) {
    emit({ type: "status", message: "No unread emails found." });
    console.log("No unread emails found.");
    return {
      totalUnreadProcessed: 0,
      byCategory: {
        important: 0,
        personal: 0,
        bills: 0,
        work_school: 0,
        newsletters: 0,
        shipping_orders: 0,
        spam_like: 0,
      },
      importantHighlights: [],
    };
  }

  emit({
    type: "status",
    message: `Found ${rawMessages.length} unread emails. Processing...`,
  });
  console.log(
    `Found ${rawMessages.length} unread emails. Processing in batches of ${batchSize} with ${delayMs}ms delay between emails...`,
  );

  const processed: ClassifiedEmail[] = [];

  // Process emails one at a time to minimize memory usage
  for (let i = 0; i < rawMessages.length; i++) {
    const msg = rawMessages[i];
    const id = msg.id!;
    const threadId = msg.threadId ?? "";
    const subject = getHeader(msg, "Subject");
    const from = getHeader(msg, "From");
    const snippet = msg.snippet ?? "";
    const bodyText = getPlainTextBody(msg);

    emit({
      type: "email_start",
      emailIndex: i + 1,
      totalEmails: rawMessages.length,
      subject,
      from,
      id,
    });

    console.log(
      `\n[${i + 1}/${rawMessages.length}] Processing: "${subject}" from ${from}`,
    );

    // 1) Classify and decide labels
    emit({ type: "classifying", subject });
    let categoryAndLabels;
    try {
      categoryAndLabels = await classifyEmailWithAI(subject, from, bodyText);
      emit({
        type: "classified",
        subject,
        category: categoryAndLabels.category,
        labels: categoryAndLabels.labels,
      });
      console.log(`  ✓ Classified as: ${categoryAndLabels.category}`);
    } catch (err) {
      emit({ type: "error", message: `Classification failed: ${err instanceof Error ? err.message : String(err)}` });
      console.error("  ✗ Failed to classify email with local LLM:", err);
      // Fallback: mark as important if from contains certain patterns
      categoryAndLabels = {
        category: "important",
        labels: ["AI-Classification-Failed"],
      } as const;
    }

    const { category, labels } = categoryAndLabels;

    // 2) Extract important info
    emit({ type: "extracting", subject });
    let extractedInfo;
    try {
      extractedInfo = await extractInfoWithAI(bodyText);
      emit({
        type: "extracted",
        subject,
        info: extractedInfo,
      });
      if (
        extractedInfo.dates.length > 0 ||
        extractedInfo.deadlines.length > 0 ||
        extractedInfo.amounts.length > 0 ||
        extractedInfo.trackingNumbers.length > 0
      ) {
        console.log(`  ✓ Extracted info: dates/deadlines/amounts/tracking`);
      }
    } catch (err) {
      emit({ type: "error", message: `Info extraction failed: ${err instanceof Error ? err.message : String(err)}` });
      console.error("  ✗ Failed to extract info with local LLM:", err);
      extractedInfo = {
        dates: [],
        deadlines: [],
        amounts: [],
        trackingNumbers: [],
        notes: [],
      };
    }

    // 3) Draft a reply
    emit({ type: "drafting", subject });
    let draftText = "";
    try {
      draftText = await draftReplyWithAI({
        subject,
        from,
        bodyText,
        category,
        extractedInfo,
      });
      if (draftText) {
        emit({
          type: "drafted",
          subject,
          draft: draftText,
        });
        console.log(`  ✓ Draft reply created (${draftText.length} chars)`);
      }
    } catch (err) {
      emit({ type: "error", message: `Draft creation failed: ${err instanceof Error ? err.message : String(err)}` });
      console.error("  ✗ Failed to create draft reply with local LLM:", err);
    }

    // 4) Apply labels in Gmail (including a category label)
    const labelNames = new Set<string>();
    labelNames.add("AI/Processed");
    labelNames.add(`AI/Category/${category}`);
    for (const l of labels) {
      labelNames.add(l);
    }

    try {
      await addLabelsToMessage(id, Array.from(labelNames));
      emit({
        type: "labeled",
        subject,
        labels: Array.from(labelNames),
      });
      console.log(`  ✓ Labels applied: ${Array.from(labelNames).join(", ")}`);
    } catch (err) {
      emit({ type: "error", message: `Labeling failed: ${err instanceof Error ? err.message : String(err)}` });
      console.error("  ✗ Failed to add labels in Gmail:", err);
    }

    // 5) Create a draft reply (but do NOT send)
    try {
      if (draftText) {
        await createDraftReply(msg, draftText);
        emit({ type: "draft_saved", subject });
        console.log(`  ✓ Draft saved to Gmail`);
      }
    } catch (err) {
      emit({ type: "error", message: `Draft save failed: ${err instanceof Error ? err.message : String(err)}` });
      console.error("  ✗ Failed to save draft reply in Gmail:", err);
    }

    emit({
      type: "email_complete",
      emailIndex: i + 1,
      totalEmails: rawMessages.length,
      subject,
    });

    processed.push({
      id,
      threadId,
      subject,
      from,
      snippet,
      bodyText,
      category,
      labelsToApply: Array.from(labelNames),
      extractedInfo,
      draftReply: draftText,
    });

    // Memory optimization: add delay between emails to let memory free up
    if (i < rawMessages.length - 1 && delayMs > 0) {
      console.log(`  ⏳ Waiting ${delayMs}ms before next email...`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  // Build a simple "weekly summary" style report from what's processed
  const summary: WeeklySummary = {
    totalUnreadProcessed: processed.length,
    byCategory: {
      important: 0,
      personal: 0,
      bills: 0,
      work_school: 0,
      newsletters: 0,
      shipping_orders: 0,
      spam_like: 0,
    },
    importantHighlights: [],
  };

  for (const email of processed) {
    summary.byCategory[email.category] += 1;
    if (email.category === "important" || email.category === "work_school") {
      summary.importantHighlights.push(
        `- ${email.subject} (${email.from})`,
      );
    }
  }

  return summary;
}


