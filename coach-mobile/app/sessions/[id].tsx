import React, { useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { coachApiClient, errorText } from "../../src/api/client";
import {
  AqaBadgePicker,
  AqaBottomBar,
  AqaButton,
  AqaChips,
  AqaEmpty,
  AqaField,
  AqaHonorPicker,
  AqaIconButton,
  AqaLoadError,
  AqaLoading,
  AqaNotice,
  AqaRow,
  AqaScreen,
  AqaScreenHeader,
  AqaSection,
  AqaSegmented,
  AqaSheet,
  AqaStats,
  AqaStrokeEditor,
  AqaTag,
  ForwardIcon,
  Icon,
  Txt,
} from "../../src/components/AqaUi";
import type {
  AttendanceMethod,
  AttendanceStatus,
  HonorBadgeType,
  StrokeBarKey,
  StrokeBars,
} from "../../src/contract";
import { formatChatStamp, formatDay, formatTimeRange } from "../../src/i18n/format";
import { ask, tell, toast } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";
import {
  canHaveVolume,
  changedBars,
  findScannedSwimmer,
  hasEvaluationChange,
  serverMessageKey,
} from "../../src/contract/rules";

const T = AqaTokens;
// The camera reports the same card many times per second; ignore repeats inside this window.
const QR_REPEAT_IGNORE_MS = 2500;
const DAY_MS = 24 * 60 * 60 * 1000;

interface SwimmerSessionState {
  memberId: string;
  swimId: string;
  name: string;
  cardCode?: string | null;
  publicToken?: string | null;
  level?: string | null;
  status: AttendanceStatus;
  method: AttendanceMethod;
  isGuest: boolean;
  isNewClient: boolean;
  bars: StrokeBars;
  lastTouchedBar: StrokeBarKey;
  storedTotalDistanceMeters: number;
  sessionVolumeMeters: string;
  observation: string;
  record50m: string;
  recordApnea: string;
  recordsUnlocked: boolean;
  weightKg: string;
  heightCm: string;
  badgeKey: string | null;
  badgeLabel: string | null;
  honorRequestType: HonorBadgeType | null;
  wordFromCoach: string;
}

export default function SessionAttendanceAndQuickLoggerScreen() {
  const { id, qr } = useLocalSearchParams<{ id: string; qr?: string }>();
  const router = useRouter();
  const { t, isRtl, locale, refreshWorkspace, bootstrap } = useCoachStore();
  // This screen stays open under the swimmer's file: the camera must not keep running there.
  const isFocused = useIsFocused();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const lastQrScanRef = useRef<{ code: string; at: number } | null>(null);
  // Rows as first loaded, so that only what the coach changed becomes an evaluation.
  const loadedRef = useRef(new Map<string, SwimmerSessionState>());
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  // The server refuses attendance before half of the session: nothing can be marked until then.
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const isViewOnly = readOnly || locked;
  const [sessionMeta, setSessionMeta] = useState<{
    groupName: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    pool: string;
  }>({
    groupName: "Seance AQA",
    sessionDate: "",
    startTime: "",
    endTime: "",
    pool: "Piscine AQA",
  });

  // 0 = Step 1 Presences, 1 = Step 2 Evaluation (0-200%), 2 = Step 3 Bilan & Closure
  const [activeStep, setActiveStep] = useState<number>(0);
  const [selectedBilanMemberId, setSelectedBilanMemberId] = useState<string | null>(
    null
  );

  const [rows, setRows] = useState<SwimmerSessionState[]>([]);
  const [clubSwimmers, setClubSwimmers] = useState<
    Array<{ id: string; fullName: string; level?: string }>
  >([]);

  // Guest Modal
  const [guestModalOpen, setGuestModalOpen] = useState(false);
  const [guestNameInput, setGuestNameInput] = useState("");
  const [selectedClubSwimmerId, setSelectedClubSwimmerId] = useState<string | null>(
    null
  );

  // QR Scanner
  const [qrScannerActive, setQrScannerActive] = useState(qr === "1");
  const [qrBanner, setQrBanner] = useState<string | null>(null);
  const [qrBannerOk, setQrBannerOk] = useState(true);

  // Honor Lock Status
  const [monthHonorLocked, setMonthHonorLocked] = useState(false);
  const [monthHonorWinner, setMonthHonorWinner] = useState<string | null>(null);
  const [yearHonorLocked, setYearHonorLocked] = useState(false);
  const [yearHonorWinner, setYearHonorWinner] = useState<string | null>(null);

  // Session Rating & Summary
  const [rating, setRating] = useState(5);
  const [focus, setFocus] = useState("Technique de Nage");
  const [discipline, setDiscipline] = useState(5);
  const [summary, setSummary] = useState("");

  useEffect(() => {
    if (!locked || !opensAt) return;
    const wait = new Date(opensAt).getTime() - Date.now();
    // Longer waits overflow the timer, and nobody keeps this screen open for a day.
    if (wait > DAY_MS) return;
    const timer = setTimeout(() => setLocked(false), wait);
    return () => clearTimeout(timer);
  }, [locked, opensAt]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        setLoading(true);
        setLoadError(false);
        const detail = await coachApiClient.getSessionDetail(id);
        const sessObj =
          detail.session && typeof detail.session === "object"
            ? (detail.session as Record<string, unknown>)
            : {};
        setSessionMeta({
          groupName: String(sessObj.groupName || "Seance AQA"),
          sessionDate: String(sessObj.sessionDate || "").slice(0, 10),
          startTime: String(sessObj.startTime || "18:00"),
          endTime: String(sessObj.endTime || "19:00"),
          pool: String(sessObj.pool || sessObj.location || "Piscine AQA"),
        });
        setReadOnly(Boolean(detail.isViewOnly));
        const opens = typeof sessObj.attendanceOpensAt === "string" ? sessObj.attendanceOpensAt : null;
        setOpensAt(opens);
        setLocked(opens !== null && Date.now() < new Date(opens).getTime());

        const rawClub = Array.isArray(detail.clubSwimmers)
          ? (detail.clubSwimmers as Array<Record<string, unknown>>)
          : [];
        setClubSwimmers(
          rawClub.map((c) => ({
            id: String(c.id || ""),
            fullName: String(c.fullName || c.name || "Nageur"),
            level: typeof c.level === "string" ? c.level : undefined,
          }))
        );

        const rawMembers = Array.isArray(detail.groupMembers)
          ? (detail.groupMembers as Array<Record<string, unknown>>)
          : Array.isArray(detail.members)
          ? (detail.members as Array<Record<string, unknown>>)
          : [];

        const rawAtt = Array.isArray(detail.attendance)
          ? (detail.attendance as Array<Record<string, unknown>>)
          : [];
        const attByMember = new Map<string, Record<string, unknown>>();
        for (const a of rawAtt) {
          const mid = String(a.memberId || "");
          if (mid) attByMember.set(mid, a);
        }

        const parsedRows: SwimmerSessionState[] = rawMembers.map((m) => {
          const mid = String(m.id || m.memberId || "");
          const existingAtt = attByMember.get(mid);
          const rawStatus = String(
            existingAtt?.status ?? m.status ?? "present"
          ).toLowerCase();
          const rawBars =
            m.bars && typeof m.bars === "object"
              ? (m.bars as Record<string, unknown>)
              : {};
          const bars: StrokeBars = {
            basics: Number(rawBars.basics ?? 0) || 0,
            crawl: Number(rawBars.crawl ?? 0) || 0,
            backstroke: Number(rawBars.backstroke ?? 0) || 0,
            breaststroke: Number(rawBars.breaststroke ?? 0) || 0,
            butterfly: Number(rawBars.butterfly ?? 0) || 0,
          };
          const ltRaw = String(m.lastTouchedBar || "basics");
          const lastTouchedBar: StrokeBarKey =
            ltRaw === "crawl" ||
            ltRaw === "backstroke" ||
            ltRaw === "breaststroke" ||
            ltRaw === "butterfly"
              ? ltRaw
              : "basics";

          return {
            memberId: mid,
            swimId: String(m.swimId || ""),
            name: String(m.fullName || m.name || "Nageur"),
            cardCode: typeof m.cardCode === "string" ? m.cardCode : null,
            publicToken: typeof m.publicToken === "string" ? m.publicToken : null,
            level:
              typeof m.badgeLabel === "string"
                ? m.badgeLabel
                : typeof m.level === "string"
                ? m.level
                : null,
            status: rawStatus === "absent" ? "absent" : "present",
            method: existingAtt?.method === "qr" ? "qr" : "manual",
            isGuest: Boolean(m.isGuest),
            isNewClient: Boolean(m.isNewClient),
            bars,
            lastTouchedBar,
            storedTotalDistanceMeters: Number(m.totalDistanceMeters ?? 0) || 0,
            sessionVolumeMeters: "",
            observation: "",
            record50m: m.record50m != null ? String(m.record50m) : "",
            recordApnea: m.recordApnea != null ? String(m.recordApnea) : "",
            recordsUnlocked: false,
            weightKg: m.weightKg != null ? String(m.weightKg) : "",
            heightCm: m.heightCm != null ? String(m.heightCm) : "",
            badgeKey: typeof m.badgeKey === "string" ? m.badgeKey : null,
            badgeLabel: typeof m.badgeLabel === "string" ? m.badgeLabel : null,
            honorRequestType: null,
            wordFromCoach:
              typeof m.wordFromCoach === "string" ? m.wordFromCoach : "",
          };
        });

        setRows(parsedRows);
        loadedRef.current = new Map(parsedRows.map((r) => [r.memberId, r]));
        const firstPresent = parsedRows.find((r) => r.status === "present");
        setSelectedBilanMemberId(
          firstPresent?.memberId ?? parsedRows[0]?.memberId ?? null
        );

        const lockStatus =
          detail.honorLockStatus && typeof detail.honorLockStatus === "object"
            ? (detail.honorLockStatus as Record<string, unknown>)
            : null;
        if (lockStatus) {
          setMonthHonorLocked(Boolean(lockStatus.swimmerOfTheMonthLocked));
          const mw = lockStatus.swimmerOfTheMonthWinner as
            | Record<string, unknown>
            | undefined;
          setMonthHonorWinner(
            mw && typeof mw.memberName === "string" ? mw.memberName : null
          );
          setYearHonorLocked(Boolean(lockStatus.swimmerOfTheYearLocked));
          const yw = lockStatus.swimmerOfTheYearWinner as
            | Record<string, unknown>
            | undefined;
          setYearHonorWinner(
            yw && typeof yw.memberName === "string" ? yw.memberName : null
          );
        }

        const existingRating =
          (detail.sessionRating as Record<string, unknown> | undefined) ??
          (sessObj.sessionRating as Record<string, unknown> | undefined);
        if (existingRating) {
          setRating(Number(existingRating.rating ?? 5) || 5);
          if (typeof existingRating.focus === "string") {
            setFocus(existingRating.focus);
          }
          setDiscipline(Number(existingRating.discipline ?? 5) || 5);
          if (typeof existingRating.summary === "string") {
            setSummary(existingRating.summary);
          }
        }
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [id, reloadKey]);

  const updateRow = (
    memberId: string,
    updater: (prev: SwimmerSessionState) => SwimmerSessionState
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.memberId === memberId ? updater(r) : r))
    );
  };

  const setStatus = (memberId: string, status: AttendanceStatus) => {
    if (isViewOnly) return;
    updateRow(memberId, (r) =>
      r.status === status ? r : { ...r, status, method: "manual" }
    );
  };

  const markAllPresent = () => {
    if (isViewOnly) return;
    setRows((prev) => prev.map((r) => ({ ...r, status: "present" })));
  };

  const handleQrScanned = ({ data }: { data: string }) => {
    const code = data.trim().toLowerCase();
    const now = Date.now();
    const last = lastQrScanRef.current;
    if (last && last.code === code && now - last.at < QR_REPEAT_IGNORE_MS) return;
    lastQrScanRef.current = { code, at: now };
    const matched = findScannedSwimmer(rows, data);
    if (matched) {
      updateRow(matched.memberId, (r) => ({
        ...r,
        status: "present",
        method: "qr",
      }));
      setQrBanner(t("attendance.qr_matched", { name: matched.name }));
      setQrBannerOk(true);
    } else {
      setQrBanner(t("attendance.qr_unmatched"));
      setQrBannerOk(false);
    }
  };

  const handleAddGuest = () => {
    if (selectedClubSwimmerId) {
      const found = clubSwimmers.find((c) => c.id === selectedClubSwimmerId);
      if (found && !rows.some((r) => r.memberId === found.id)) {
        const added: SwimmerSessionState = {
          memberId: found.id,
          swimId: "",
          name: found.fullName,
          level: found.level || "Club",
          status: "present",
          method: "manual",
          isGuest: true,
          isNewClient: false,
          bars: {
            basics: 0,
            crawl: 0,
            backstroke: 0,
            breaststroke: 0,
            butterfly: 0,
          },
          lastTouchedBar: "basics",
          storedTotalDistanceMeters: 0,
          sessionVolumeMeters: "",
          observation: "",
          record50m: "",
          recordApnea: "",
          recordsUnlocked: false,
          weightKg: "",
          heightCm: "",
          badgeKey: null,
          badgeLabel: null,
          honorRequestType: null,
          wordFromCoach: "",
        };
        loadedRef.current.set(added.memberId, added);
        setRows((prev) => [...prev, added]);
      }
      setSelectedClubSwimmerId(null);
      setGuestModalOpen(false);
      return;
    }

    const name = guestNameInput.trim();
    if (!name) return;
    setRows((prev) => [
      ...prev,
      {
        memberId: `guest-${Date.now()}`,
        swimId: "",
        name,
        level: "Invite",
        status: "present",
        method: "manual",
        isGuest: true,
        isNewClient: false,
        bars: {
          basics: 0,
          crawl: 0,
          backstroke: 0,
          breaststroke: 0,
          butterfly: 0,
        },
        lastTouchedBar: "basics",
        storedTotalDistanceMeters: 0,
        sessionVolumeMeters: "",
        observation: "",
        record50m: "",
        recordApnea: "",
        recordsUnlocked: false,
        weightKg: "",
        heightCm: "",
        badgeKey: null,
        badgeLabel: null,
        honorRequestType: null,
        wordFromCoach: "",
      },
    ]);
    setGuestNameInput("");
    setGuestModalOpen(false);
  };

  // Closing a session is final on the server, so confirm with the counts first.
  const confirmCloseSession = async () => {
    if (!id || saving || isViewOnly) return;
    if (rows.length === 0) {
      void tell(t("common.error"), t("errors.empty_attendance"));
      return;
    }
    const present = rows.filter((r) => r.status === "present").length;
    const yes = await ask({
      title: t("attendance.confirm_close_title"),
      body: t("attendance.confirm_close_body", { present, absent: rows.length - present }),
      confirm: t("attendance.close_and_save"),
    });
    if (yes) await handleSaveSession();
  };

  const handleSaveSession = async () => {
    if (!id || saving || isViewOnly) return;
    setSaving(true);
    try {
      const presentRealSwimmers = rows.filter(
        (r) => {
          if (r.status !== "present" || r.memberId.startsWith("guest-")) return false;
          const loaded = loadedRef.current.get(r.memberId);
          return !loaded || hasEvaluationChange(r, loaded);
        }
      );

      const quickEvolutions = presentRealSwimmers.map((r) => {
        const volNum = canHaveVolume(r.bars, r.lastTouchedBar) ? Number(r.sessionVolumeMeters) : 0;
        const loaded = loadedRef.current.get(r.memberId);
        const lastBarChanged = !loaded || r.lastTouchedBar !== loaded.lastTouchedBar;
        const r50 = Number(r.record50m);
        const rApnea = Number(r.recordApnea);
        const wKg = Number(r.weightKg);
        const hCm = Number(r.heightCm);

        return {
          memberId: r.memberId,
          bars: r.isGuest ? changedBars(r.bars, loaded?.bars) : r.bars,
          ...(!r.isGuest || lastBarChanged ? { lastTouchedBar: r.lastTouchedBar } : {}),
          ...(volNum > 0 ? { sessionVolumeMeters: volNum } : {}),
          ...(r.observation.trim() ? { observation: r.observation.trim() } : {}),
          ...(r50 > 0 ? { record50m: r50 } : {}),
          ...(rApnea > 0 ? { recordApnea: rApnea } : {}),
          ...(wKg > 0 ? { weightKg: wKg } : {}),
          ...(hCm > 0 ? { heightCm: hCm } : {}),
          ...(r.wordFromCoach.trim()
            ? { wordFromCoach: r.wordFromCoach.trim() }
            : {}),
          ...(r.badgeKey ? { badgeKey: r.badgeKey } : {}),
          ...(r.badgeLabel ? { recommendedLevel: r.badgeLabel } : {}),
          ...(r.honorRequestType
            ? { honorRequestType: r.honorRequestType }
            : {}),
        };
      });

      const res = await coachApiClient.submitAttendance(id, {
        records: rows.map((r) => ({
          memberId: r.memberId,
          status: r.status,
          method: r.method,
          isGuest: r.isGuest,
          guestName: r.isGuest ? r.name : null,
        })),
        closeSession: true,
        sessionRating: {
          rating,
          focus,
          discipline,
          summary: summary.trim() || null,
        },
        quickEvolutions,
      });

      await refreshWorkspace();
      // Something to know stays until read; plain success passes by.
      if (res.mode === "online" && res.honorRefused) {
        void tell(t("attendance.saved_online"), t("errors.honor_locked"));
      } else {
        toast(res.mode === "offline" ? t("attendance.saved_offline") : t("attendance.saved_online"));
      }
      router.back();
    } catch (err) {
      const key = serverMessageKey((err as { code?: unknown }).code);
      void tell(t("common.error"), key ? t(key) : errorText(err, t));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    const known = bootstrap?.sessions.find((s) => s.id === id);
    return (
      <AqaScreen>
        <AqaScreenHeader
          title={known?.groupName ?? t("common.loading")}
          subtitle={known && `${formatDay(known.sessionDate, locale)} · ${formatTimeRange(known.startTime, known.endTime)}`}
        />
        <AqaLoading />
      </AqaScreen>
    );
  }

  if (loadError) {
    // Never show an empty roster after a failed load: it could be closed as a held session.
    return (
      <AqaScreen>
        <AqaScreenHeader title={t("common.error")} />
        <AqaLoadError text={t("errors.load_failed")} onRetry={() => setReloadKey((k) => k + 1)} />
      </AqaScreen>
    );
  }

  const presentRows = rows.filter((r) => r.status === "present");
  const absentCount = rows.length - presentRows.length;
  const ratePct =
    rows.length > 0 ? Math.round((presentRows.length / rows.length) * 100) : 100;

  const activeBilanRow =
    presentRows.find((r) => r.memberId === selectedBilanMemberId) ??
    presentRows[0] ??
    null;

  return (
    <AqaScreen>
      <AqaScreenHeader
        title={sessionMeta.groupName}
        subtitle={[
          sessionMeta.sessionDate ? formatDay(sessionMeta.sessionDate, locale) : null,
          formatTimeRange(sessionMeta.startTime, sessionMeta.endTime),
          sessionMeta.pool,
        ]
          .filter(Boolean)
          .join(" · ")}
        rightSlot={
          !isViewOnly ? (
            <AqaIconButton
              icon="person-add-outline"
              label={t("attendance.add_guest")}
              onPress={() => setGuestModalOpen(true)}
            />
          ) : undefined
        }
      />
      {locked && opensAt ? (
        <AqaNotice icon="time-outline" tone="warning" text={t("attendance.opens_at", { time: `\u2066${formatChatStamp(opensAt)}\u2069` })} />
      ) : (
        <AqaSegmented
          labels={[t("quick_logger.step1"), t("quick_logger.step2"), t("quick_logger.step3")]}
          value={activeStep}
          onChange={setActiveStep}
        />
      )}
      {readOnly ? <AqaNotice icon="eye-outline" tone="warning" text={t("common.view_only")} /> : null}

      {/* Outside the list, so the counts stay in view while marking. */}
      {activeStep === 0 && !locked ? (
        <AqaStats
          items={[
            { value: presentRows.length, label: t("attendance.present_plural"), color: C.success },
            { value: absentCount, label: t("attendance.absent_plural"), color: absentCount > 0 ? C.danger : C.text },
            { value: `${ratePct}%`, label: t("attendance.rate") },
          ]}
        />
      ) : null}

      <ScrollView
        // A new list per step: each one opens at its top.
        key={activeStep}
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: T.spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        {activeStep === 0 ? (
          <>
            {!isViewOnly ? (
              <View style={styles.tools}>
                <AqaButton
                  label={t("attendance.mark_all_present")}
                  icon="checkmark-done"
                  kind="secondary"
                  onPress={markAllPresent}
                  style={styles.flex}
                />
                <AqaButton
                  label={qrScannerActive ? t("attendance.qr_close") : t("today.scan_qr")}
                  icon={qrScannerActive ? "close" : "qr-code-outline"}
                  kind="secondary"
                  onPress={async () => {
                    if (!qrScannerActive && !cameraPermission?.granted) {
                      await requestCameraPermission();
                    }
                    setQrScannerActive((prev) => !prev);
                  }}
                  style={styles.flex}
                />
              </View>
            ) : null}

            {qrScannerActive && !isViewOnly ? (
              cameraPermission?.granted ? (
                <View>
                  <View style={styles.camera}>
                    {isFocused ? (
                      <CameraView
                        style={StyleSheet.absoluteFill}
                        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                        onBarcodeScanned={handleQrScanned}
                      />
                    ) : null}
                  </View>
                  {/* Announced by screen readers as soon as it changes. */}
                  <View style={styles.scanResult} accessibilityLiveRegion="polite">
                    <Icon
                      name={qrBanner ? (qrBannerOk ? "checkmark-circle" : "help-circle") : "qr-code-outline"}
                      color={qrBanner ? (qrBannerOk ? C.success : C.warning) : C.textMuted}
                    />
                    <Txt
                      v="strong"
                      color={qrBanner ? (qrBannerOk ? C.success : C.warning) : C.textMuted}
                      style={styles.flex}
                    >
                      {qrBanner ?? t("attendance.qr_mode")}
                    </Txt>
                  </View>
                </View>
              ) : cameraPermission ? (
                <AqaEmpty icon="camera-outline" text={t("attendance.camera_needed")}>
                  <AqaButton
                    label={t("attendance.camera_allow")}
                    kind="secondary"
                    onPress={() =>
                      void (cameraPermission.canAskAgain ? requestCameraPermission() : Linking.openSettings())
                    }
                  />
                </AqaEmpty>
              ) : null
            ) : null}

            {/* The two boxes are the only way to change a status, so a stray tap while scrolling
                never flips a swimmer. The name opens the swimmer's file. */}
            {rows.map((row) => {
              const isPresent = row.status === "present";
              const isUnknownGuest = row.memberId.startsWith("guest-");
              const identity = (
                <>
                  <Txt v="name" color={isPresent || locked ? C.text : C.textMuted}>
                    {row.name}
                  </Txt>
                  <View style={styles.tags}>
                    {!isUnknownGuest ? (
                      <>
                        <Txt v="meta" color={C.textMuted}>
                          {t("attendance.open_profile")}
                        </Txt>
                        <ForwardIcon size={14} />
                      </>
                    ) : null}
                    {row.isNewClient ? <AqaTag label={t("common.new")} tone="primary" /> : null}
                    {row.isGuest ? <AqaTag label={t("attendance.guest_badge")} /> : null}
                    {row.method === "qr" ? <AqaTag label="QR" /> : null}
                  </View>
                </>
              );
              return (
                <AqaRow key={row.memberId} style={styles.attendanceRow}>
                  {isUnknownGuest ? (
                    <View style={styles.identity}>{identity}</View>
                  ) : (
                    <Pressable
                      onPress={() => router.push(`/members/${row.memberId}`)}
                      accessibilityRole="link"
                      accessibilityLabel={`${t("attendance.open_profile")}: ${row.name}`}
                      style={({ pressed }) => [styles.identity, pressed && { opacity: 0.7 }]}
                    >
                      {identity}
                    </Pressable>
                  )}
                  {locked ? null : (
                  <View style={[styles.marks, isViewOnly && { opacity: 0.5 }]} accessibilityRole="radiogroup" accessibilityLabel={row.name}>
                    {(["present", "absent"] as const).map((option) => {
                      const selected = row.status === option;
                      const fill = option === "present" ? C.success : C.danger;
                      return (
                        <Pressable
                          key={option}
                          disabled={isViewOnly}
                          onPress={() => setStatus(row.memberId, option)}
                          accessibilityRole="radio"
                          accessibilityLabel={`${row.name}: ${t(`attendance.${option}`)}`}
                          accessibilityState={{ checked: selected, disabled: isViewOnly }}
                          style={({ pressed }) => [
                            styles.mark,
                            selected && { backgroundColor: fill, borderColor: fill },
                            pressed && { opacity: 0.7 },
                          ]}
                        >
                          <Icon
                            name={option === "present" ? "checkmark" : "close"}
                            size={T.icon.lg}
                            color={selected ? C.onPrimary : C.textMuted}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                  )}
                </AqaRow>
              );
            })}
            {rows.length === 0 ? <AqaEmpty icon="people-outline" text={t("groups.empty_roster")} /> : null}
          </>
        ) : null}

        {activeStep === 1 ? (
          <>
            {presentRows.map((row) => (
              <View key={row.memberId} style={styles.evaluation}>
                <View style={styles.tags}>
                  <Txt v="name" accessibilityRole="header" style={{ flexShrink: 1 }}>
                    {row.name}
                  </Txt>
                  {row.isNewClient ? <AqaTag label={t("common.new")} tone="primary" /> : null}
                </View>
                <AqaStrokeEditor
                  bars={row.bars}
                  active={row.lastTouchedBar}
                  readOnly={isViewOnly}
                  onSelect={(key) => updateRow(row.memberId, (r) => ({ ...r, lastTouchedBar: key }))}
                  onChange={(key, nextVal) =>
                    updateRow(row.memberId, (r) => ({
                      ...r,
                      lastTouchedBar: key,
                      bars: { ...r.bars, [key]: nextVal },
                    }))
                  }
                />
              </View>
            ))}
            {presentRows.length === 0 ? <AqaEmpty icon="people-outline" text={t("session.no_present")} /> : null}
          </>
        ) : null}

        {activeStep === 2 ? (
          <>
            {activeBilanRow ? (
              <>
                <AqaChips
                  label={t("session.pick_bilan_swimmer")}
                  options={presentRows.map((r) => ({ key: r.memberId, label: r.name }))}
                  value={activeBilanRow.memberId}
                  onChange={setSelectedBilanMemberId}
                />

                <AqaSection
                  title={activeBilanRow.name}
                  aside={
                    <Txt v="label" color={C.textMuted}>
                      {t("session.total_meters", {
                        meters:
                          activeBilanRow.storedTotalDistanceMeters +
                          (canHaveVolume(activeBilanRow.bars, activeBilanRow.lastTouchedBar)
                            ? Number(activeBilanRow.sessionVolumeMeters) || 0
                            : 0),
                      })}
                    </Txt>
                  }
                >
                  {!canHaveVolume(activeBilanRow.bars, activeBilanRow.lastTouchedBar) ? (
                    <View style={styles.hint}>
                      <Icon name="lock-closed-outline" />
                      <Txt color={C.textMuted} style={styles.flex}>
                        {t("suivi.volume_locked_hint")}
                      </Txt>
                    </View>
                  ) : (
                    <AqaField
                      label={t("suivi.volume_meters")}
                      value={activeBilanRow.sessionVolumeMeters}
                      editable={!isViewOnly}
                      onChangeText={(v) =>
                        updateRow(activeBilanRow.memberId, (r) => ({ ...r, sessionVolumeMeters: v }))
                      }
                      keyboardType="numeric"
                      placeholder="800"
                    />
                  )}
                  <View style={styles.fields}>
                    <AqaField
                      label={t("suivi.weight_kg")}
                      value={activeBilanRow.weightKg}
                      editable={!isViewOnly}
                      onChangeText={(v) => updateRow(activeBilanRow.memberId, (r) => ({ ...r, weightKg: v }))}
                      keyboardType="decimal-pad"
                    />
                    <AqaField
                      label={t("suivi.height_cm")}
                      value={activeBilanRow.heightCm}
                      editable={!isViewOnly}
                      onChangeText={(v) => updateRow(activeBilanRow.memberId, (r) => ({ ...r, heightCm: v }))}
                      keyboardType="decimal-pad"
                    />
                  </View>
                </AqaSection>

                <AqaSection
                  title={t("session.records_title")}
                  aside={
                    !isViewOnly ? (
                      <AqaButton
                        compact
                        kind="secondary"
                        icon={activeBilanRow.recordsUnlocked ? "lock-closed-outline" : "create-outline"}
                        label={activeBilanRow.recordsUnlocked ? t("session.records_lock") : t("session.records_edit")}
                        onPress={() =>
                          updateRow(activeBilanRow.memberId, (r) => ({ ...r, recordsUnlocked: !r.recordsUnlocked }))
                        }
                      />
                    ) : undefined
                  }
                >
                  <View style={styles.fields}>
                    <AqaField
                      label={t("session.record_50m")}
                      value={activeBilanRow.record50m}
                      editable={activeBilanRow.recordsUnlocked}
                      onChangeText={(v) => updateRow(activeBilanRow.memberId, (r) => ({ ...r, record50m: v }))}
                      keyboardType="decimal-pad"
                    />
                    <AqaField
                      label={t("session.record_apnea")}
                      value={activeBilanRow.recordApnea}
                      editable={activeBilanRow.recordsUnlocked}
                      onChangeText={(v) => updateRow(activeBilanRow.memberId, (r) => ({ ...r, recordApnea: v }))}
                      keyboardType="decimal-pad"
                    />
                  </View>
                </AqaSection>

                <AqaSection title={t("session.badge_pick_title")}>
                  <AqaBadgePicker
                    value={activeBilanRow.badgeKey}
                    onChange={(badgeKey, badgeLabel) =>
                      updateRow(activeBilanRow.memberId, (r) => ({ ...r, badgeKey, badgeLabel }))
                    }
                  />
                  <AqaHonorPicker
                    value={activeBilanRow.honorRequestType}
                    onChange={(honorRequestType) =>
                      updateRow(activeBilanRow.memberId, (r) => ({ ...r, honorRequestType }))
                    }
                    month={{ locked: monthHonorLocked, winner: monthHonorWinner }}
                    year={{ locked: yearHonorLocked, winner: yearHonorWinner }}
                  />
                </AqaSection>

                <AqaSection title={t("session.notes_title")}>
                  <AqaField
                    label={t("suivi.word_from_coach")}
                    value={activeBilanRow.wordFromCoach}
                    editable={!isViewOnly}
                    onChangeText={(v) => updateRow(activeBilanRow.memberId, (r) => ({ ...r, wordFromCoach: v }))}
                    multiline
                    placeholder={t("session.word_placeholder")}
                  />
                  <AqaField
                    label={t("suivi.observation")}
                    value={activeBilanRow.observation}
                    editable={!isViewOnly}
                    onChangeText={(v) => updateRow(activeBilanRow.memberId, (r) => ({ ...r, observation: v }))}
                    multiline
                    placeholder={t("session.observation_placeholder")}
                  />
                </AqaSection>
              </>
            ) : (
              <AqaEmpty icon="people-outline" text={t("session.no_present")} />
            )}

            {/* From here on it is about the whole session, not one swimmer. */}
            <View style={styles.wholeSession}>
              <AqaSection
                title={t("attendance.session_rating")}
                aside={
                  <Txt v="stat" accessibilityLabel={t("common.rating_out_of", { value: rating })}>
                    {rating} / 5
                  </Txt>
                }
              >
                <View style={styles.stars} accessibilityRole="radiogroup">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Pressable
                      key={star}
                      disabled={isViewOnly}
                      onPress={() => setRating(star)}
                      accessibilityRole="radio"
                      accessibilityLabel={t("common.rating_out_of", { value: star })}
                      accessibilityState={{ checked: rating === star, disabled: isViewOnly }}
                      style={({ pressed }) => [styles.star, pressed && { opacity: 0.7 }]}
                    >
                      <Icon
                        name={rating >= star ? "star" : "star-outline"}
                        size={32}
                        color={rating >= star ? C.warning : C.borderStrong}
                      />
                    </Pressable>
                  ))}
                </View>
                <AqaField
                  label={t("attendance.session_notes")}
                  value={summary}
                  editable={!isViewOnly}
                  onChangeText={setSummary}
                  multiline
                  placeholder={t("session.summary_placeholder")}
                />
              </AqaSection>
            </View>
          </>
        ) : null}
      </ScrollView>

      {!isViewOnly ? (
        <AqaBottomBar>
          {activeStep > 0 ? (
            <AqaIconButton
              icon={isRtl ? "arrow-forward" : "arrow-back"}
              label={t("common.previous_step")}
              onPress={() => setActiveStep((s) => Math.max(0, s - 1))}
            />
          ) : null}
          {activeStep < 2 ? (
            <AqaButton
              label={t("common.next")}
              kind="secondary"
              accessibilityLabel={`${t("common.next")}: ${t(
                activeStep === 0 ? "quick_logger.step2" : "quick_logger.step3"
              )}`}
              onPress={() => setActiveStep((s) => Math.min(2, s + 1))}
              style={styles.flex}
            />
          ) : null}
          <AqaButton
            label={t("attendance.close_short")}
            accessibilityLabel={t("attendance.close_and_save")}
            loading={saving}
            onPress={confirmCloseSession}
            style={styles.flex}
          />
        </AqaBottomBar>
      ) : null}

      <AqaSheet visible={guestModalOpen} onClose={() => setGuestModalOpen(false)} title={t("attendance.add_guest")}>
        {/* What is typed filters the club list; with nobody picked, it is the guest's own name. */}
        <AqaField
          label={t("attendance.guest_name")}
          value={guestNameInput}
          onChangeText={setGuestNameInput}
          autoCapitalize="words"
          textContentType="name"
          returnKeyType="done"
        />
        {clubSwimmers.length > 0 ? (
          <>
            <Txt v="label" color={C.textMuted} style={{ marginTop: T.spacing.md }}>
              {t("attendance.pick_club_swimmer")}
            </Txt>
            <ScrollView style={styles.clubList} accessibilityRole="radiogroup" keyboardShouldPersistTaps="handled">
              {clubSwimmers
                .filter((cs) => cs.fullName.toLowerCase().includes(guestNameInput.trim().toLowerCase()))
                .slice(0, 25)
                .map((cs) => {
                  const selected = selectedClubSwimmerId === cs.id;
                  return (
                    <Pressable
                      key={cs.id}
                      onPress={() => setSelectedClubSwimmerId(selected ? null : cs.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      style={({ pressed }) => [styles.clubRow, pressed && { opacity: 0.7 }]}
                    >
                      <Icon
                        name={selected ? "radio-button-on" : "radio-button-off"}
                        color={selected ? C.primary : C.textMuted}
                      />
                      <Txt v="strong" color={selected ? C.primary : C.text} style={styles.flex}>
                        {cs.fullName}
                      </Txt>
                      {cs.level ? (
                        <Txt v="meta" color={C.textMuted}>
                          {cs.level}
                        </Txt>
                      ) : null}
                    </Pressable>
                  );
                })}
            </ScrollView>
          </>
        ) : null}
        <View style={styles.sheetActions}>
          <AqaButton
            label={t("common.cancel")}
            kind="secondary"
            onPress={() => setGuestModalOpen(false)}
            style={styles.flex}
          />
          <AqaButton
            label={t("common.add")}
            disabled={!selectedClubSwimmerId && !guestNameInput.trim()}
            onPress={handleAddGuest}
            style={styles.flex}
          />
        </View>
      </AqaSheet>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tools: { flexDirection: "row", gap: T.spacing.xs, paddingHorizontal: T.spacing.md, paddingVertical: T.spacing.sm },
  camera: { height: 260, backgroundColor: C.surface, overflow: "hidden" },
  scanResult: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.xs,
    minHeight: T.touch.min,
    paddingHorizontal: T.spacing.md,
    backgroundColor: C.surface,
  },
  attendanceRow: { paddingVertical: 7 },
  identity: { flex: 1, minHeight: T.touch.min, justifyContent: "center" },
  tags: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  marks: { flexDirection: "row", gap: T.spacing.xs },
  mark: {
    width: 52,
    height: T.touch.min,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderColor: C.borderStrong,
  },
  evaluation: {
    gap: T.spacing.xs,
    paddingHorizontal: T.spacing.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  hint: { flexDirection: "row", gap: T.spacing.xs },
  fields: { flexDirection: "row", gap: T.spacing.sm },
  wholeSession: { marginTop: T.spacing.lg, borderTopWidth: 1, borderTopColor: C.borderStrong },
  stars: { flexDirection: "row", justifyContent: "space-between" },
  star: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  clubList: { maxHeight: 240, marginTop: 4 },
  clubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.sm,
    minHeight: T.touch.min,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  sheetActions: { flexDirection: "row", gap: T.spacing.xs, marginTop: T.spacing.md },
});
