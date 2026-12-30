"use client";
/**
 * What the Connect button shows. After a tap the words make room for the logo: its first piece drops, then the second.
 * The third drops when the tray is ready, and the tray comes up with it. Once, never a loop. The words stay in place
 * unseen, so the button keeps its size.
 */
import { useId, useState } from "react";
import FinMark from "@/components/FinMark";
import Icon from "@/components/Icon";
import { useTr } from "@/components/LangProvider";
import { DROP_MS, sinceTap, usePrivyState } from "@/lib/privyBus";

function Fin({ landing }: { landing: boolean }) {
  const id = useId().replace(/[^\w-]/g, "");
  // The plain button is swapped for the real one while the wallet code loads. The new one picks up where the old one was.
  const [gone] = useState(sinceTap);
  return <FinMark id={`cf${id}`} size={26} color="currentColor" delay={(i) => (i < 2 ? `${i * DROP_MS - gone}ms` : undefined)} last={landing} />;
}

export default function ConnectFace({ words }: { words: string }) {
  const tr = useTr();
  const { opening, landing } = usePrivyState();
  return (
    <>
      <span className="cf-words" data-off={opening || undefined}>
        <Icon name="ph-wallet" size={18} />
        {words}
      </span>
      {opening && (
        <span className="cf-fin" role="status" aria-label={tr("Opening…")}>
          <Fin landing={landing} />
        </span>
      )}
    </>
  );
}
