/**
 * AQA Swim WhatsApp Utilities
 * Handles resolving WhatsApp numbers from notes, explicit fields, or phone fallbacks,
 * formatting them according to international conventions, and generating wa.me links.
 */

/**
 * Extracts a WhatsApp phone number from notes or metadata text.
 * Handles patterns such as:
 * - "Canal: Instagram | WhatsApp: 0555123456 | Ville: Alger"
 * - "WhatsApp: +213 555 12 34 56"
 * - "WA: 0661234567"
 * - JSON serialized notes containing a "whatsapp" key
 */
export function extractWhatsAppNumber(notes?: string | null): string | null {
  if (!notes || typeof notes !== "string") return null;

  const trimmed = notes.trim();
  if (!trimmed) return null;

  // 1. JSON parsing check
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.whatsapp && typeof parsed.whatsapp === "string") {
        const digits = parsed.whatsapp.replace(/[^0-9]/g, "");
        if (digits.length >= 8 && digits !== "0000000000") {
          return parsed.whatsapp.trim();
        }
      }
    } catch {
      // Not JSON, continue to text parsing
    }
  }

  // 2. Pattern matching in delimited text
  const regex = /(?:whatsapp|wa)\s*[:=]\s*([+0-9\s().-]+?)(?=(?:\s*\||\s*\n|\s*,|\s*;|\s+[a-zA-Z\u0600-\u06FF]+:|$))/i;
  const match = trimmed.match(regex);
  if (match && match[1]) {
    const candidate = match[1].trim();
    const digits = candidate.replace(/[^0-9]/g, "");
    if (digits.length >= 8 && digits !== "0000000000") {
      return candidate;
    }
  }

  return null;
}

/**
 * Normalizes phone numbers to standard international format for wa.me URLs.
 * Algerian numbers:
 * - 05/06/07 xx xx xx xx -> 2135/6/7 xx xx xx xx
 * - 00213 -> 213
 * - +213 -> 213
 */
export function formatWhatsAppNumber(phone?: string | null): string {
  if (!phone || typeof phone !== "string") return "";

  let digits = phone.replace(/[^0-9]/g, "");
  if (!digits) return "";

  if (digits.startsWith("00213")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0") && digits.length === 10) {
    digits = `213${digits.slice(1)}`;
  }

  return digits;
}

export interface ResolvedSwimWhatsApp {
  whatsappNumber: string | null;
  formattedNumber: string | null;
  hasDistinctWhatsApp: boolean;
  source: "explicit" | "notes" | "phone" | "none";
}

/**
 * Resolves the WhatsApp contact number for a swimmer or lead.
 * Priority:
 * 1. Explicit whatsapp attribute if provided
 * 2. WhatsApp number extracted from notes
 * 3. Default phone number
 *
 * Checks whether the WhatsApp number is distinct from the regular phone.
 */
export function resolveSwimWhatsApp(entity: {
  phone?: string | null;
  notes?: string | null;
  whatsapp?: string | null;
}): ResolvedSwimWhatsApp {
  const phoneFormatted = formatWhatsAppNumber(entity.phone);

  // 1. Explicit whatsapp
  if (entity.whatsapp && typeof entity.whatsapp === "string") {
    const explicitDigits = entity.whatsapp.replace(/[^0-9]/g, "");
    if (explicitDigits.length >= 8 && explicitDigits !== "0000000000") {
      const formatted = formatWhatsAppNumber(entity.whatsapp);
      const isDistinct = Boolean(formatted && phoneFormatted && formatted !== phoneFormatted);
      return {
        whatsappNumber: entity.whatsapp.trim(),
        formattedNumber: formatted,
        hasDistinctWhatsApp: isDistinct,
        source: "explicit",
      };
    }
  }

  // 2. Extracted from notes
  const fromNotes = extractWhatsAppNumber(entity.notes);
  if (fromNotes) {
    const formatted = formatWhatsAppNumber(fromNotes);
    const isDistinct = Boolean(formatted && phoneFormatted && formatted !== phoneFormatted);
    return {
      whatsappNumber: fromNotes,
      formattedNumber: formatted,
      hasDistinctWhatsApp: isDistinct,
      source: "notes",
    };
  }

  // 3. Fallback to phone
  const phoneDigits = (entity.phone || "").replace(/[^0-9]/g, "");
  if (phoneFormatted && phoneDigits.length >= 8 && phoneDigits !== "0000000000" && !/^0+$/.test(phoneDigits)) {
    return {
      whatsappNumber: entity.phone?.trim() || null,
      formattedNumber: phoneFormatted,
      hasDistinctWhatsApp: false,
      source: "phone",
    };
  }

  return {
    whatsappNumber: null,
    formattedNumber: null,
    hasDistinctWhatsApp: false,
    source: "none",
  };
}

