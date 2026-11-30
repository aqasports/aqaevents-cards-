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
  AqaChevronStripe,
  AqaDoubleBezelCard,
  AqaErrorBanner,
  AqaIslandButton,
  AqaLogoMark,
  AqaTextField,
  LanguageSwitcherPill,
} from "../src/components/AqaUi";
import { MemberApiError } from "../src/api/client";
import { formatInviteCodeInput, isValidInviteCode } from "../src/contract";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../src/theme/tokens";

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
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            <LanguageSwitcherPill />
          </View>

          <View style={styles.hero}>
            <AqaChevronStripe width={14} offset={36} opacity={0.5} />
            <AqaLogoMark height={132} accessibilityLabel={t("app.title")} />
          </View>
          <Text style={styles.brandTitle} accessibilityRole="header">
            {t("app.title")}
          </Text>
          <Text style={styles.brandSubtitle}>{t("app.subtitle")}</Text>

          <AqaDoubleBezelCard glowEffect padding={20} style={styles.card}>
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
    paddingHorizontal: AqaTokens.spacing.md + 4,
    paddingBottom: AqaTokens.spacing.xl,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  hero: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: AqaTokens.spacing.lg,
    marginTop: AqaTokens.spacing.sm,
    overflow: "hidden",
  },
  brandTitle: {
    color: aqaColors.textPrimary,
    fontFamily: aqaFonts.displayHeavy,
    fontSize: AqaTokens.fontSize.display + 6,
    letterSpacing: 1,
    textTransform: "uppercase",
    textAlign: "center",
  },
  brandSubtitle: {
    color: aqaColors.textMuted,
    fontFamily: aqaFonts.body,
    fontSize: AqaTokens.fontSize.body,
    textAlign: "center",
    marginTop: 2,
  },
  card: {
    width: "100%",
    marginTop: AqaTokens.spacing.lg,
  },
  intro: {
    color: aqaColors.textPrimary,
    fontFamily: aqaFonts.body,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
  },
  field: {
    marginTop: AqaTokens.spacing.md,
  },
  submit: {
    marginTop: AqaTokens.spacing.lg,
  },
  help: {
    color: aqaColors.textMuted,
    fontFamily: aqaFonts.body,
    fontSize: AqaTokens.fontSize.label + 1,
    lineHeight: 20,
    textAlign: "center",
    marginTop: AqaTokens.spacing.lg,
  },
});
