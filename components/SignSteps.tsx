"use client";
/** Where you are when a wallet asks more than once: signatures first, then transactions. Hidden for a single confirmation. */
import { useState } from "react";
import { SuccessCheck } from "@/components/Success";
import { useTr } from "@/components/LangProvider";
import { advance, worthShowing, type Progress } from "@/lib/signSteps";

export default function SignSteps({ step }: { /** Only while the trade runs. */ step?: string }) {
  const tr = useTr();
  const [seen, setSeen] = useState<{ step?: string; at?: Progress }>({});
  if (seen.step !== step) setSeen({ step, at: advance(seen.at, step) });
  const p = seen.at;
  if (!p || !worthShowing(p)) return null;
  const { sign, confirm } = p;
  const signing = !!sign && !sign.done;
  return (
    <ol className="sg-steps">
      {sign && (
        <li aria-current={signing ? "step" : undefined}>
          <span>{tr("Sign in wallet · No gas")}</span>
          <span className="sg-at num">{sign.done ? <SuccessCheck size={18} /> : sign.of > 1 && `${sign.at}/${sign.of}`}</span>
        </li>
      )}
      <li aria-current={signing ? undefined : "step"}>
        <span>{tr("Confirm in wallet")}</span>
        <span className="sg-at num">
          {confirm?.mining && tr("Pending")} {confirm && confirm.of > 1 && `${confirm.at}/${confirm.of}`}
        </span>
      </li>
    </ol>
  );
}