/**
 * Returns true if the swimmer or lead has a valid linked phone or WhatsApp number.
 */
export function hasValidSwimPhone(entity: {
  phone?: string | null;
  notes?: string | null;
  whatsapp?: string | null;
} | null | undefined): boolean {
  if (!entity) return false;
  return Boolean(resolveSwimWhatsApp(entity).formattedNumber);
}

export interface SwimWhatsAppMessagePayload {
  fullName: string;
  phone?: string | null;
  notes?: string | null;
  whatsapp?: string | null;
  swimId?: string | null;
  formula?: string | null;
  group?: {
    name: string;
    schedule: string;
    coachName?: string | null;
  } | null;
}

/**
 * Generates the full WhatsApp Click-to-Chat URL.
 * Automatically links to the client's added WhatsApp number (if distinct) or phone.
 */
export function getSwimWhatsAppUrl(
  entity: SwimWhatsAppMessagePayload,
  mode: "member" | "lead" = "member"
): string | null {
  const { formattedNumber } = resolveSwimWhatsApp(entity);
  if (!formattedNumber) return null;

  let text = "";

  if (mode === "member") {
    const groupText = entity.group
      ? `${entity.group.name} (${entity.group.schedule})`
      : "En attente d'affectation";
    const coachText = entity.group?.coachName
      ? `Coach: ${entity.group.coachName}\n`
      : "";
    const portalUrl = entity.swimId
      ? `https://aqasports.com/swim/profile/${entity.swimId}`
      : "https://aqasports.com/swim";

    text = encodeURIComponent(
      `Salam ${entity.fullName},\n\n` +
      `Votre inscription AQA Swim est confirmee.\n` +
      `${entity.swimId ? `Identifiant Nageur: ${entity.swimId}\n` : ""}` +
      `Groupe: ${groupText}\n` +
      coachText +
      `Consultez votre profil et badge en ligne ici:\n${portalUrl}\n\n` +
      `A tres bientot au bassin!\nEquipe AQA Sports`
    );
  } else {
    const formulaText = entity.formula ? ` (${entity.formula})` : "";
    text = encodeURIComponent(
      `Salam ${entity.fullName}, nous vous contactons concernant votre demande d'inscription AQA Swim${formulaText}. Etes-vous disponible pour finaliser votre groupe ?`
    );
  }

  return `https://wa.me/${formattedNumber}?text=${text}`;
}

// ─── Admin Payment Request & Renewal Notifications ───────────────────────────

export type PaymentRequestOptionMode = "both" | "baridimob" | "cash_pool";

export interface SwimPaymentRequestPayload {
  fullName: string;
  phone?: string | null;
  notes?: string | null;
  whatsapp?: string | null;
  swimId?: string | null;
  formula?: string | null;
  duration?: string | null;
  isStarter?: boolean;
  amount?: number | null;
  subscriptionEnd?: Date | string | null;
  nextMonthLabel?: string | null;
  groupName?: string | null;
  paymentOption?: PaymentRequestOptionMode;
  baridimobRip?: string | null;
  locale?: "fr" | "ar" | "en";
}

export type SwimRenewalPayload = SwimPaymentRequestPayload;

function detectIsStarter(duration?: string | null, formula?: string | null): boolean {
  const d = (duration || "").toLowerCase().trim();
  const f = (formula || "").toLowerCase().trim();
  return d === "1m" || d.includes("starter") || f.includes("starter");
}

/**
 * Builds the payment request message sent by admin to a swimmer.
 *
 * Rules:
 * - Starter clients (1m): Message states that the payment should be done from the 25th to the 31st.
 * - Other formulas (Silver 3m, Gold 6m, Diamond 9m): Message states "your subscription will expire soon".
 * - Includes the payment options we use: BaridiMob and Pay at Pool.
 * - Strictly Western Arabic numerals (0-9) and no emojis.
 */
