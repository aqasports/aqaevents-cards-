import { z } from "zod";

/** Payloads of the AI proposals that change swim records. Checked when proposed and again on approval. */

export const CUSTOMER_SEGMENTS = ["Standard", "High-Value", "VIP", "Inactive"] as const;

// "confirmed" is not here: confirming a request also creates the swimmer, which is done from the leads page.
export const PROPOSABLE_LEAD_STATUSES = ["pending", "called", "rejected"] as const;

export const leadStatusPayload = z.object({
  leadId: z.string().min(1),
  status: z.enum(PROPOSABLE_LEAD_STATUSES),
  fromStatus: z.string().min(1),
});

export const moveSwimmerPayload = z.object({
  memberId: z.string().min(1),
  toGroupId: z.string().min(1),
  fromGroupIds: z.array(z.string()),
});
