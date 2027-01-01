/** The card reader, with its decoder served by the app itself: no download, so it also works offline. */
import { setZXingModuleOverrides } from "barcode-detector";

setZXingModuleOverrides({ locateFile: (path: string) => `/${path}` });

export { BarcodeDetector } from "barcode-detector";