export function buildSwimPaymentRequestMessage(payload: SwimPaymentRequestPayload): string {
  const locale = payload.locale || "fr";
  const isStarter =
    payload.isStarter !== undefined
      ? payload.isStarter
      : detectIsStarter(payload.duration, payload.formula);
  const optionMode: PaymentRequestOptionMode = payload.paymentOption || "both";
  const rip = payload.baridimobRip?.trim() || "";
  const formulaText = payload.formula ? ` (${payload.formula})` : "";
  const durationText = payload.duration && !isStarter ? ` ${payload.duration}` : "";
  const validAmount =
    typeof payload.amount === "number" && !isNaN(payload.amount) && payload.amount > 0
      ? Math.round(payload.amount)
      : null;

  let endDateText = "";
  if (payload.subscriptionEnd) {
    const d =
      typeof payload.subscriptionEnd === "string"
        ? new Date(payload.subscriptionEnd)
        : payload.subscriptionEnd;
    if (!isNaN(d.getTime())) {
      const day = String(d.getUTCDate()).padStart(2, "0");
      const month = String(d.getUTCMonth() + 1).padStart(2, "0");
      const year = d.getUTCFullYear();
      if (locale === "en") {
        endDateText = ` on ${day}/${month}/${year}`;
      } else if (locale === "ar") {
        endDateText = ` بتاريخ ${day}/${month}/${year}`;
      } else {
        endDateText = ` le ${day}/${month}/${year}`;
      }
    }
  }

  const portalUrl = payload.swimId
    ? `https://aqasports.com/swim/profile/${payload.swimId}`
    : "https://aqasports.com/swim";

  if (locale === "en") {
    const amountLine = validAmount ? `\nAmount due: ${validAmount} DA.` : "";
    const baridiLine = rip
      ? `- BaridiMob: Electronic transfer to official RIP ${rip} (send payment receipt on WhatsApp).`
      : `- BaridiMob: Electronic transfer via BaridiMob (request our official RIP or send receipt on WhatsApp).`;
    const poolLine = `- Pay at Pool: Cash payment directly at the pool reception desk.`;
    const optionsBlock =
      optionMode === "baridimob"
        ? baridiLine
        : optionMode === "cash_pool"
        ? poolLine
        : `${baridiLine}\n${poolLine}`;

    if (isStarter) {
      const monthInfo = payload.nextMonthLabel ? ` for ${payload.nextMonthLabel}` : "";
      return (
        `Hello ${payload.fullName},\n\n` +
        `AQA Swim payment request (Starter Formula${formulaText}${monthInfo}).${amountLine}\n` +
        `Please note that for Starter clients, the payment should be done from the 25th to the 31st of the month to keep your spot reserved in your group.\n\n` +
        `Payment options:\n` +
        `${optionsBlock}\n\n` +
        `Swimmer profile: ${portalUrl}\n\n` +
        `AQA Sports Team`
      );
    }

    return (
      `Hello ${payload.fullName},\n\n` +
      `Your subscription will expire soon${endDateText} (AQA Swim${formulaText}${durationText}).${amountLine}\n` +
      `To renew your subscription and continue your sessions, please complete your payment.\n\n` +
      `Payment options:\n` +
      `${optionsBlock}\n\n` +
      `Swimmer profile: ${portalUrl}\n\n` +
      `AQA Sports Team`
    );
  }

  if (locale === "ar") {
    const amountLine = validAmount ? `\nالمبلغ المطلوب: ${validAmount} دج.` : "";
    const baridiLine = rip
      ? `- بريدي موب (BaridiMob): تحويل إلى الحساب البريدي الجاري (RIP) الرسمي ${rip} (يرجى إرسال الوصل عبر واتساب).`
      : `- بريدي موب (BaridiMob): دفع إلكتروني عبر تطبيق بريدي موب (اطلب رقم RIP الرسمي أو أرسل الوصل عبر واتساب).`;
    const poolLine = `- الدفع في المسبح (Pay at Pool): الدفع نقدا مباشرة في مكتب الاستقبال بالمسبح.`;
    const optionsBlock =
      optionMode === "baridimob"
        ? baridiLine
        : optionMode === "cash_pool"
        ? poolLine
        : `${baridiLine}\n${poolLine}`;

    if (isStarter) {
      const monthInfo = payload.nextMonthLabel ? ` لشهر ${payload.nextMonthLabel}` : "";
      return (
        `مرحبا ${payload.fullName}،\n\n` +
        `طلب تسديد اشتراك AQA Swim (صيغة Starter${formulaText}${monthInfo}).${amountLine}\n` +
        `يرجى ملاحظة أنه بالنسبة لمشتركي صيغة Starter، يجب أن يتم الدفع من 25 إلى 31 من الشهر لتأكيد حجز مكانكم في الفوج.\n\n` +
        `خيارات الدفع المتاحة:\n` +
        `${optionsBlock}\n\n` +
        `ملف السباح: ${portalUrl}\n\n` +
        `فريق AQA Sports`
      );
    }

    return (
      `مرحبا ${payload.fullName}،\n\n` +
      `اشتراكك سينتهي قريبا${endDateText} (Your subscription will expire soon - AQA Swim${formulaText}${durationText}).${amountLine}\n` +
      `لتجديد اشتراككم ومواصلة الحصص، يرجى تسديد مستحقات التجديد.\n\n` +
      `خيارات الدفع المتاحة:\n` +
      `${optionsBlock}\n\n` +
      `ملف السباح: ${portalUrl}\n\n` +
      `فريق AQA Sports`
    );
  }

  // Default: French ("fr")
  const amountLine = validAmount ? `\nMontant a regler : ${validAmount} DA.` : "";
  const baridiLine = rip
    ? `- BaridiMob : Virement sur le RIP officiel ${rip} (envoyez le recu sur WhatsApp).`
    : `- BaridiMob : Paiement electronique via BaridiMob (demandez notre RIP officiel ou envoyez le recu sur WhatsApp).`;
  const poolLine = `- Paiement a la piscine (Pay at Pool) : Reglement en especes directement au bureau d'accueil du bassin.`;
  const optionsBlock =
    optionMode === "baridimob"
      ? baridiLine
      : optionMode === "cash_pool"
      ? poolLine
      : `${baridiLine}\n${poolLine}`;

  if (isStarter) {
    const monthInfo = payload.nextMonthLabel ? ` pour ${payload.nextMonthLabel}` : "";
    return (
      `Salam ${payload.fullName},\n\n` +
      `Demande de paiement AQA Swim (Formule Starter${formulaText}${monthInfo}).${amountLine}\n` +
      `Pour les clients Starter, le paiement doit etre effectue du 25 au 31 du mois (from 25th to 31st) afin de maintenir votre place reservee dans votre groupe.\n\n` +
      `Options de paiement disponibles :\n` +
      `${optionsBlock}\n\n` +
      `Profil en ligne : ${portalUrl}\n\n` +
      `Equipe AQA Sports`
    );
  }

  return (
    `Salam ${payload.fullName},\n\n` +
    `Votre abonnement AQA Swim${formulaText}${durationText} arrive a echeance bientot${endDateText} (Your subscription will expire soon).${amountLine}\n` +
    `Pour renouveler votre abonnement et continuer a nager, veuillez proceder au reglement.\n\n` +
    `Options de paiement disponibles :\n` +
    `${optionsBlock}\n\n` +
    `Profil en ligne : ${portalUrl}\n\n` +
    `Equipe AQA Sports`
  );
}

