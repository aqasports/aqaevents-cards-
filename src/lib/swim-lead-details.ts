/**
 * AQA Lead Deep Data & Equipment Details Helper
 *
 * Encodes and parses deep lead metadata (equipment articles, demographics,
 * acquisition channels, preferences) into the SwimLead.notes field using
 * structured tags and backward-compatible fallback text.
 * Strictly NO emojis and Western Arabic numerals only.
 */

export type EquipmentArticleId = "goggles" | "cap" | "swimsuit";

export interface EquipmentArticleConfig {
  id: EquipmentArticleId;
  label: string;
  shortLabel: string;
  description: string;
}

export const EQUIPMENT_ARTICLES: EquipmentArticleConfig[] = [
  {
    id: "goggles",
    label: "Lunettes de Natation Pro",
    shortLabel: "Lunettes",
    description: "Protection UV400, traitement anti-buee haute performance, pont nasal interchangeable",
  },
  {
    id: "cap",
    label: "Bonnet de Natation Silicone",
    shortLabel: "Bonnet",
    description: "100% silicone hydrodynamique AQA, ergonomique et hypoallergenique",
  },
  {
    id: "swimsuit",
    label: "Maillot / Jammer de Natation",
    shortLabel: "Maillot",
    description: "Tissu technique haute resistance au chlore, coupe compressive et confort durable",
  },
];

export interface SwimLeadEquipment {
  hasPack: boolean;
  articles: EquipmentArticleId[];
  articleLabels: string[];
  rawText?: string | null;
  size?: string | null;
  notes?: string | null;
}

export interface SwimLeadDemographics {
  city?: string | null;
  age?: number | null;
  whatsapp?: string | null;
  channel?: string | null;
  channelOther?: string | null;
  goal?: string | null;
  timePref?: string | null;
  memberType?: "new" | "old" | null;
  personalId?: string | null;
  memberId?: string | null;
  pool?: string | null;
  selectedGroupIds?: string[] | null;
  selectedGroupNames?: string[] | null;
  priceDA?: number | null;
}

export interface SwimLeadFormation {
  slug?: string | null;
  title?: string | null;
  swimLevel?: string | null;
  apneaExperience?: string | null;
  spearfishingExperience?: string | null;
  hasGear?: string | null;
  preferredSchedule?: string | null;
  lang?: string | null;
}

export interface SwimLeadDetails {
  equipment: SwimLeadEquipment;
  demographics: SwimLeadDemographics;
  formation?: SwimLeadFormation | null;
  userNotes: string;
}

/**
 * Determines whether a SwimLead record represents a formation registration.
 */
export function isFormationLead(
  lead:
    | {
        category?: string | null;
        details?: SwimLeadDetails | null;
        notes?: string | null;
      }
    | null
    | undefined
): boolean {
  if (!lead) return false;
  if ((lead.category || "").toLowerCase().trim() === "formation") return true;
  const details = lead.details ?? (lead.notes ? parseSwimLeadNotes(lead.notes) : null);
  return Boolean(details?.formation?.slug || details?.formation?.title);
}

const META_TAG_REGEX = /\[AQA_META_START\]([\s\S]*?)\[AQA_META_END\]/;
const LEGACY_META_REGEX = /\[AQA_META:(\{[\s\S]*\})\]/;

/**
 * Strips all metadata blocks, tags, and summary strings to return only clean human notes.
 * Strictly avoids leaking IT JSON codes or tag blocks into the UI.
 */
export function cleanLeadNotesDisplay(notes: string | null | undefined): string {
  if (!notes) return "";
  return notes
    .replace(/\[AQA_META_START\][\s\S]*?\[AQA_META_END\]/g, "")
    .replace(/\[AQA_META:\{[\s\S]*?\}\]/g, "")
    .replace(/\[DETAILS_SUMMARY:[\s\S]*?\]/g, "")
    .trim();
}

/**
 * Maps the website's category values to the ones stored on swim leads.
 */
