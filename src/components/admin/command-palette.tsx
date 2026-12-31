"use client";

import React, { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n";
import { MENU_LABELS } from "@/components/admin/menu/menu-labels";
import { ICONS, NAV_GROUPS, navLabel } from "@/components/admin/menu/nav-items";
import { SWIM_SECTIONS } from "@/components/admin/menu/swim-sections";
import { swimmerSearch } from "@/components/admin/menu/admin-shared";
import { playSensorySound, isSensorySoundEnabled, setSensorySoundEnabled, triggerHaptic } from "@/lib/sensory";

type CommandItem = {
  id: string;
  label: string;
  category: string;
  action: () => void;
  icon: React.ReactNode;
};

export function CommandPalette({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { t, locale } = useTranslations("nav");
  const labels = MENU_LABELS[locale];
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [soundActive, setSoundActive] = useState(true);

  useEffect(() => {
    setSoundActive(isSensorySoundEnabled());
  }, [isOpen]);

  const toggleSoundPref = () => {
    const next = !soundActive;
    setSensorySoundEnabled(next);
    setSoundActive(next);
    playSensorySound(next ? "success" : "tap");
    triggerHaptic("light");
    onClose();
  };

  const go = (href: string) => () => {
    router.push(href);
    onClose();
  };

  const commands: CommandItem[] = [
    ...SWIM_SECTIONS.flatMap((section) =>
      section.screens.map((screen) => ({
        id: `swim-${screen.key}`,
        label: labels[`screen_${screen.key}`],
        category: `${t("swim")} · ${labels[`section_${section.key}`]}`,
        action: go(screen.href),
        icon: ICONS.academy,
      }))
    ),
    { id: "academy", label: t("academyOverview"), category: t("filiereAcademy"), action: go("/admin/academy"), icon: ICONS.hub },
    { id: "new-client", label: labels.newClient, category: t("filiereEvents"), action: go("/admin/clients/new"), icon: ICONS.leads },
    ...NAV_GROUPS.filter((group) => group.filiere !== "academy").flatMap((group) =>
      group.items.map((item) => ({
        id: item.key,
        label: navLabel(item, locale, t),
        category: t(group.groupKey),
        action: go(item.href),
        icon: item.icon,
      }))
    ),
    {
      id: "sound",
      label: soundActive ? labels.soundOff : labels.soundOn,
      category: t("groupErpSystem"),
      action: toggleSoundPref,
      icon: ICONS.settings,
    },
  ];

  const words = query.trim();
  const filteredCommands = commands.filter((cmd) =>
    `${cmd.label} ${cmd.category}`.toLowerCase().includes(words.toLowerCase())
  );
  if (words) {
    filteredCommands.push({
      id: "find-swimmer",
      label: labels.paletteSwimmer.replace("{q}", () => words),
      category: t("swim"),
      action: () => {
        swimmerSearch.set(words);
        router.push("/admin/swim");
        onClose();
      },
      icon: ICONS.users,
    });
  }

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setSelectedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % (filteredCommands.length || 1));
      playSensorySound("tap");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredCommands.length) % (filteredCommands.length || 1));
      playSensorySound("tap");
    } else if (e.key === "Enter" && filteredCommands.length > 0) {
      e.preventDefault();
      playSensorySound("click");
      filteredCommands[selectedIndex]?.action();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-black/70 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-[0_0_40px_rgba(0,242,255,0.15)] overflow-hidden animate-slide-up sm:animate-fade-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Header */}
        <div className="flex items-center px-4 py-3.5 border-b border-[var(--border)] bg-[var(--surface-2)]/30 gap-3">
          <svg className="h-5 w-5 text-cyan-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={labels.paletteHint}
            aria-label={labels.paletteHint}
            className="flex-1 bg-transparent text-sm text-[var(--foreground)] placeholder-[var(--muted-light)] outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono text-[var(--muted)] bg-[var(--surface-2)] border border-[var(--border)]">
            ESC
          </kbd>
        </div>

        {/* Command List */}
        <div className="max-h-80 overflow-y-auto p-2 space-y-1 scrollbar-thin">
          {filteredCommands.map((cmd, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={cmd.id}
                  onClick={() => {
                    playSensorySound("click");
                    cmd.action();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-xs cursor-pointer transition-all duration-150 ${
                    isSelected
                      ? "bg-[var(--primary-light)] text-white border border-[var(--primary)]/40 shadow-[0_0_12px_rgba(14,165,233,0.2)]"
                      : "text-[var(--foreground)] hover:bg-[var(--surface-2)] border border-transparent"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex items-center justify-center h-7 w-7 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]">
                      {cmd.icon}
                    </div>
                    <span className="font-medium truncate">{cmd.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] uppercase font-semibold text-[var(--muted)] px-2 py-0.5 rounded-full bg-[var(--surface-2)]">
                      {cmd.category}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>

        {/* Footer info bar */}
        <div className="flex items-center justify-between px-4 py-2 text-[10px] text-[var(--muted)] border-t border-[var(--border)] bg-[var(--surface-2)]/20">
          <div className="flex items-center gap-3">
            <span>{labels.paletteMove}</span>
            <span>{labels.paletteOpen}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
