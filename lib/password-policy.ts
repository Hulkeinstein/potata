import { MIN_PASSWORD_LENGTH } from "@/lib/auth-constants";

// NOTE: 화면에서도 쓰므로 bcryptjs와 node 모듈을 import하지 않는다.
// bcrypt는 72 bytes 뒤를 버린다. 뒷부분이 달라도 같은 비밀번호가 되므로 받지 않는다.
const MAX_PASSWORD_BYTES = 72;

export type PasswordProblem = "short" | "long";

/** 새 비밀번호에만 적용한다. 로그인에 쓰면 이전에 만든 비밀번호가 막힐 수 있다. */
export function findPasswordProblem(password: string): PasswordProblem | null {
  // 공백뿐인 값은 길이와 관계없이 빈 값으로 본다. 앞뒤 공백은 다듬지 않는다.
  if (password.length < MIN_PASSWORD_LENGTH || !password.trim()) return "short";
  return new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES ? "long" : null;
}
