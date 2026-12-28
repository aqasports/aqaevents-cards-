import { describe, expect, it } from "vitest";
import { invoiceReminderUrl } from "./invoice-reminder";

const invoice = {
  invoiceCode: "INV-TEST1",
  amount: 19000,
  status: "unpaid",
  createdAt: "2026-07-05T23:30:00.000Z",
  organizationId: null,
  client: { fullName: "Test & Client", phone: "0550 00 00 01" },
};

describe("invoiceReminderUrl", () => {
  it("opens the client's WhatsApp with the invoice details", () => {
    const url = new URL(invoiceReminderUrl(invoice)!);
    expect(url.origin + url.pathname).toBe("https://wa.me/213550000001");
    // 23:30 UTC is already the next day in Algeria.
    expect(url.searchParams.get("text")).toBe(
      "Bonjour Test & Client, sauf erreur de notre part, la facture INV-TEST1 de 19000 DA du 06/07/2026 reste à régler. " +
        "Si le paiement est déjà fait, merci de ne pas tenir compte de ce message. L'équipe AQA"
    );
  });

  it("accepts the usual ways to write a number", () => {
    for (const phone of ["+213 550 00 00 01", "00213550000001", "213550000001"]) {
      expect(invoiceReminderUrl({ ...invoice, client: { ...invoice.client, phone } })).toContain("wa.me/213550000001?");
    }
  });

  it("gives no reminder when none is due or nobody can receive it", () => {
    for (const change of [{ status: "paid" }, { status: "refunded" }, { amount: 0 }, { organizationId: "org1" }]) {
      expect(invoiceReminderUrl({ ...invoice, ...change })).toBeNull();
    }
    for (const phone of [null, "", "123", "0000000000", "a@test"]) {
      expect(invoiceReminderUrl({ ...invoice, client: { ...invoice.client, phone } })).toBeNull();
    }
  });
});
