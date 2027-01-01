/** expo-secure-store on Windows: encrypted with the Windows account of the coach. */
import { desktop } from "./bridge";

export const getItemAsync = (key: string) => desktop.secretGet(key);
export const setItemAsync = (key: string, value: string) => desktop.secretSet(key, value);
export const deleteItemAsync = (key: string) => desktop.secretDelete(key);
