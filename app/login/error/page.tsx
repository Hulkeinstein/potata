import type { Metadata } from "next";
import { LoginError } from "@/components/common/LoginError";

export const metadata: Metadata = { robots: { index: false } };

export default function LoginErrorPage() {
  return <LoginError />;
}
