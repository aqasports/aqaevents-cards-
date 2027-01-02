import React, { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenHeader,
  AqaTextField,
  Txt,
} from "../src/components/AqaUi";
import { MemberApiError } from "../src/api/client";
import { isStrongMemberPassword } from "../src/contract";
import { toast } from "../src/social";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../src/theme/tokens";

/** The client chooses the password for the next sign-ins. Opens once after the first sign-in, then from Profile. */
export default function PasswordScreen() {
  const { t, account, activeSwimmer, setPassword } = useMemberStore();
  const router = useRouter();
  const [value, setValue] = useState("");
  const [shown, setShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const save = async () => {
    if (saving) return;
    if (!isStrongMemberPassword(value)) {
      setErrorMessage(t("errors.WEAK_PASSWORD"));
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    try {
      await setPassword(value);
      toast(t("password.saved"));
      router.back();
    } catch (err) {
      setErrorMessage(t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t(account?.hasPassword ? "password.change" : "password.choose")} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <AqaDoubleBezelCard glowEffect padding={22}>
            <Txt>{t("password.intro", { number: activeSwimmer?.swimId ?? "" })}</Txt>
            <AqaTextField
              nativeID="newPassword"
              label={t("password.label")}
              value={value}
              onChangeText={setValue}
              secureTextEntry={!shown}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="go"
              onSubmitEditing={() => void save()}
              maxLength={64}
              invalid={Boolean(errorMessage)}
              style={styles.field}
            />
            <Txt v="meta" color={aqaColors.textMuted} style={styles.hint}>
              {t("password.rule")}
              {account?.hasPassword ? ` ${t("password.others_out")}` : ""}
            </Txt>
            {errorMessage ? <AqaErrorBanner message={errorMessage} /> : null}
            <AqaIslandButton
              label={t(shown ? "password.hide" : "password.show")}
              icon={shown ? "eye-off-outline" : "eye-outline"}
              secondary
              compact
              onPress={() => setShown((prev) => !prev)}
              style={styles.field}
            />
            <AqaIslandButton
              label={saving ? t("common.loading") : t("password.save")}
              loading={saving}
              disabled={saving || value.length === 0}
              onPress={() => void save()}
              style={styles.field}
            />
            {account?.hasPassword ? null : (
              <AqaIslandButton label={t("password.later")} secondary onPress={() => router.back()} style={styles.field} />
            )}
          </AqaDoubleBezelCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: AqaTokens.spacing.md },
  field: { marginTop: AqaTokens.spacing.md },
  hint: { marginTop: AqaTokens.spacing.xs },
});
