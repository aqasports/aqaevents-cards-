import type { SwimLeadDetails } from "@/lib/swim-lead-details";

export type TranslateFn = (
  key: string,
  replacements?: Record<string, string | number>
) => string;

export interface CatalogArticle {
  id: string;
  name: string;
  code: string;
  description: string | null;
  defaultSellPrice: number;
  defaultCostPrice: number;
  active: boolean;
  createdAt: string;
}

export interface SwimLeadItem {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  category: string;
  level: string;
  status: string;
  createdAt: string;
  notes: string | null;
  details?: SwimLeadDetails;
}

export interface EquipmentSaleItem {
  id: string;
  article: string;
  clientName: string;
  clientPhone: string;
  leadId: string | null;
  sellPrice: number;
  costPrice: number;
  quantity: number;
  notes: string | null;
  soldAt: string;
  createdAt: string;
}

export interface SwimMemberForStore {
  groupNames?: string | null;
  id: string;
  swimId: string;
  fullName: string;
  phone: string;
  category: string;
  level: string;
  formula: string;
  duration: string | null;
  group?: {
    id: string;
    name: string;
  } | null;
}

export interface SalePrefill {
  clientName: string;
  clientPhone: string;
  leadId?: string;
  articleCode?: string;
  articleCodes?: string[];
  size?: string | null;
  memberId?: string | null;
  swimId?: string | null;
  category?: string | null;
  isFreePack?: boolean;
}

export type SaleModalState =
  | { mode: "create"; prefill: SalePrefill | null }
  | { mode: "edit"; sale: EquipmentSaleItem };

export type NoticeState = { tone: "success" | "danger"; text: string } | null;
