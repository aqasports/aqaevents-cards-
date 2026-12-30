import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useRouter } from "expo-router";
import Constants from "expo-constants";
import { coachApiClient, errorText } from "../../src/api/client";
import {
  AqaButton,
  AqaRow,
  AqaScreen,
  AqaSection,
  AqaTag,
  ForwardIcon,
  Icon,
  LanguageSwitch,
  Txt,
} from "../../src/components/AqaUi";
import { AqaTabHeader } from "../../src/components/TabHeader";
import { ask, Avatar, toast } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

function Toggle({
  title,
  sub,
  value,
  onChange,
  disabled = false,
}: {
  title: string;
  sub?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <AqaRow>
      <View style={styles.flex}>
        <Txt v="strong" color={disabled ? C.textMuted : C.text}>
          {title}
        </Txt>
        {sub ? (
          <Txt v="meta" color={C.textMuted}>
            {sub}
          </Txt>
        ) : null}
      </View>
      <Switch
        value={value}
        accessibilityLabel={title}
        disabled={disabled}
        onValueChange={onChange}
        thumbColor={C.text}
        trackColor={{ true: C.primary, false: C.borderStrong }}
      />
    </AqaRow>
  );
}

function CheckRow({ title, sub, checked, onPress }: { title: string; sub?: string; checked: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      android_ripple={{ color: C.rippleLight }}
      accessibilityRole="checkbox"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
      accessibilityState={{ checked }}
      style={({ pressed }) => [styles.check, pressed && { opacity: 0.7 }]}
    >
      <Icon name={checked ? "checkbox" : "square-outline"} size={AqaTokens.icon.lg} color={checked ? C.primary : C.textMuted} />
      <Txt v="strong" style={styles.flex}>
        {title}
      </Txt>
      {sub ? (
        <Txt v="meta" color={C.textMuted}>
          {sub}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** Head coach: which coaches' groups the tabs list. */
function GroupScopeSection() {
  const { user, bootstrap, groupScope, chooseGroups, t } = useCoachStore();
  if (!user || !bootstrap) return null;
  const count = (coachId: string) => bootstrap.groups.filter((g) => g.coachIds?.includes(coachId)).length;
  const label = (n: number) => (n === 1 ? t("scope.count_one") : t("scope.count", { count: n }));
  const others = bootstrap.allCoaches.filter(
    (c) => c.id !== user.coachId && (count(c.id) > 0 || groupScope?.includes(c.id))
  );
  return (
    <>
      <AqaSection title={t("scope.title")}>
        <Txt v="meta" color={C.textMuted}>
          {t("scope.hint")}
        </Txt>
      </AqaSection>
      <CheckRow
        title={t("scope.all")}
        sub={label(bootstrap.groups.length)}
        checked={!groupScope}
        onPress={() => void chooseGroups(null)}
      />
      {[{ id: user.coachId, name: t("scope.mine") }, ...others].map((c) => (
        <CheckRow
          key={c.id}
          title={c.name}
          sub={label(count(c.id))}
          checked={Boolean(groupScope?.includes(c.id))}
          onPress={() => void chooseGroups(c.id)}
        />
      ))}
    </>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const {
    user,
    notifySettings,
    biometricEnabled,
    localRemindersEnabled,
    outboxItems,
    rejectedItems,
    t,
    setBiometricEnabled,
    setLocalRemindersEnabled,
    updateNotifySettings,
    sendTestLocalNotification,
    flushOfflineOutbox,
    clearRejectedQueue,
    signOut,
    bootstrap,
    setMyPhoto,
  } = useCoachStore();
  const [removingPhoto, setRemovingPhoto] = useState(false);

  const removePhoto = async () => {
    if (!(await ask({ title: t("photo.remove_title"), body: t("photo.remove_body"), confirm: t("photo.remove"), danger: true }))) return;
    setRemovingPhoto(true);
    try {
      await setMyPhoto(await coachApiClient.setPhoto(null));
    } catch (err) {
      toast(errorText(err, t), "bad");
    } finally {
      setRemovingPhoto(false);
    }
  };

  const confirmLogout = async () => {
    const pendingCount = outboxItems.length;
    const message =
      pendingCount > 0
        ? t("profile.logout_pending_warning", { count: pendingCount })
        : t("profile.logout_confirm");

    if (!(await ask({ title: t("auth.logout"), body: message, confirm: t("auth.logout"), danger: true }))) return;
    await signOut();
    router.replace("/login");
  };

  const synced = outboxItems.length === 0 && rejectedItems.length === 0;
  const muted = !notifySettings.isAuthorized;

  return (
    <AqaScreen>
      <AqaTabHeader title={t("nav.profile")} />
      <ScrollView contentContainerStyle={{ paddingBottom: AqaTokens.spacing.xl }}>
        <View style={styles.identity}>
          <View style={styles.photo}>
            <Avatar name={user?.name ?? ""} photoUrl={user?.photoUrl} size={88} />
            {bootstrap?.mediaReady ? (
              <View style={styles.photoActions}>
                <AqaButton
                  compact
                  kind="secondary"
                  icon="camera-outline"
                  label={t(user?.photoUrl ? "photo.change" : "photo.add")}
                  disabled={removingPhoto}
                  onPress={() => router.push("/photo")}
                />
                {user?.photoUrl ? (
                  <AqaButton compact kind="danger" label={t("photo.remove")} loading={removingPhoto} onPress={() => void removePhoto()} />
                ) : null}
              </View>
            ) : (
              <Txt v="meta" color={C.textMuted} style={styles.flex}>
                {t("media.not_ready")}
              </Txt>
            )}
          </View>
          <Txt v="screen" style={{ textTransform: "none" }}>
            {user?.name || "Coach AQA"}
          </Txt>
          <AqaTag label={user?.roleDisplay || "Coach"} tone="primary" />
          <Txt color={C.textMuted}>{user?.email || ""}</Txt>
          <Txt v="meta" color={C.textMuted}>
            {user?.phone ? `${t("profile.phone")} ${user.phone} · ` : ""}
            {t("profile.coach_id")} {user?.coachId || "--"}
          </Txt>
        </View>

        <AqaRow style={styles.topLine}>
          <Txt v="strong" style={styles.flex}>
            {t("common.language")}
          </Txt>
          <LanguageSwitch />
        </AqaRow>
        {user && !user.isAssistant ? (
          <AqaRow
            onPress={() => router.push("/posts")}
            accessibilityLabel={t("posts.title")}
          >
            <Txt v="strong" style={styles.flex}>
              {t("posts.title")}
            </Txt>
            <ForwardIcon />
          </AqaRow>
        ) : null}
        <AqaRow
          onPress={() => router.push("/teaching-support")}
          accessibilityLabel={t("profile.support_title")}
          accessibilityHint={t("profile.support_sub")}
        >
          <View style={styles.flex}>
            <Txt v="strong">{t("profile.support_title")}</Txt>
            <Txt v="meta" color={C.textMuted}>
              {t("profile.support_sub")}
            </Txt>
          </View>
          <ForwardIcon />
        </AqaRow>

        {user?.isHeadCoach ? <GroupScopeSection /> : null}

        <AqaSection title={t("profile.outbox_title")}>
          <View style={styles.line}>
            <Icon name={synced ? "checkmark-circle" : "cloud-offline-outline"} color={synced ? C.success : C.warning} />
            <Txt style={styles.flex}>
              {synced
                ? t("common.synced")
                : `${t("common.pending_sync", { count: outboxItems.length })} · ${t("common.rejected_sync", {
                    count: rejectedItems.length,
                  })}`}
            </Txt>
          </View>
          {outboxItems.length > 0 ? (
            <AqaButton label={t("profile.flush_outbox")} icon="cloud-upload-outline" onPress={() => void flushOfflineOutbox()} />
          ) : null}
          {rejectedItems.map((rej) => (
            <View key={rej.id} style={styles.rejected}>
              <Txt v="strong" color={C.danger}>
                {rej.lastError || t("common.error")}
              </Txt>
              <Txt v="meta" color={C.textMuted}>
                {t(`outbox.${rej.type}`)}
              </Txt>
            </View>
          ))}
          {rejectedItems.length > 0 ? (
            <AqaButton label={t("profile.clear_rejected")} kind="secondary" onPress={() => void clearRejectedQueue()} />
          ) : null}
        </AqaSection>

        <AqaSection title={t("notif.settings_title")} />
        <Toggle
          title={t("notif.allow_title")}
          sub={t("notif.allow_sub")}
          value={notifySettings.isAuthorized}
          onChange={(v) => void updateNotifySettings({ isAuthorized: v })}
        />
        <Toggle
          title={t("notif.new_client_toggle_title")}
          sub={t("notif.new_client_toggle_sub")}
          value={notifySettings.notifyNewClient}
          disabled={muted}
          onChange={(v) => void updateNotifySettings({ notifyNewClient: v })}
        />
        <Toggle
          title={t("notif.movement_toggle_title")}
          sub={t("notif.movement_toggle_sub")}
          value={notifySettings.notifyGroupMovement}
          disabled={muted}
          onChange={(v) => void updateNotifySettings({ notifyGroupMovement: v })}
        />
        <Toggle
          title={t("notif.replacement_toggle_title")}
          sub={t("notif.replacement_toggle_sub")}
          value={notifySettings.notifyReplacements}
          disabled={muted}
          onChange={(v) => void updateNotifySettings({ notifyReplacements: v })}
        />
        <Toggle
          title={t("profile.local_reminders")}
          sub={t("notif.reminder_toggle_sub")}
          value={localRemindersEnabled}
          onChange={(v) => {
            void setLocalRemindersEnabled(v);
            void updateNotifySettings({ notifySessionReminder: v });
          }}
        />
        <Toggle title={t("profile.biometric_lock")} value={biometricEnabled} onChange={(v) => void setBiometricEnabled(v)} />

        <View style={styles.footer}>
          <AqaButton label={t("profile.test_notification")} kind="secondary" onPress={() => void sendTestLocalNotification()} />
          <AqaButton label={t("auth.logout")} icon="log-out-outline" kind="danger" onPress={() => void confirmLogout()} />
          <Txt v="meta" color={C.textMuted} style={{ textAlign: "center" }}>
            {t("app.title")} {Constants.expoConfig?.version ?? "--"}
          </Txt>
        </View>
      </ScrollView>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  check: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: 56,
    paddingHorizontal: AqaTokens.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  identity: { gap: 4, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 20 },
  photo: { flexDirection: "row", alignItems: "center", gap: AqaTokens.spacing.md, marginBottom: AqaTokens.spacing.xs },
  photoActions: { flexDirection: "row", flexWrap: "wrap", flexShrink: 1, gap: AqaTokens.spacing.xs },
  topLine: { borderTopWidth: 1, borderTopColor: C.border },
  rejected: { backgroundColor: C.dangerSoft, borderRadius: AqaTokens.radii.sm, padding: 12 },
  footer: { gap: 12, padding: 16, paddingTop: 24 },
});
