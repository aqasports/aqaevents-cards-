import React, { useState } from "react";
import { useRouter } from "expo-router";
import { coachApiClient } from "../src/api/client";
import { Gallery } from "../src/media/Gallery";
import { PhotoCrop } from "../src/media/PhotoCrop";
import { mediaErrorKey, uploadMedia, type Pick } from "../src/media/upload";
import { toast } from "../src/social";
import { useCoachStore } from "../src/state/CoachStore";

/** The coach's own photo: choose or take one, frame it, done. */
export default function MyPhotoScreen() {
  const router = useRouter();
  const { t, setMyPhoto } = useCoachStore();
  const [pick, setPick] = useState<Pick | null>(null);
  const [busy, setBusy] = useState(false);

  if (!pick) return <Gallery max={1} photosOnly onClose={() => router.back()} onDone={([first]) => setPick(first)} />;

  const save = async (photo: Pick) => {
    setBusy(true);
    try {
      const uploaded = await uploadMedia(photo, "photo", () => {});
      await setMyPhoto(await coachApiClient.setPhoto(uploaded));
      toast(t("photo.saved"));
      router.back();
    } catch (err) {
      const key = mediaErrorKey(err);
      toast(t(key === "posts.publish_error" ? "photo.error" : key), "bad");
      setBusy(false);
    }
  };
  return <PhotoCrop pick={pick} busy={busy} onDone={(photo) => void save(photo)} onClose={() => (busy ? undefined : setPick(null))} />;
}