/**
 * Generates a WhatsApp click-to-chat URL for sending a payment request to a client.
 * Returns null if the client has no valid phone or WhatsApp number linked.
 */
export function getSwimPaymentRequestWhatsAppUrl(
  payload: SwimPaymentRequestPayload
): string | null {
  const { formattedNumber } = resolveSwimWhatsApp(payload);
  if (!formattedNumber) return null;

  const message = buildSwimPaymentRequestMessage(payload);
  return `https://wa.me/${formattedNumber}?text=${encodeURIComponent(message)}`;
}

/**
 * Generates a WhatsApp click-to-chat URL with a pre-filled subscription
 * renewal / payment request reminder.
 */
export function getSwimRenewalWhatsAppUrl(entity: SwimRenewalPayload): string | null {
  return getSwimPaymentRequestWhatsAppUrl(entity);
}

export interface ParsedPaymentRequestRecord {
  sentAt: string;
  option: PaymentRequestOptionMode;
}

/**
 * Extracts the last sent payment request tag [PAY_REQ_SENT:YYYY-MM-DD:option] from member notes.
 */
export function parsePaymentRequestFromNotes(
  notes?: string | null
): ParsedPaymentRequestRecord | null {
  if (!notes || typeof notes !== "string") return null;
  const match = notes.match(/\[PAY_REQ_SENT:([0-9]{4}-[0-9]{2}-[0-9]{2})(?::(both|baridimob|cash_pool))?\]/);
  if (!match) return null;
  return {
    sentAt: match[1],
    option: (match[2] as PaymentRequestOptionMode) || "both",
  };
}

