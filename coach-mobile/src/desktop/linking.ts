// @ts-expect-error react-native-web ships no types.
import Linking from "react-native-web/dist/exports/Linking";
import { desktop } from "./bridge";

/** The only setting the app ever sends to on Windows is the camera permission. */
export default Object.assign(Linking, { openSettings: () => desktop.cameraSettings() });
