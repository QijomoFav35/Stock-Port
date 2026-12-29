"use client";
/** Lets the star's cell show a drag handle while the watchlist is open on Markets. */
import { createContext, type KeyboardEvent, type PointerEvent } from "react";

export type WatchDrag = { start: (e: PointerEvent<HTMLButtonElement>, symbol: string) => void; key: (e: KeyboardEvent<HTMLButtonElement>, symbol: string) => void };
export const WatchDragContext = createContext<WatchDrag | undefined>(undefined);
