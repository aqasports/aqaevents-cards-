import React from "react";
import type { RefreshControlProps } from "react-native";

/** Loaded on first use: this file is part of react-native itself, which the app's own button needs ready. */
export default function RefreshControl(props: RefreshControlProps) {
  const RefreshList = (require("./refresh-list") as typeof import("./refresh-list")).default;
  return <RefreshList {...props} />;
}
