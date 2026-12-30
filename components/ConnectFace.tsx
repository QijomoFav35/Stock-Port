"use client";
/**
 * What the Connect button shows. After a tap the words make room for the fin, drawn once, and then the tray opens. The
 * words stay in place unseen, so the button keeps its size.
 */
import { useId, useState } from "react";
import FinMark from "@/components/FinMark";
import Icon from "@/components/Icon";
import { useTr } from "@/components/LangProvider";
import { sinceTap, usePrivyState } from "@/lib/privyBus";

function Fin() {
  const id = useId().replace(/[^\w-]/g, "");
  // The plain button is swapped for the real one while the wallet code loads. The new one picks up where the old one was.
  const [gone] = useState(sinceTap);
  return <FinMark id={`cf${id}`} size={26} color="currentColor" delay={(i) => `${i * 90 - gone}ms`} />;
}

export default function ConnectFace({ words }: { words: string }) {
  const tr = useTr();
  const { opening } = usePrivyState();
  return (
    <>
      <span className="cf-words" data-off={opening || undefined}>
        <Icon name="ph-wallet" size={18} />
        {words}
      </span>
      {opening && (
        <span className="cf-fin" role="status" aria-label={tr("Opening…")}>
          <Fin />
        </span>
      )}
    </>
  );
}
