/**
 * react-native-compressor on Windows: the video is played once, silently, and recorded again smaller.
 * The new file holds pictures and sound only, never where or when it was filmed.
 */
const lengths = new Map<string, number>();
const running = new Map<string, () => void>();
const TYPES = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];

interface Options {
  maxSize?: number;
  getCancellationId?: (id: string) => void;
}

async function compress(uri: string, { maxSize = 960, getCancellationId }: Options, onProgress?: (share: number) => void): Promise<string> {
  const video = document.createElement("video");
  video.src = uri;
  video.playsInline = true;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("unreadable video"));
  });

  const scale = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  // The encoder takes even sizes only.
  canvas.width = Math.round((video.videoWidth * scale) / 2) * 2;
  canvas.height = Math.round((video.videoHeight * scale) / 2) * 2;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("no canvas");
  const draw = () => {
    pen.drawImage(video, 0, 0, canvas.width, canvas.height);
    onProgress?.(Math.min(1, video.currentTime / video.duration));
    video.requestVideoFrameCallback(draw);
  };

  const audio = new AudioContext();
  const sound = audio.createMediaStreamDestination();
  audio.createMediaElementSource(video).connect(sound);
  const stream = new MediaStream([...canvas.captureStream().getVideoTracks(), ...sound.stream.getAudioTracks()]);
  const recorder = new MediaRecorder(stream, {
    mimeType: TYPES.find((type) => MediaRecorder.isTypeSupported(type)),
    videoBitsPerSecond: 2_500_000,
    audioBitsPerSecond: 128_000,
  });
  const parts: Blob[] = [];
  const id = uri;
  try {
    return await new Promise<string>((resolve, reject) => {
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.onerror = () => reject(new Error("recording failed"));
      recorder.onstop = () => {
        const file = URL.createObjectURL(new Blob(parts, { type: recorder.mimeType.split(";")[0] }));
        lengths.set(file, video.duration);
        resolve(file);
      };
      running.set(id, () => reject(new Error("cancelled")));
      getCancellationId?.(id);
      video.onended = () => recorder.stop();
      video.onerror = () => reject(new Error("unreadable video"));
      draw();
      recorder.start();
      video.play().catch(reject);
    });
  } finally {
    running.delete(id);
    video.pause();
    stream.getTracks().forEach((track) => track.stop());
    void audio.close();
  }
}

export const Video = { compress, cancelCompression: (id: string) => running.get(id)?.() };
export const getVideoMetaData = async (file: string) => ({ duration: lengths.get(file) ?? 0 });
