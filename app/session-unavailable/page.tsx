import type { Metadata } from "next";
import { SessionUnavailable } from "@/components/common/SessionUnavailable";

export const metadata: Metadata = { robots: { index: false } };

// middleware가 보호 화면 대신 보여 준다(주소는 원래 화면 그대로). 직접 열어도 같은 안내와 홈 링크가 보인다.
export default function SessionUnavailablePage() {
  return <SessionUnavailable />;
}
