/** The part of expo-media-library the gallery uses, over the picture and video folders of Windows. */
import { desktop } from "./bridge";

export enum MediaType {
  IMAGE = "image",
  VIDEO = "video",
}
export enum AssetField {
  MEDIA_TYPE = "mediaType",
  CREATION_TIME = "creationTime",
}

const granted = { granted: true, canAskAgain: true, status: "granted", expires: "never", accessPrivileges: "all" };
export const getPermissionsAsync = async () => granted;
export const requestPermissionsAsync = async () => granted;
export const presentPermissionsPicker = async () => {};

/** Milliseconds, or null when Windows cannot open the video. */
function videoLength(uri: string): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const done = (ms: number | null) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(ms);
    };
    const timer = setTimeout(() => done(null), 4_000);
    video.preload = "metadata";
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration * 1000 : null);
    video.onerror = () => done(null);
    video.src = uri;
  });
}

export class Query {
  private types: MediaType[] = [];
  private max = 60;
  private from = 0;

  within(_field: AssetField, types: MediaType[]) {
    this.types = types;
    return this;
  }
  /** Always newest first. */
  orderBy(_order: { key: AssetField; ascending: boolean }) {
    return this;
  }
  limit(max: number) {
    this.max = max;
    return this;
  }
  offset(from: number) {
    this.from = from;
    return this;
  }
  async exeForMetadata() {
    const kinds = { photos: this.types.includes(MediaType.IMAGE), videos: this.types.includes(MediaType.VIDEO) };
    const files = await desktop.files(kinds, this.max, this.from);
    return Promise.all(
      files.map(async (file) => {
        const id = `${location.origin}/__media/${file.id}`;
        return {
          id,
          filename: file.name,
          mediaType: file.video ? MediaType.VIDEO : MediaType.IMAGE,
          width: 0,
          height: 0,
          duration: file.video ? await videoLength(id) : null,
        };
      })
    );
  }
}
