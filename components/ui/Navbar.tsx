"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { buildLoginUrl } from "@/lib/login-url";
import { useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { ShoppingBag, Menu, User, Sparkles, X, Search, Heart } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_LINKS } from "@/lib/constants";
import { SearchOverlay } from "@/components/search/SearchOverlay";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { clearCartForSignOut, useCartStore } from "@/store/cart-store";
import { NotificationNavLink } from "@/components/ui/NotificationNavLink";
import { useLanguage } from '@/components/providers/LanguageProvider';
import { sharedMessages } from '@/lib/i18n/shared-messages';

export function Navbar() {
    const { locale } = useLanguage();
    const text = sharedMessages[locale];
    const navLabels = { '/category': text.category, '/shop': text.shop, '/what-to-wear': text.ootd, '/for-you': text.forYou, '/ranking': text.ranking, '/brands': text.brands };
    const { data: session, status } = useSession();
    const router = useRouter();
    const loginUrl = buildLoginUrl(usePathname() ?? "/", useSearchParams()?.toString() ?? "");
    const { toggleCart, items: cartItems } = useCartStore();
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const isLoggedIn = status === "authenticated";

    const handleAuthClick = async () => {
        if (isLoggedIn) {
            clearCartForSignOut();
            await signOut({ redirect: false });
            router.refresh();
            return;
        }

        router.push(buildLoginUrl(window.location.pathname, window.location.search));
    };

    const toggleMobileMenu = () => setIsMobileMenuOpen((prev) => !prev);
    const closeMobileMenu = () => setIsMobileMenuOpen(false);

    return (
        <>
            <nav
                className="fixed top-0 left-0 right-0 z-50 transition-all duration-300 bg-black/60 backdrop-blur-xl border-b border-white/5"
                role="navigation"
                aria-label={text.mainNavigation}
            >
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-between h-16">
                        {/* Logo */}
                        <Link
                            href="/"
                            className="text-2xl font-black tracking-tighter text-white hover:text-purple-400 transition-colors uppercase"
                            aria-label={text.home}
                        >
                            POTATA
                        </Link>

                        {/* Desktop Navigation */}
                        <div className="hidden md:flex items-center space-x-8" role="menubar">
                            {NAV_LINKS.map((link) => (
                                <Link
                                    key={link.href}
                                    href={link.href}
                                    className="text-sm font-bold text-gray-400 hover:text-white transition-colors relative py-1"
                                    role="menuitem"
                                >
                                    {navLabels[link.href]}
                                </Link>
                            ))}
                            <Link
                                href="/try-on"
                                className="group flex items-center space-x-1 text-sm font-bold text-purple-400 hover:text-purple-300 transition-colors scale-100 hover:scale-105 active:scale-95"
                                role="menuitem"
                            >
                                <Sparkles className="w-4 h-4" aria-hidden="true" />
                                <span className="text-glow">AI STUDIO</span>
                            </Link>
                        </div>

                        <div className="flex items-center space-x-2 sm:space-x-4">
                            <button
                                onClick={() => setIsSearchOpen(true)}
                                aria-label={text.search}
                                className="p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                            >
                                <Search className="w-5 h-5" />
                            </button>

                            <Link
                                href="/liked"
                                className="p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                                aria-label={text.wishlist}
                            >
                                <div className="relative">
                                    <Heart className="w-5 h-5" />
                                </div>
                            </Link>

                            {isLoggedIn && <NotificationNavLink />}

                            {isLoggedIn && (
                                <span
                                    className="text-[10px] font-bold px-2 py-1 rounded-full border border-purple-500 text-purple-400 hidden sm:block"
                                    aria-label={text.accountName}
                                >
                                    {session?.user.name ?? text.account}
                                </span>
                            )}

                            <Link
                                href={isLoggedIn ? "/mypage" : loginUrl}
                                className="p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                                aria-label={text.profile}
                            >
                                <User className="w-5 h-5" aria-hidden="true" />
                            </Link>

                            <button
                                onClick={toggleCart}
                                className="p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-full transition-colors relative"
                                aria-label={text.cart}
                            >
                                <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                                {cartItems.length > 0 && (
                                    <span
                                        className="absolute top-1 right-1 w-1.5 h-1.5 bg-brand-neon shadow-[0_0_5px_rgba(204,243,129,0.5)] rounded-full"
                                        aria-hidden="true"
                                    />
                                )}
                            </button>

                            {/* Mobile Menu Toggle */}
                            <button
                                className="md:hidden p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                                onClick={toggleMobileMenu}
                                aria-label={isMobileMenuOpen ? text.closeMenu : text.openMenu}
                                aria-expanded={isMobileMenuOpen}
                                aria-controls="mobile-menu"
                            >
                                {isMobileMenuOpen ? (
                                    <X className="w-5 h-5" aria-hidden="true" />
                                ) : (
                                    <Menu className="w-5 h-5" aria-hidden="true" />
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            </nav >

            <SearchOverlay isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
            <CartDrawer />

            {/* Mobile Menu Overlay */}
            {
                isMobileMenuOpen && (
                    <div
                        className="fixed inset-0 bg-black/50 z-40 md:hidden"
                        onClick={closeMobileMenu}
                        aria-hidden="true"
                    />
                )
            }

            {/* Mobile Menu Panel */}
            <div
                id="mobile-menu"
                className={cn(
                    "fixed top-16 left-0 right-0 bg-black/95 backdrop-blur-xl z-40 md:hidden transition-all duration-300 ease-in-out border-b border-white/10 shadow-lg",
                    isMobileMenuOpen
                        ? "opacity-100 translate-y-0"
                        : "opacity-0 -translate-y-4 pointer-events-none"
                )}
                role="menu"
                aria-label={text.mobileNavigation}
            >
                <div className="max-w-7xl mx-auto px-4 py-4">
                    <div className="flex flex-col space-y-1">
                        {NAV_LINKS.map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                onClick={closeMobileMenu}
                                className="text-sm font-bold py-3 px-4 rounded-lg hover:bg-white/10 text-gray-300 hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-brand-neon"
                                role="menuitem"
                            >
                                {navLabels[link.href]}
                            </Link>
                        ))}
                        <Link
                            href="/try-on"
                            onClick={closeMobileMenu}
                            className="flex items-center space-x-2 text-sm font-bold py-3 px-4 rounded-lg bg-black text-white hover:bg-gray-800 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-neon"
                            role="menuitem"
                        >
                            <Sparkles className="w-4 h-4" aria-hidden="true" />
                            <span>AI STUDIO</span>
                        </Link>
                    </div>

                    {/* Mobile Auth Button */}
                    <div className="mt-4 pt-4 border-t border-white/10">
                        <button
                            onClick={async () => {
                                await handleAuthClick();
                                closeMobileMenu();
                            }}
                            className={cn(
                                "w-full py-3 rounded-lg font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-brand-neon",
                                isLoggedIn
                                    ? "border border-brand-neon text-brand-neon"
                                    : "bg-white/10 text-gray-300 hover:bg-white/20"
                            )}
                        >
                            {isLoggedIn ? text.logout : text.login}
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
}
