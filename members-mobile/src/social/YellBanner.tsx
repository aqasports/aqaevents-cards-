import React, { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { YELL_VISIBLE_MS, type Yell } from "../contract/feed-contract";
import { toast } from "./dialog";
import { aqaType, C, failureOf, Icon, S, Txt } from "./host";
import { Avatar } from "./PostCard";
import { ago, isArabic, useSay } from "./texts";

// Closed YELLs are remembered on the phone only.
const CLOSED_KEY = "aqa_yells_closed";
let closed: readonly string[] = [];
let read = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const setClosed = (ids: readonly string[]) => {
  closed = ids;
  listeners.forEach((listener) => listener());
};

async function readClosed() {
  if (read) return;
  read = true;
  try {
    const saved: unknown = JSON.parse((await AsyncStorage.getItem(CLOSED_KEY)) ?? "[]");
    if (Array.isArray(saved)) setClosed([...closed, ...saved.map(String)]);
  } catch {
    // Unreadable: they show again.
  }
}

function close(id: string) {
  // The server only sends 3 days of YELLs: 100 is far more than can still be shown.
  setClosed([id, ...closed].slice(0, 100));
  void AsyncStorage.setItem(CLOSED_KEY, JSON.stringify(closed)).catch(() => {});
}

/** The newest YELL not closed yet, at the top of every tab for 3 days. */
export function YellBanner({ yells, onReply }: { yells: Yell[]; onReply: (yell: Yell) => Promise<void> }) {
  const say = useSay();
  const gone = useSyncExternalStore(subscribe, () => closed);
  const [open, setOpen] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
  useEffect(() => {
    void readClosed();
  }, []);

  const waiting = yells.filter(
    (y) => !y.mine && !gone.includes(y.id) && Date.now() - new Date(y.createdAt).getTime() < YELL_VISIBLE_MS
  );
  const yell = waiting[0];
  if (!yell) return null;
  const title = say("yell_from", { name: yell.coachName });

  const reply = async () => {
    setReplying(true);
    try {
      await onReply(yell);
    } catch (err) {
      toast(say(`fail_${failureOf(err)}`), "bad");
    } finally {
      setReplying(false);
    }
  };

  return (
    <View style={styles.banner} accessibilityLiveRegion="polite">
      <Avatar name={yell.coachName} photoUrl={yell.photoUrl} size={40} />
      <View style={styles.flex}>
        <View style={styles.line}>
          <Icon name="megaphone" size={18} color={C.onPrimary} />
          <Txt v="button" color={C.onPrimary} numberOfLines={1} style={styles.flex}>
            {title}
          </Txt>
        </View>
        <Pressable
          onPress={() => setOpen(open === yell.id ? null : yell.id)}
          accessibilityRole="button"
          accessibilityLabel={`${title}. ${yell.body}`}
          accessibilityState={{ expanded: open === yell.id }}
        >
          <Txt color={C.onPrimary} numberOfLines={open === yell.id ? undefined : 3} style={aqaType("strong", isArabic(yell.body))}>
            {yell.body}
          </Txt>
        </Pressable>
        <View style={styles.line}>
          <Txt v="meta" color={C.onPrimary} style={styles.flex}>
            {[ago(say, yell.createdAt), waiting.length > 1 ? say("yell_more", { n: waiting.length - 1 }) : null]
              .filter(Boolean)
              .join(" · ")}
          </Txt>
          {yell.canReply ? (
            <Pressable
              onPress={() => void reply()}
              disabled={replying}
              accessibilityRole="button"
              accessibilityState={{ busy: replying, disabled: replying }}
              style={({ pressed }) => [styles.reply, (pressed || replying) && { opacity: 0.6 }]}
            >
              <Txt v="label" color={C.onPrimary} style={{ textDecorationLine: "underline" }}>
                {say("yell_reply")}
              </Txt>
            </Pressable>
          ) : null}
        </View>
      </View>
      <Pressable
        onPress={() => close(yell.id)}
        accessibilityRole="button"
        accessibilityLabel={`${say("close")}: ${title}`}
        style={({ pressed }) => [styles.close, pressed && { opacity: 0.6 }]}
      >
        <Icon name="close" size={24} color={C.onPrimary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: { flexDirection: "row", alignItems: "flex-start", gap: S.sm, paddingStart: S.md, paddingTop: S.sm, paddingBottom: S.xs, marginBottom: S.sm, backgroundColor: C.warning },
  line: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  reply: { minHeight: 48, justifyContent: "center", paddingHorizontal: S.xs },
  close: { width: 48, height: 48, alignItems: "center", justifyContent: "center", marginTop: -S.xs },
});
