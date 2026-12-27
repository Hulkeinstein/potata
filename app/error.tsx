"use client";

import { useEffect } from "react";
import { AlertCircle, RefreshCcw, Home } from "lucide-react";
import Link from "next/link";
import { ShellText } from '@/components/common/ShellText';
import { reloadPage } from '@/lib/reload-page';

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function Error({ error }: ErrorProps) {
  useEffect(() => {
    // 에러 로깅 서비스에 전송 (Sentry 등)
    console.error("Application error:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center">
        {/* 아이콘 */}
        <div className="mb-8 flex justify-center">
          <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center">
            <AlertCircle className="w-10 h-10 text-red-500" />
          </div>
        </div>

        {/* 메시지 */}
        <h1 className="text-2xl font-bold text-gray-900 mb-2">
          <ShellText name="error" />
        </h1>
        <p className="text-gray-400 mb-8">
          <ShellText name="errorHint" />
        </p>

        {/* 오류 번호(digest) — 서버 로그와 대조하는 해시라 개인정보가 아니므로 운영에서도 보여 준다 */}
        {process.env.NODE_ENV !== "development" && error.digest && (
          <p className="mb-8 text-xs font-mono text-gray-400 break-all">
            <ShellText name="errorCode" />: {error.digest}
          </p>
        )}

        {/* 에러 정보 (개발 환경에서만) */}
        {process.env.NODE_ENV === "development" && (
          <div className="mb-8 p-4 bg-gray-50 rounded-lg text-left">
            <p className="text-xs font-mono text-gray-400 break-all">
              {error.message}
            </p>
            {error.digest && (
              <p className="text-xs font-mono text-gray-400 mt-2">
                Digest: {error.digest}
              </p>
            )}
          </div>
        )}

        {/* 액션 버튼 */}
        {/* reset은 서버에 다시 묻지 않는다 — 새로고침해야 화면의 로그인 상태까지 함께 다시 읽힌다. */}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            onClick={reloadPage}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-black text-white font-bold rounded-full hover:bg-gray-800 transition-colors"
          >
            <RefreshCcw className="w-4 h-4" />
            <ShellText name="retry" />
          </button>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-gray-200 text-gray-700 font-bold rounded-full hover:bg-gray-50 transition-colors"
          >
            <Home className="w-4 h-4" />
            <ShellText name="home" />
          </Link>
        </div>
      </div>
    </div>
  );
}
