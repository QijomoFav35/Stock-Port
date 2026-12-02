import { redirect } from "next/navigation";

/** Old address: the loan page is now the Dashboard. */
export default function LoanPage() {
  redirect("/dashboard");
}
