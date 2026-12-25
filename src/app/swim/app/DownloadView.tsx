"use client";

import { useTranslations } from "@/lib/i18n";

export default function DownloadView({ download }: { download: { url: string; version: string | null } | null }) {
  const { t, locale, setLocale, dir } = useTranslations("membersApp");

  return (
    <div dir={dir} className="min-h-screen bg-[#030712] text-slate-100 flex flex-col items-center px-4 py-5 font-sans">
      <header className="w-full max-w-md flex items-center justify-between gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/aqa-logo.png" alt="AQA Sports" className="h-10 w-auto" />
        <div className="flex gap-1 rounded-xl border border-white/10 bg-slate-950 p-1">
          {(["fr", "ar", "en"] as const).map((lng) => (
            <button
              key={lng}
              type="button"
              onClick={() => setLocale(lng)}
              aria-pressed={locale === lng}
              className={`min-h-11 min-w-11 rounded-lg px-2 text-xs font-bold uppercase ${
                locale === lng ? "bg-cyan-400 text-slate-950" : "text-slate-300 hover:text-white"
              }`}
            >
              {lng}
            </button>
          ))}
        </div>
      </header>

      <main className="w-full max-w-md py-8 space-y-6">
        <div>
          <h1 className="text-3xl font-black text-white">AQA Members</h1>
          <p className="mt-2 text-sm leading-6 text-slate-300">{t("intro")}</p>
        </div>

        {download ? (
          <>
            <a
              href={download.url}
              className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-cyan-400 px-4 text-base font-black text-slate-950 hover:bg-cyan-300"
            >
              {t("download")}
            </a>
            {download.version ? (
              <p className="text-center text-xs text-slate-400">{t("version", { version: download.version })}</p>
            ) : null}
            <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <h2 className="text-sm font-black text-white">{t("stepsTitle")}</h2>
              <ol className="mt-3 list-decimal space-y-2 ps-5 text-sm leading-6 text-slate-300">
                <li>{t("step1")}</li>
                <li>{t("step2")}</li>
                <li>{t("step3")}</li>
              </ol>
            </section>
          </>
        ) : (
          <p role="status" className="rounded-2xl border border-amber-400/40 bg-amber-950/40 p-4 text-sm leading-6 text-amber-200">
            {t("notYet")}
          </p>
        )}

        <p className="text-xs leading-5 text-slate-400">{t("iphone")}</p>
      </main>
    </div>
  );
}