export function normalizeSwimCategory(cat?: string | null): string {
  if (!cat) return "homme";
  const lower = cat.toLowerCase().trim();
  if (lower === "men" || lower === "homme") return "homme";
  if (lower === "women" || lower === "femme") return "femme";
  if (lower === "kids" || lower === "enfants") return "enfants";
  if (lower === "apnea" || lower === "apnee") return "apnea";
  return lower;
}

/**
 * Normalizes article strings from various sources (e.g. "goggles", "lunettes", "Bonnet", "cap", "swimsuit", "maillot")
 */
export function normalizeArticleId(val: string): EquipmentArticleId | null {
  if (!val) return null;
  const lower = val.toLowerCase().trim();
  if (lower.includes("goggle") || lower.includes("lunette")) return "goggles";
  if (lower.includes("cap") || lower.includes("bonnet")) return "cap";
  if (
    lower.includes("swimsuit") ||
    lower.includes("maillot") ||
    lower.includes("jammer") ||
    lower.includes("combinaison")
  ) {
    return "swimsuit";
  }
  return null;
}

/**
 * Returns human-readable label for an article ID.
 */
export function getArticleLabel(id: EquipmentArticleId): string {
  const cfg = EQUIPMENT_ARTICLES.find((a) => a.id === id);
  return cfg ? cfg.label : id;
}

/**
 * Returns short label for badges in tables.
 */
export function getArticleShortLabel(id: EquipmentArticleId): string {
  const cfg = EQUIPMENT_ARTICLES.find((a) => a.id === id);
  return cfg ? cfg.shortLabel : id;
}

/**
 * Parses raw notes into structured SwimLeadDetails.
 * Seamlessly handles:
 * 1. Modern [AQA_META_START]{...}[AQA_META_END] JSON metadata blocks.
 * 2. Legacy pipe-delimited strings: "Canal: Instagram | WhatsApp: 0550... | Pack Equipement: Oui".
 * 3. Plain unstructured text.
 */
