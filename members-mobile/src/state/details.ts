import { useCallback, useEffect, useState } from "react";
import { MemberApiError, memberApiClient, type MemberClientErrorCode } from "../api/client";
import type { MemberDetails } from "../contract";
import { useMemberStore } from "./MemberStore";

/** The rest of the client page, asked when a screen that shows it opens, and again after an answer from staff. */
export function useDetails() {
  const { activeSwimmer, groupsVersion } = useMemberStore();
  const id = activeSwimmer?.id ?? null;
  const [saved, setSaved] = useState<{ id: string; details: MemberDetails } | null>(null);
  const [error, setError] = useState<MemberClientErrorCode | null>(null);

  const reload = useCallback(async () => {
    if (!id) return;
    try {
      const details = await memberApiClient.getDetails(id);
      setSaved({ id, details });
      setError(null);
    } catch (err) {
      setError(err instanceof MemberApiError ? err.code : "SERVER_ERROR");
    }
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload, groupsVersion]);

  // Never another swimmer's details while the new ones load.
  return { details: saved && saved.id === id ? saved.details : null, error, reload };
}
