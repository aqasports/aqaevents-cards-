export interface CropView {
  /** 1 = the photo just covers the square. */
  zoom: number;
  /** How far the photo is moved from the centre of the square, in screen points. */
  x: number;
  y: number;
}

export const MAX_ZOOM = 4;

const coverScale = (width: number, height: number, box: number) => box / Math.min(width, height);

/** Keeps the square full of photo: no empty edge whatever the fingers do. */
export function clampView(view: CropView, width: number, height: number, box: number): CropView {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom));
  const scale = coverScale(width, height, box) * zoom;
  const roomX = Math.max(0, (width * scale - box) / 2);
  const roomY = Math.max(0, (height * scale - box) / 2);
  return {
    zoom,
    x: Math.min(roomX, Math.max(-roomX, view.x)),
    y: Math.min(roomY, Math.max(-roomY, view.y)),
  };
}

/** The part of the photo seen in the square, in pixels of the photo. */
export function cropRect(view: CropView, width: number, height: number, box: number) {
  const { zoom, x, y } = clampView(view, width, height, box);
  const scale = coverScale(width, height, box) * zoom;
  const size = Math.min(width, height, Math.floor(box / scale));
  const start = (length: number, moved: number) =>
    Math.min(length - size, Math.max(0, Math.round((length - size) / 2 - moved / scale)));
  return { originX: start(width, x), originY: start(height, y), width: size, height: size };
}
