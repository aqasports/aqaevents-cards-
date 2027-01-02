import React, { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenHeader,
  AqaTextField,
} from "../src/components/AqaUi";
import { CardScanButton } from "../src/components/CardScanner";
import { MemberApiError } from "../src/api/client";
import { formatInviteCodeInput, isValidInviteCode } from "../src/contract";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../src/theme/tokens";

/** Signed-in parent adds another child by scanning that child's card, or with a code from AQA. */
export default function AddSwimmerScreen() {
  const { t, linkSwimmer } = useMemberStore();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState<"card" | "code" | null>(null);
  // Shown beside the button that was used.
  const [failed, setFailed] = useState<{ by: "card" | "code"; text: string } | null>(null);

  const canSubmit = isValidInviteCode(code) && !submitting;

  const add = async (proof: { code: string } | { cardToken: string }) => {
    setSubmitting("code" in proof ? "code" : "card");
    setFailed(null);
    try {
      await linkSwimmer(proof);
      router.back();
    } catch (err) {
      const errorCode = err instanceof MemberApiError ? err.code : "SERVER_ERROR";
      setFailed({ by: "code" in proof ? "code" : "card", text: t(`errors.${errorCode}`) });
    } finally {
      setSubmitting(null);
    }
  };
  const handleSubmit = async () => {
    if (canSubmit) await add({ code });
  };

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t("add_swimmer.title")} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <AqaDoubleBezelCard glowEffect padding={22}>
            <Text style={styles.intro}>{t("add_swimmer.card_intro")}</Text>
            <View style={styles.field}>
              <CardScanButton
                label={submitting === "card" ? t("common.loading") : t("scan.button_other")}
                loading={submitting === "card"}
                disabled={submitting !== null}
                onCard={(cardToken) => void add({ cardToken })}
              />
            </View>
            {failed?.by === "card" ? <AqaErrorBanner message={failed.text} /> : null}
          </AqaDoubleBezelCard>
          <AqaDoubleBezelCard padding={22} style={styles.field}>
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
              maxLength={9}
              style={styles.field}
            />
            {failed?.by === "code" ? <AqaErrorBanner message={failed.text} /> : null}

            <AqaIslandButton
              label={submitting === "code" ? t("common.loading") : t("add_swimmer.submit")}
              loading={submitting === "code"}
              secondary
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
