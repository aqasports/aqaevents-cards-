"use client";

import { useState } from "react";
import { Alert, Button, Input, ModalShell, Select, Textarea } from "@/components/admin/ui";
import { useLocale } from "@/lib/i18n";
import { fillLabel, SWIMMERS_LABELS } from "./swimmers-labels";

export interface SwimmerGroupOption {
  id: string;
  name: string;
  category: string;
  level: string;
  coachName: string | null;
  schedule: string;
  active: boolean;
  isSolid?: boolean;
}

export function AddSwimmerDialog({
  groups,
  onClose,
  onSaved,
}: {
  groups: SwimmerGroupOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const labels = SWIMMERS_LABELS[useLocale().locale];
  const [category, setCategory] = useState("homme");
  const [groupId, setGroupId] = useState("");
  const [solidOnly, setSolidOnly] = useState(false);
  const [issueCard, setIssueCard] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openGroups = groups.filter((g) => g.active && g.category === category && (!solidOnly || g.isSolid));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/swim/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: text("fullName"),
          phone: text("phone"),
          whatsapp: text("whatsapp") || null,
          email: text("email"),
          photoUrl: text("photoUrl"),
          dateOfStart: text("dateOfStart"),
          category,
          level: text("level"),
          // The plan and the price are worked out later, from the group.
          formula: groupId ? "G10" : "",
          duration: groupId ? "3m" : null,
          priceDA: 0,
          groupId: groupId || null,
          coachMessage: text("coachMessage"),
          notes: "",
          issueCard,
          cardCode: text("cardCode"),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || labels.failed);
      setSavedId(data.swimId);
      onSaved();
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : labels.failed);
    } finally {
      setSaving(false);
    }
  }

  if (savedId) {
    return (
      <ModalShell title={labels.addTitle} closeLabel={labels.close} onClose={onClose}>
        <Alert tone="success">{fillLabel(labels.saved, { id: savedId })}</Alert>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title={labels.addTitle}
      closeLabel={labels.close}
      onClose={onClose}
      busy={saving}
      maxWidth="max-w-xl"
      footer={
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>
            {labels.cancel}
          </Button>
          <Button type="submit" form="add-swimmer" className="flex-1" loading={saving}>
            {labels.save}
          </Button>
        </div>
      }
    >
      <form id="add-swimmer" onSubmit={save} className="space-y-4">
        <p className="text-sm text-[var(--muted)]">{labels.addIntro}</p>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input name="fullName" label={labels.fullName} required />
          <Input name="phone" label={labels.phone} type="tel" />
          <Input name="whatsapp" label={labels.whatsappNumber} type="tel" />
          <Input name="email" label={labels.email} type="email" />
          <Input
            name="dateOfStart"
            label={labels.startDate}
            type="date"
            required
            defaultValue={new Date().toISOString().split("T")[0]}
          />
          <Input name="photoUrl" label={labels.photo} />
          <Select
            label={labels.category}
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setGroupId("");
            }}
          >
            {(["homme", "femme", "enfants", "apnea"] as const).map((value) => (
              <option key={value} value={value}>
                {labels[`cat_${value}`]}
              </option>
            ))}
          </Select>
          <Select name="level" label={labels.level} defaultValue="new_aqa">
            <option value="new_aqa">{labels.level_new_aqa}</option>
            <option value="old_aqa">{labels.level_old_aqa}</option>
          </Select>
        </div>

        <Select
          label={labels.group}
          value={groupId}
          onChange={(event) => setGroupId(event.target.value)}
          hint={openGroups.length === 0 ? labels.noGroupFound : undefined}
        >
          <option value="">{labels.groupLater}</option>
          {openGroups.map((g) => (
            <option key={g.id} value={g.id}>
              {[g.name, g.level, g.coachName, g.schedule].filter(Boolean).join(" · ")}
            </option>
          ))}
        </Select>
        <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-cyan-500"
            checked={solidOnly}
            onChange={(event) => {
              setSolidOnly(event.target.checked);
              setGroupId("");
            }}
          />
          {labels.solidOnly}
        </label>

        <Textarea name="coachMessage" label={labels.coachNote} rows={2} />

        <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-cyan-500"
            checked={issueCard}
            onChange={(event) => setIssueCard(event.target.checked)}
          />
          {labels.issueCard}
        </label>
        {issueCard && <Input name="cardCode" label={labels.cardCode} />}
      </form>
    </ModalShell>
  );
}
