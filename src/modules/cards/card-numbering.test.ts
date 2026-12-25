/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {}, isSqlite: true }));

import { CardsService } from "./service";

describe("blank event card numbering", () => {
  it("continues from the last numbered card even when corporate codes exist", async () => {
    const codes = ["AQA-000007", "AQA-CORP-AB12"];
    const tx = {
      card: {
        findFirst: async ({ where }: any) => {
          const skip = where.NOT?.cardCode?.startsWith;
          const cardCode = codes
            .filter((c) => c.startsWith(where.cardCode.startsWith) && !(skip && c.startsWith(skip)))
            .sort()
            .pop();
          return cardCode ? { cardCode } : null;
        },
      },
    };
    await expect((new CardsService() as any).nextCardCode(tx)).resolves.toBe("AQA-000008");
  });
});
