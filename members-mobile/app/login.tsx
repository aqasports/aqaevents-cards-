import React, { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaErrorBanner,
  AqaIslandButton,
  AqaTextField,
  LanguageSwitcherPill,
} from "../src/components/AqaUi";
import { MemberApiError } from "../src/api/client";
import { formatInviteCodeInput, isValidInviteCode } from "../src/contract";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../src/theme/tokens";

/** First sign-in: the phone number on file at AQA and the invite code received by WhatsApp. */
export default function LoginScreen() {
  const { t, signIn } = useMemberStore();
  const insets = useSafeAreaInsets();
  const codeRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canSubmit = phone.replace(/\D/g, "").length >= 8 && isValidInviteCode(code) && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await signIn(phone, code);
      // The root gate moves to the tabs once the account is set.
    } catch (err) {
      const errorCode = err instanceof MemberApiError ? err.code : "SERVER_ERROR";
      setErrorMessage(t(`errors.${errorCode}`));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AqaAmbientBackground>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            <LanguageSwitcherPill />
          </View>

          <Text style={styles.brandTitle} accessibilityRole="header">
            {t("app.title")}
          </Text>
          <Text style={styles.brandSubtitle}>{t("app.subtitle")}</Text>

          <AqaDoubleBezelCard glowEffect padding={22} style={styles.card}>
            <Text style={styles.intro}>{t("login.intro")}</Text>

            <AqaTextField
              nativeID="loginPhone"
              label={t("login.phone")}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              returnKeyType="next"
              onSubmitEditing={() => codeRef.current?.focus()}
              submitBehavior="submit"
              placeholder="0555 12 34 56"
              style={styles.field}
            />

            <AqaTextField
              ref={codeRef}
              nativeID="loginCode"
              label={t("login.code")}
              value={code}
              onChangeText={(text) => setCode(formatInviteCodeInput(text))}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              textContentType="oneTimeCode"
              returnKeyType="go"
              onSubmitEditing={() => void handleSubmit()}
              placeholder="ABCD-EFGH"
              maxLength={9}
              invalid={Boolean(errorMessage)}
              style={styles.field}
            />

            {errorMessage ? <AqaErrorBanner message={errorMessage} /> : null}

            <AqaIslandButton
              label={submitting ? t("common.loading") : t("login.submit")}
              loading={submitting}
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              style={styles.submit}
            />
          </AqaDoubleBezelCard>

          <Text style={styles.help}>{t("login.help")}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  brandTitle: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.display,
    fontWeight: "900",
    textAlign: "center",
    marginTop: 32,
  },
  brandSubtitle: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.label,
    textAlign: "center",
    marginTop: 4,
  },
  card: {
    width: "100%",
    marginTop: 24,
  },
  intro: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
  },
  field: {
    marginTop: 16,
  },
  submit: {
    marginTop: 22,
  },
  help: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.label,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 20,
  },
});
