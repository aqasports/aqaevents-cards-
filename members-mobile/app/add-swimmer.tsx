import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from "react-native";
import { useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenHeader,
  AqaTextField,
} from "../src/components/AqaUi";
import { MemberApiError } from "../src/api/client";
import { formatInviteCodeInput, isValidInviteCode } from "../src/contract";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../src/theme/tokens";

/** Signed-in parent adds another child with the code AQA sent to the same phone. */
export default function AddSwimmerScreen() {
  const { t, linkSwimmer } = useMemberStore();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canSubmit = isValidInviteCode(code) && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await linkSwimmer(code);
      router.back();
    } catch (err) {
      const errorCode = err instanceof MemberApiError ? err.code : "SERVER_ERROR";
      setErrorMessage(t(`errors.${errorCode}`));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t("add_swimmer.title")} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <AqaDoubleBezelCard padding={22}>
            <Text style={styles.intro}>{t("add_swimmer.intro")}</Text>
            <AqaTextField
              nativeID="addSwimmerCode"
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
              label={submitting ? t("common.loading") : t("add_swimmer.submit")}
              loading={submitting}
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              style={styles.submit}
            />
          </AqaDoubleBezelCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
  },
  intro: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontFamily: aqaFonts.body,
    lineHeight: 22,
  },
  field: {
    marginTop: 16,
  },
  submit: {
    marginTop: 22,
  },
});
