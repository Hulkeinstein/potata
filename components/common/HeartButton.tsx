"use client";

import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { cn } from "@/lib/utils";
import { useWishlistStore } from "@/store/wishlist-store";
import { motion } from "framer-motion";
import { useLanguage } from '@/components/providers/LanguageProvider';
import { sharedMessages } from '@/lib/i18n/shared-messages';

interface HeartButtonProps {
    productId: string;
    className?: string;
    iconSize?: number;
}

export function HeartButton({ productId, className, iconSize = 20 }: HeartButtonProps) {
    const { locale } = useLanguage();
    const text = sharedMessages[locale];
    const router = useRouter();
    const { status, data } = useSession();
    const userId = status === "authenticated" ? data?.user?.id : undefined;
    const isLiked = useWishlistStore(state => state.items.includes(productId));

    const handleClick = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();

        if (!userId) {
            if (confirm(text.loginRequired)) {
                router.push("/login");
            }
            return;
        }

        void useWishlistStore.getState().toggle(productId);
    };

    return (
        <button
            onClick={handleClick}
            className={cn(
                "group relative p-2 rounded-full transition-all duration-300 hover:bg-white/10 active:scale-90",
                className
            )}
            aria-label={isLiked ? text.unlike : text.like}
        >
            <Heart
                size={iconSize}
                className={cn(
                    "transition-all duration-300",
                    isLiked
                        ? "fill-brand-neon text-brand-neon"
                        : "text-white group-hover:text-brand-neon"
                )}
            />
            {isLiked && (
                <motion.div
                    initial={{ scale: 0, opacity: 1 }}
                    animate={{ scale: 1.5, opacity: 0 }}
                    transition={{ duration: 0.5 }}
                    className="absolute inset-0 bg-brand-neon rounded-full -z-10"
                />
            )}
        </button>
    );
}
