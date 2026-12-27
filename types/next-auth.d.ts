import NextAuth from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name: string;
      image?: string | null;
    };
    /** 마지막 Google 인증 시각(초). 관리자 step-up의 "방금 인증했는가" 판정에 쓴다. */
    googleAuthTime?: number;
    /** 로그인 상태를 확인하지 못한 요청의 표시. 이 값이 있으면 user는 비어 있다(lib/session-check.ts). */
    checkUnavailable?: true;
  }
  interface User {
    /** 이메일 로그인에서 authorize가 jwt callback으로 넘기는 값. session에는 싣지 않는다. */
    sessionStamp?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    googleAuthTime?: number;
    /** 로그인할 때의 회원 상태(lib/session-stamp.ts). 확인할 때마다 현재 값과 비교한다. */
    sessionStamp?: string;
    /** 로그인 시각(초). 최대 유지 기간을 잰다. */
    signedInAt?: number;
    /** 로그인마다 새로 만드는 식별자. */
    signInId?: string;
    /** 이번 확인에서 회원을 조회하지 못했다는 표시. 확인할 때마다 지우고 다시 정한다. */
    checkUnavailable?: true;
  }
}
