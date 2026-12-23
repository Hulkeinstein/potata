"use client";

import Image from "next/image";
import { useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { studioMessages } from "@/lib/i18n/studio-messages";

/** 생성된 사진. 주소가 1시간 뒤 사라지므로 변환 cache를 거치지 않고, 열리지 않으면 만료로 안내한다. */
export function GeneratedPhoto({ src }: { readonly src: string }) {
    const { locale } = useLanguage();
    const t = studioMessages[locale];
    const [failedSrc, setFailedSrc] = useState<string | null>(null);

    if (failedSrc === src) {
        return <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-gray-400">{t.expired}</p>;
    }
    return <Image src={src} alt={t.generated} fill unoptimized onError={() => setFailedSrc(src)} className="object-cover" />;
}