/**
 * Encodes or updates the [PAY_REQ_SENT:YYYY-MM-DD:option] tag in member notes.
 */
export function encodePaymentRequestInNotes(
  notes: string | null | undefined,
  dateStr: string,
  option: PaymentRequestOptionMode = "both"
): string {
  const tag = `[PAY_REQ_SENT:${dateStr}:${option}]`;
  const base = (notes || "").trim();
  if (!base) return tag;
  if (base.includes("[PAY_REQ_SENT:")) {
    return base.replace(/\[PAY_REQ_SENT:[0-9]{4}-[0-9]{2}-[0-9]{2}(?::(?:both|baridimob|cash_pool))?\]/g, tag);
  }
  return `${base} | ${tag}`;
}

// ─── Public Portal Payment Link Generation ───────────────────────────────────

/** The club's WhatsApp number for payments, digits only. */
export const AQA_SWIM_WHATSAPP = "213540454907";

export interface SwimPaymentWhatsAppPayload {
  fullName: string;
  swimId: string;
  method: "baridimob" | "cash_pool";
  amount?: number | null;
  formula?: string | null;
  locale?: "fr" | "ar" | "en";
  adminPhone?: string;
}

/**
 * Generates WhatsApp click-to-chat URL for public portal member payments.
 * Supports:
 * 1. BaridiMob: asking for official RIP
 * 2. Cash at Pool: requesting reception appointment
 * Complies with strict rule of no emojis and Western Arabic numerals (0-9).
 */
export function getSwimPaymentWhatsAppUrl(payload: SwimPaymentWhatsAppPayload): string {
  const phone = payload.adminPhone ? formatWhatsAppNumber(payload.adminPhone) : AQA_SWIM_WHATSAPP;
  const targetPhone = phone || AQA_SWIM_WHATSAPP;
  const locale = payload.locale || "fr";
  const { fullName, swimId, method, amount, formula } = payload;

  const formulaText = formula ? ` (${formula})` : "";
  const validAmount = typeof amount === "number" && !isNaN(amount) && amount > 0 ? Math.round(amount) : null;

  let text = "";
  if (method === "baridimob") {
    if (locale === "ar") {
      const amtText = validAmount ? ` (المبلغ: ${validAmount} دج)` : "";
      text = `مرحبا AQA Sports، أنا ${fullName} (${swimId}). أود دفع اشتراك AQA Swim${formulaText}${amtText} عبر بريدي موب (BaridiMob). يرجى تزويدي برقم الحساب البريدي الجاري (RIP) الرسمي.`;
    } else if (locale === "en") {
      const amtText = validAmount ? ` (Amount: ${validAmount} DA)` : "";
      text = `Hello AQA Sports, I am ${fullName} (${swimId}). I would like to settle my AQA Swim subscription${formulaText}${amtText} via BaridiMob. Please provide your official RIP.`;
    } else {
      const amtText = validAmount ? ` (Montant: ${validAmount} DA)` : "";
      text = `Bonjour AQA Sports, je suis ${fullName} (${swimId}). Je souhaite régler mon abonnement AQA Swim${formulaText}${amtText} par BaridiMob. Merci de me transmettre votre RIP officiel.`;
    }
  } else {
    // cash_pool
    if (locale === "ar") {
      const amtText = validAmount ? ` (المبلغ: ${validAmount} دج)` : "";
      text = `مرحبا AQA Sports، أنا ${fullName} (${swimId}). أود دفع اشتراك AQA Swim${formulaText}${amtText} نقداً في المسبح. ما هي المواعيد المتاحة لحجز موعد في مكتب الاستقبال؟`;
    } else if (locale === "en") {
      const amtText = validAmount ? ` (Amount: ${validAmount} DA)` : "";
      text = `Hello AQA Sports, I am ${fullName} (${swimId}). I would like to settle my AQA Swim subscription${formulaText}${amtText} in cash at the pool. When can I book an appointment at the reception desk?`;
    } else {
      const amtText = validAmount ? ` (Montant: ${validAmount} DA)` : "";
      text = `Bonjour AQA Sports, je suis ${fullName} (${swimId}). Je souhaite régler mon abonnement AQA Swim${formulaText}${amtText} en espèces à la piscine. Quand puis-je passer pour prendre rendez-vous au desk d'accueil ?`;
    }
  }

  return `https://wa.me/${targetPhone}?text=${encodeURIComponent(text)}`;
}
