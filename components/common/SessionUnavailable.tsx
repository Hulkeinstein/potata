"use client";

import { Clock, Home, RefreshCcw } from "lucide-react";
import Link from "next/link";
import { ShellText } from "@/components/common/ShellText";
import { reloadPage } from "@/lib/reload-page";

/**
 * 로그인 상태를 잠시 확인하지 못했을 때의 안내. 로그인 화면으로 보내지 않는다 — 로그인은 끝나지 않았다.
 * NOTE: 저절로 다시 요청하지 않는다. 누를 때만 새로고침한다.
 */
export function SessionUnavailable() {
  return (
    <div role="status" className="min-h-screen bg-white flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center">
        <div className="mb-8 flex justify-center">
          <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center">
            <Clock className="w-10 h-10 text-gray-500" />
          </div>
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">
          <ShellText name="sessionUnavailable" />
        </h1>
        <p className="text-gray-400 mb-8">
          <ShellText name="sessionUnavailableHint" />
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            type="button"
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