export function parseSwimLeadNotes(notes: string | null | undefined): SwimLeadDetails {
  const defaultDetails: SwimLeadDetails = {
    equipment: {
      hasPack: false,
      articles: [],
      articleLabels: [],
      rawText: null,
      size: null,
      notes: null,
    },
    demographics: {
      city: null,
      age: null,
      whatsapp: null,
      channel: null,
      channelOther: null,
      goal: null,
      timePref: null,
      memberType: null,
      personalId: null,
      memberId: null,
      pool: null,
      selectedGroupIds: [],
      selectedGroupNames: [],
      priceDA: null,
    },
    userNotes: "",
  };

  if (!notes || !notes.trim()) {
    return defaultDetails;
  }

  const trimmed = notes.trim();

  // 1. Check for modern structured meta tag or legacy JSON meta
  const metaMatch = trimmed.match(META_TAG_REGEX) || trimmed.match(LEGACY_META_REGEX);
  if (metaMatch && metaMatch[1]) {
    try {
      const parsedMeta = JSON.parse(metaMatch[1]);
      const eq = parsedMeta.equipment || {};
      const demo = parsedMeta.demographics || {};
      const rawFormation = parsedMeta.formation;
      let parsedFormation: SwimLeadFormation | null = null;
      if (rawFormation && typeof rawFormation === "object") {
        const cleanForm: SwimLeadFormation = {
          slug: typeof rawFormation.slug === "string" ? rawFormation.slug.trim() || null : null,
          title: typeof rawFormation.title === "string" ? rawFormation.title.trim() || null : null,
          swimLevel: typeof rawFormation.swimLevel === "string" ? rawFormation.swimLevel.trim() || null : null,
          apneaExperience:
            typeof rawFormation.apneaExperience === "string"
              ? rawFormation.apneaExperience.trim() || null
              : null,
          spearfishingExperience:
            typeof rawFormation.spearfishingExperience === "string"
              ? rawFormation.spearfishingExperience.trim() || null
              : null,
          hasGear: typeof rawFormation.hasGear === "string" ? rawFormation.hasGear.trim() || null : null,
          preferredSchedule:
            typeof rawFormation.preferredSchedule === "string"
              ? rawFormation.preferredSchedule.trim() || null
              : null,
          lang: typeof rawFormation.lang === "string" ? rawFormation.lang.trim() || null : null,
        };
        if (Object.values(cleanForm).some(Boolean)) {
          parsedFormation = cleanForm;
        }
      }

      const articles: EquipmentArticleId[] = Array.isArray(eq.articles)
        ? (eq.articles.map(normalizeArticleId).filter(Boolean) as EquipmentArticleId[])
        : [];

      // Remove meta tags and summary blocks to get pure human user notes
      const remainingText = cleanLeadNotesDisplay(trimmed);

      return {
        equipment: {
          hasPack: Boolean(eq.hasPack || articles.length > 0),
          articles,
          articleLabels: articles.map(getArticleLabel),
          rawText: eq.rawText || null,
          size: eq.size || null,
          notes: eq.notes || null,
        },
        demographics: {
          city: demo.city || null,
          age: typeof demo.age === "number" ? demo.age : demo.age ? Number(demo.age) : null,
          whatsapp: demo.whatsapp || null,
          channel: demo.channel || null,
          channelOther: demo.channelOther || null,
          goal: demo.goal || null,
          timePref: demo.timePref || null,
          memberType: demo.memberType || null,
          personalId: demo.personalId || null,
          memberId: demo.memberId || null,
          pool: demo.pool || null,
          selectedGroupIds: Array.isArray(demo.selectedGroupIds)
            ? demo.selectedGroupIds.map((g: unknown) => String(g).trim()).filter(Boolean)
            : [],
          selectedGroupNames: Array.isArray(demo.selectedGroupNames)
            ? demo.selectedGroupNames.map((g: unknown) => String(g).trim()).filter(Boolean)
            : [],
          priceDA: typeof demo.priceDA === "number" ? demo.priceDA : demo.priceDA ? Number(demo.priceDA) : null,
        },
        ...(parsedFormation ? { formation: parsedFormation } : {}),
        userNotes: remainingText,
      };
    } catch {
      // Fallback to legacy parser if JSON parsing fails
    }
  }

  // 2. Legacy parser for pipe-delimited or plain text notes
  const details = { ...defaultDetails };
  const articlesSet = new Set<EquipmentArticleId>();
  const unparsedParts: string[] = [];

  const parts = trimmed.split("|").map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    const lower = part.toLowerCase();

    if (
      lower.startsWith("pack equipement:") ||
      lower.startsWith("pack équipement:") ||
      lower.startsWith("equipement:") ||
      lower.startsWith("articles:")
    ) {
      details.equipment.hasPack = true;
      const rawVal = part.split(":")[1]?.trim() || "";
      details.equipment.rawText = rawVal;

      if (rawVal.toLowerCase() !== "oui" && rawVal.toLowerCase() !== "yes" && rawVal.toLowerCase() !== "non") {
        const itemTokens = rawVal.split(/[,+]/).map((t) => t.trim());
        for (const token of itemTokens) {
          const norm = normalizeArticleId(token);
          if (norm) articlesSet.add(norm);
        }
      }
    } else if (lower.startsWith("whatsapp:")) {
      details.demographics.whatsapp = part.split(":")[1]?.trim() || null;
    } else if (lower.startsWith("ville:")) {
      details.demographics.city = part.split(":")[1]?.trim() || null;
    } else if (lower.startsWith("age:")) {
      const parsedAge = parseInt(part.split(":")[1]?.trim() || "", 10);
      details.demographics.age = isNaN(parsedAge) ? null : parsedAge;
    } else if (lower.startsWith("canal:")) {
      details.demographics.channel = part.split(":")[1]?.trim() || null;
    } else if (lower.startsWith("objectif:")) {
      details.demographics.goal = part.split(":")[1]?.trim() || null;
    } else if (lower.startsWith("creneau:") || lower.startsWith("créneau:")) {
      details.demographics.timePref = part.split(":")[1]?.trim() || null;
    } else if (lower.startsWith("piscine:")) {
      details.demographics.pool = part.split(":")[1]?.trim() || null;
    } else if (lower.includes("renouvellement ancien membre")) {
      details.demographics.memberType = "old";
      const idMatch = part.match(/\(ID:\s*([^)]+)\)/i);
      if (idMatch && idMatch[1]) {
        details.demographics.personalId = idMatch[1].trim();
      }
    } else {
      unparsedParts.push(part);
    }
  }

  details.equipment.articles = Array.from(articlesSet);
  details.equipment.articleLabels = details.equipment.articles.map(getArticleLabel);
  if (details.equipment.articles.length > 0) {
    details.equipment.hasPack = true;
  }
  details.userNotes = unparsedParts.join(" | ").trim();

  return details;
}

