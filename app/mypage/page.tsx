"use client";
import { useAccountMessage } from "@/components/mypage/AccountText";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { signOut, useSession } from "next-auth/react";
import { clearCartForSignOut } from "@/store/cart-store";
import { DefaultAvatar } from "@/components/common/DefaultAvatar";
import { SessionUnavailable } from "@/components/common/SessionUnavailable";
import { confirmSignedOut } from "@/lib/confirm-signed-out";
import { buildLoginUrl } from "@/lib/login-url";
import {
    ChevronRight,
    Heart, FileText, Bell, LogOut, Images, Settings, BadgePercent
} from "lucide-react";

const MY_MENU = [
    { label: "Order History", icon: FileText, href: "/mypage/orders" },
    { label: "My Posts", description: "OOTD · 리뷰 · Q&A 관리", icon: Images, href: "/mypage/posts" },
    { label: "Wishlist", icon: Heart, href: "/liked" },
    { label: "Notifications", icon: Bell, href: "/notifications" },
    { label: "Settings", description: "쇼핑 사이즈 · AI 코디 표시", icon: Settings, href: "/mypage/settings" },
    { label: "Benefits", description: "발급된 쿠폰 · 포인트 내역", icon: BadgePercent, href: "/mypage/benefits" },
];

export default function MyPage() {
  const t = useAccountMessage();
    const { data: session, status } = useSession();
    const router = useRouter();
    const user = session?.user;

    const [checkFailed, setCheckFailed] = useState(false);
    const asked = useRef(false);
    const mounted = useRef(true);

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    useEffect(() => {
        if (status !== "unauthenticated" || asked.current) return;
        // 화면의 상태만 보고 로그인 화면으로 보내지 않는다. 로그인 상태를 확인하지 못한 것일 수 있어
        // 서버에 한 번 직접 묻고, 끝난 것이 확실할 때만 보낸다.
        asked.current = true;
        void confirmSignedOut().then((signedOut) => {
            // 답을 기다리는 사이 다른 화면으로 떠났으면 그대로 둔다.
            if (!mounted.current) return;
            if (signedOut) router.replace(buildLoginUrl(window.location.pathname, window.location.search));
            else setCheckFailed(true);
        });
    }, [router, status]);

    if (status !== "authenticated" || !user) {
        return checkFailed ? <SessionUnavailable /> : <div className="min-h-screen bg-black" />;
    }

    return (
        <div className="min-h-screen bg-black pt-20 pb-24 text-white">
            <div className="max-w-2xl mx-auto px-6">

                {/* Profile Header */}
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-6 mb-10"
                >
                    <div className="relative w-24 h-24 rounded-full p-[2px] bg-linear-to-r from-brand-neon to-purple-500">
                        <div className="relative w-full h-full rounded-full overflow-hidden bg-black border-2 border-black">
                            {user.image ? (
                                <Image
                                    src={user.image}
                                    alt={user.name}
                                    fill
                                    unoptimized
                                    className="object-cover"
                                />
                            ) : (
                                <DefaultAvatar label={user.name} className="w-full h-full" />
                            )}
                        </div>
                    </div>
                    <div>
                        <h1 className="text-3xl font-bold font-outfit mb-1">
                            {t("Hello,")} <span className="text-brand-neon">{user.name}</span>
                        </h1>
                        <p className="text-sm text-zinc-400">{user.email}</p>
                    </div>
                </motion.div>

                {/* Menu List */}
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2 }}
                    className="space-y-2 mb-10"
                >
                    {MY_MENU.map((item) => (
                        <Link
                            key={item.label}
                            href={item.href}
                            className="w-full flex items-center justify-between p-4 bg-zinc-900/30 border border-white/5 rounded-lg hover:bg-white/5 transition-all group"
                        >
                            <div className="flex items-center gap-4">
                                <div className="p-2 bg-zinc-800 rounded-lg text-zinc-400 group-hover:text-white transition-colors">
                                    <item.icon className="w-5 h-5" />
                                </div>
                                <div>
                                    <span className="font-medium text-zinc-300 group-hover:text-white transition-colors">
                                        {item.label}
                                    </span>
                                    {item.description && <span className="block text-xs text-zinc-500">{t(item.description)}</span>}
                                </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-white transition-colors" />
                        </Link>
                    ))}
                </motion.div>

                {/* Logout Button */}
                <motion.button
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.3 }}
                    onClick={async () => {
                        // 직접 로그아웃하면 홈으로 간다 — 로그인 화면으로 보내는 확인은 하지 않는다.
                        asked.current = true;
                        clearCartForSignOut();
                        await signOut({ redirect: false });
                        router.push("/");
                        router.refresh();
                    }}
                    className="w-full py-4 text-zinc-400 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors flex items-center justify-center gap-2 text-sm font-medium"
                >
                    <LogOut className="w-4 h-4" />
                    {t("Sign Out")}
                </motion.button>

            </div>
        </div>
    );
}
