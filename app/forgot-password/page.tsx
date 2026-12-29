import { isPasswordResetOpen } from "@/lib/password-reset";
import { ForgotPasswordForm } from "./ForgotPasswordForm";

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm emailOpen={isPasswordResetOpen()} />;
}
