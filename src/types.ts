export type EmailCategory =
  | "important"
  | "personal"
  | "bills"
  | "work_school"
  | "newsletters"
  | "shipping_orders"
  | "spam_like";

export interface ExtractedInfo {
  dates: string[];
  deadlines: string[];
  amounts: string[];
  trackingNumbers: string[];
  notes: string[];
}

export interface ClassifiedEmail {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  snippet: string;
  bodyText: string;
  category: EmailCategory;
  labelsToApply: string[];
  extractedInfo: ExtractedInfo;
  draftReply?: string;
}

export interface WeeklySummary {
  totalUnreadProcessed: number;
  byCategory: Record<EmailCategory, number>;
  importantHighlights: string[];
}



