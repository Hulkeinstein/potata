"use client";
import { useAccountMessage } from "@/components/mypage/AccountText";

interface LoadMoreProps {
  loading: boolean;
  failed: boolean;
  onLoad: () => void;
}

/** 상품 문의·리뷰의 다음 20건 버튼. 실패해도 받은 목록은 그대로 두고 다시 누를 수 있다. */
export function LoadMore({ loading, failed, onLoad }: LoadMoreProps) {
  const t = useAccountMessage();
  return (
    <div className="space-y-2 text-center">
      {failed && <p role="alert" className="text-sm text-red-400">{t("더 불러오지 못했습니다. 다시 시도해 주세요.")}</p>}
      <button
        type="button"
        onClick={onLoad}
        disabled={loading}
        className="min-h-11 w-full rounded-full border border-white/15 text-sm text-zinc-300 hover:text-white hover:border-white/30 transition-colors disabled:opacity-50"
      >
        {t(loading ? "불러오는 중..." : "더 보기")}
      </button>
    </div>
  );
}
