/** What the Windows shell (electron-coach/preload.js) offers to the app. */
export interface DesktopFile {
  id: string;
  name: string;
  video: boolean;
}

interface DesktopBridge {
  secretGet(key: string): Promise<string | null>;
  secretSet(key: string, value: string): Promise<void>;
  secretDelete(key: string): Promise<void>;
  files(kinds: { photos: boolean; videos: boolean }, limit: number, offset: number): Promise<DesktopFile[]>;
  cameraSettings(): Promise<void>;
}

export const desktop = (globalThis as unknown as { aqaDesktop: DesktopBridge }).aqaDesktop;
