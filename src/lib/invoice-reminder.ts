import { formatWhatsAppNumber } from "@/lib/swim-whatsapp";

type ReminderInvoice = {
  invoiceCode: string;
  amount: number;
  status: string;
  createdAt: string;
  organizationId: string | null;
  client: { fullName: string; phone: string | null };
};

/** WhatsApp link with a payment reminder ready to send, or null when this invoice should not get one. */
export function invoiceReminderUrl(invoice: ReminderInvoice): string | null {
  // "Not paid" markers are invoices of 0 DA. On a company invoice the phone is an employee's.
  if (invoice.status !== "unpaid" || invoice.amount <= 0 || invoice.organizationId) return null;
  const phone = formatWhatsAppNumber(invoice.client.phone);
  if (!/^(?!2130)[1-9]\d{9,14}$/.test(phone)) return null;

  const date = new Date(invoice.createdAt).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Africa/Algiers",
  });
  const message =
    `Bonjour ${invoice.client.fullName}, sauf erreur de notre part, la facture ${invoice.invoiceCode} ` +
    `de ${invoice.amount} DA du ${date} reste à régler. ` +
    `Si le paiement est déjà fait, merci de ne pas tenir compte de ce message. L'équipe AQA`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