/**
 * Formats structured lead details and user notes into a single string for storage in `SwimLead.notes`.
 * Embeds the [AQA_META:{...}] machine-readable block alongside a human-readable summary.
 */
export function formatSwimLeadNotes(params: {
  equipment?: {
    hasPack?: boolean;
    articles?: EquipmentArticleId[] | string[];
    rawText?: string | null;
    size?: string | null;
    notes?: string | null;
  };
  demographics?: {
    city?: string | null;
    age?: number | string | null;
    whatsapp?: string | null;
    channel?: string | null;
    channelOther?: string | null;
    goal?: string | null;
    timePref?: string | null;
    memberType?: "new" | "old" | null;
    personalId?: string | null;
    memberId?: string | null;
    pool?: string | null;
    selectedGroupIds?: string[] | null;
    selectedGroupNames?: string[] | null;
    priceDA?: number | string | null;
  };
  formation?: SwimLeadFormation | null;
  userNotes?: string | null;
}): string {
  const normArticles: EquipmentArticleId[] = (params.equipment?.articles || [])
    .map((a) => normalizeArticleId(String(a)))
    .filter(Boolean) as EquipmentArticleId[];

  const hasPack = Boolean(params.equipment?.hasPack || normArticles.length > 0);

  const cleanSelectedIds = Array.isArray(params.demographics?.selectedGroupIds)
    ? params.demographics.selectedGroupIds.map((g) => String(g).trim()).filter(Boolean)
    : [];
  const cleanSelectedNames = Array.isArray(params.demographics?.selectedGroupNames)
    ? params.demographics.selectedGroupNames.map((g) => String(g).trim()).filter(Boolean)
    : [];
  const parsedPriceDA =
    typeof params.demographics?.priceDA === "number"
      ? params.demographics.priceDA
      : params.demographics?.priceDA
      ? parseInt(String(params.demographics.priceDA), 10) || null
      : null;

  const cleanDemo: SwimLeadDemographics = {
    city: params.demographics?.city?.trim() || null,
    age:
      typeof params.demographics?.age === "number"
        ? params.demographics.age
        : params.demographics?.age
        ? parseInt(String(params.demographics.age), 10) || null
        : null,
    whatsapp: params.demographics?.whatsapp?.trim() || null,
    channel: params.demographics?.channel?.trim() || null,
    channelOther: params.demographics?.channelOther?.trim() || null,
    goal: params.demographics?.goal?.trim() || null,
    timePref: params.demographics?.timePref?.trim() || null,
    memberType: params.demographics?.memberType || null,
    personalId: params.demographics?.personalId?.trim() || null,
    memberId: params.demographics?.memberId?.trim() || null,
    pool: params.demographics?.pool?.trim() || null,
    selectedGroupIds: cleanSelectedIds,
    selectedGroupNames: cleanSelectedNames,
    priceDA: parsedPriceDA,
  };

  const rawForm = params.formation;
  const cleanFormation: SwimLeadFormation | null = rawForm
    ? {
        slug: rawForm.slug?.trim() || null,
        title: rawForm.title?.trim() || null,
        swimLevel: rawForm.swimLevel?.trim() || null,
        apneaExperience: rawForm.apneaExperience?.trim() || null,
        spearfishingExperience: rawForm.spearfishingExperience?.trim() || null,
        hasGear: rawForm.hasGear?.trim() || null,
        preferredSchedule: rawForm.preferredSchedule?.trim() || null,
        lang: rawForm.lang?.trim() || null,
      }
    : null;
  const hasFormation = Boolean(cleanFormation && Object.values(cleanFormation).some(Boolean));

  const metaPayload = {
    equipment: {
      hasPack,
      articles: normArticles,
      rawText: params.equipment?.rawText || null,
      size: params.equipment?.size?.trim() || null,
      notes: params.equipment?.notes?.trim() || null,
    },
    demographics: cleanDemo,
    ...(hasFormation ? { formation: cleanFormation } : {}),
  };

  // Build human-readable summary for legacy readers/raw views
  const humanParts: string[] = [];

  if (hasFormation && cleanFormation) {
    if (cleanFormation.title || cleanFormation.slug) {
      humanParts.push(`Formation: ${cleanFormation.title || cleanFormation.slug}`);
    }
    if (cleanFormation.swimLevel) {
      humanParts.push(`Niveau Natation: ${cleanFormation.swimLevel}`);
    }
    const expParts = [
      cleanFormation.spearfishingExperience,
      cleanFormation.apneaExperience &&
      cleanFormation.apneaExperience !== cleanFormation.spearfishingExperience
        ? cleanFormation.apneaExperience
        : null,
    ].filter(Boolean);
    if (expParts.length > 0) {
      humanParts.push(`Experience: ${expParts.join(" / ")}`);
    }
    if (cleanFormation.hasGear) {
      humanParts.push(`Equipement: ${cleanFormation.hasGear}`);
    }
  }

  if (cleanDemo.memberType === "old") {
    humanParts.push(`Renouvellement Ancien Membre${cleanDemo.personalId ? ` (ID: ${cleanDemo.personalId})` : ""}`);
  }
  if (cleanSelectedNames.length > 0) {
    humanParts.push(`Groupes: ${cleanSelectedNames.join(" + ")}`);
  }
  if (parsedPriceDA !== null) {
    humanParts.push(`Tarif: ${parsedPriceDA} DA`);
  }
  if (cleanDemo.pool) {
    humanParts.push(`Piscine: ${cleanDemo.pool}`);
  }
  if (hasPack) {
    if (normArticles.length > 0) {
      const labels = normArticles.map(getArticleShortLabel).join(", ");
      humanParts.push(`Pack Equipement: ${labels}`);
    } else {
      humanParts.push("Pack Equipement: Oui");
    }
  }
  if (cleanDemo.city) {
    humanParts.push(`Ville: ${cleanDemo.city}`);
  }
  if (cleanDemo.age) {
    humanParts.push(`Age: ${cleanDemo.age}`);
  }
  if (cleanDemo.whatsapp) {
    humanParts.push(`WhatsApp: ${cleanDemo.whatsapp}`);
  }
  if (cleanDemo.channel) {
    const ch = cleanDemo.channelOther ? `${cleanDemo.channel} (${cleanDemo.channelOther})` : cleanDemo.channel;
    humanParts.push(`Canal: ${ch}`);
  }
  if (cleanDemo.goal) {
    humanParts.push(`Objectif: ${cleanDemo.goal}`);
  }
  if (cleanDemo.timePref) {
    humanParts.push(`Creneau: ${cleanDemo.timePref}`);
  }

  const metaString = `[AQA_META_START]${JSON.stringify(metaPayload)}[AQA_META_END]`;
  const summaryString = humanParts.length > 0 ? `[DETAILS_SUMMARY: ${humanParts.join(" | ")}]` : "";
  const freeNotes = params.userNotes?.trim() || "";

  // Combine elements: Meta tag first, summary block, then user's free-form notes
  const combined = [metaString, summaryString, freeNotes].filter(Boolean).join("\n");
  return combined;
}
