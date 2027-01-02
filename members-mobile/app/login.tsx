import React, { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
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
  AqaSegmentedControl,
  AqaTextField,
  LanguageSwitcherPill,
} from "../src/components/AqaUi";
import { CardScanButton } from "../src/components/CardScanner";
import { MemberApiError } from "../src/api/client";
import { formatInviteCodeInput, isValidInviteCode, normalizeSwimNumber } from "../src/contract";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../src/theme/tokens";

const MODES = ["password", "code"] as const;

/** Sign-in by scanning the swim card. Below it: number and password, or an invite code from AQA. */
export default function LoginScreen() {
  const { t, signIn, signInWithCard, signInWithPassword } = useMemberStore();
  const insets = useSafeAreaInsets();
  const secondRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [mode, setMode] = useState<(typeof MODES)[number]>("password");
  const [swimNumber, setSwimNumber] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState<"card" | "form" | null>(null);
  // Shown beside the button that was used.
  const [failed, setFailed] = useState<{ by: "card" | "form"; text: string } | null>(null);

  const filled =
    mode === "password"
      ? normalizeSwimNumber(swimNumber) !== null && password.length > 0
      : phone.replace(/\D/g, "").length >= 8 && isValidInviteCode(code);
  const canSubmit = filled && !submitting;

  const run = async (what: "card" | "form", task: () => Promise<void>) => {
    setSubmitting(what);
    setFailed(null);
    try {
      await task();
      // The root gate moves to the tabs once the account is set.
    } catch (err) {
      const errorCode = err instanceof MemberApiError ? err.code : "SERVER_ERROR";
      setFailed({ by: what, text: t(`errors.${errorCode}`) });
    } finally {
      setSubmitting(null);
    }
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    await run("form", () => (mode === "password" ? signInWithPassword(swimNumber, password) : signIn(phone, code)));
  };

  return (
    <AqaAmbientBackground>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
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
            <View style={styles.field}>
              <CardScanButton
                label={submitting === "card" ? t("common.loading") : t("scan.button")}
                loading={submitting === "card"}
                disabled={submitting !== null}
                onCard={(cardToken) => void run("card", () => signInWithCard(cardToken))}
              />
            </View>
            {failed?.by === "card" ? <AqaErrorBanner message={failed.text} /> : null}
          </AqaDoubleBezelCard>

          <AqaDoubleBezelCard padding={20} style={styles.card}>
            <AqaSegmentedControl
              values={MODES}
              labels={[t("login.mode_password"), t("login.mode_code")]}
              selectedValue={mode}
              onValueChanged={(next) => {
                setMode(next);
                setFailed(null);
              }}
            />
            {mode === "password" ? (
              <>
                <AqaTextField
                  nativeID="loginNumber"
                  label={t("login.number")}
                  value={swimNumber}
                  onChangeText={setSwimNumber}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoComplete="username"
                  textContentType="username"
                  returnKeyType="next"
                  onSubmitEditing={() => secondRef.current?.focus()}
                  submitBehavior="submit"
                  maxLength={12}
                  style={styles.field}
                />
                <AqaTextField
                  ref={secondRef}
                  nativeID="loginPassword"
                  label={t("password.label")}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  textContentType="password"
                  returnKeyType="go"
                  onSubmitEditing={() => void handleSubmit()}
                  maxLength={64}
                  style={styles.field}
                />
              </>
            ) : (
              <>
                <AqaTextField
                  nativeID="loginPhone"
                  label={t("login.phone")}
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  textContentType="telephoneNumber"
                  autoComplete="tel"
                  returnKeyType="next"
                  onSubmitEditing={() => secondRef.current?.focus()}
                  submitBehavior="submit"
                  style={styles.field}
                />

                <AqaTextField
                  ref={secondRef}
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
                  maxLength={9}
                  style={styles.field}
                />
              </>
            )}

            {failed?.by === "form" ? <AqaErrorBanner message={failed.text} /> : null}

            <AqaIslandButton
              label={submitting === "form" ? t("common.loading") : t("login.submit")}
              loading={submitting === "form"}
              secondary
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              style={styles.submit}
            />
          </AqaDoubleBezelCard>

          <Text style={styles.help}>{t(mode === "password" ? "login.help_password" : "login.help")}</Text>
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
    // Out to the screen edges: the stripe must not be cut inside the page.
    marginHorizontal: -(AqaTokens.spacing.md + 4),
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
