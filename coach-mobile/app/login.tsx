import React, { useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import type { TextInput } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ZodError } from "zod";
import { CoachApiError } from "../src/api/client";
import { AQA_IMAGES } from "../src/assets/badges";
import { AqaButton, AqaField, AqaIconButton, AqaNotice, AqaScreen, LanguageSwitch, Txt } from "../src/components/AqaUi";
import { useCoachStore } from "../src/state/CoachStore";
import { AqaTokens, aqaColors } from "../src/theme/tokens";

export default function LoginScreen() {
  const router = useRouter();
  const { signIn, t } = useCoachStore();
  const insets = useSafeAreaInsets();
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [obscurePassword, setObscurePassword] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleLogin = async () => {
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await signIn(email.trim(), password);
      router.replace("/(tabs)");
    } catch (err) {
      // Show a translated, human message instead of raw server or validation text.
      if (err instanceof ZodError) {
        setErrorMessage(t("auth.invalid_email"));
      } else if (err instanceof CoachApiError && err.isNetworkError) {
        setErrorMessage(t("auth.network_error"));
      } else if (err instanceof CoachApiError && err.status === 429) {
        setErrorMessage(t("auth.too_many_attempts"));
      } else if (err instanceof CoachApiError && err.status != null && err.status >= 500) {
        setErrorMessage(t("common.error"));
      } else {
        setErrorMessage(t("auth.invalid_credentials"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AqaScreen>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.language}>
          <LanguageSwitch />
        </View>

        {/* The logo's own ground is black, so the mark stands directly on the screen. */}
        <Image source={AQA_IMAGES.coachLogo} style={styles.logo} accessible={false} />

        <View style={styles.form}>
          <View>
            <Txt v="screen" accessibilityRole="header">
              {t("app.title")}
            </Txt>
            <Txt color={aqaColors.textMuted}>{t("app.subtitle")}</Txt>
          </View>

          <AqaField
            label={t("auth.email")}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            // Lets iOS Keychain and Android password managers fill the account.
            textContentType="username"
            autoComplete="email"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            submitBehavior="submit"
            placeholder="coach@aqasports.com"
          />

          <AqaField
            label={t("auth.password")}
            inputRef={passwordRef}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={obscurePassword}
            textContentType="password"
            autoComplete="password"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={() => void handleLogin()}
            trailing={
              <AqaIconButton
                icon={obscurePassword ? "eye-outline" : "eye-off-outline"}
                label={obscurePassword ? t("auth.show_password") : t("auth.hide_password")}
                color={aqaColors.textMuted}
                onPress={() => setObscurePassword((prev) => !prev)}
              />
            }
          />

          {/* Right under the fields, and announced as soon as it appears. */}
          {errorMessage ? <AqaNotice icon="alert-circle" tone="danger" text={errorMessage} /> : null}

          <AqaButton
            label={t("auth.login")}
            loading={submitting}
            disabled={!email.trim() || !password}
            onPress={() => void handleLogin()}
          />
        </View>
      </ScrollView>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: AqaTokens.spacing.lg },
  // Above the logo, whose black ground overlaps it.
  language: { alignSelf: "flex-end", zIndex: 1 },
  // Pulled up and outwards: the drawing has wide empty margins inside the file.
  logo: { width: 340, height: 340, alignSelf: "center", marginTop: -36, marginBottom: -48 },
  form: { gap: AqaTokens.spacing.md, marginTop: "auto" },
});
