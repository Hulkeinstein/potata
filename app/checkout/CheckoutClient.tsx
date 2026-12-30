"use client";

import { calculateOrderTotals } from "@/lib/shipping";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { ShoppingBag, Package, ArrowLeft } from "lucide-react";
import { useCartStore } from "@/store/cart-store";
import { formatPrice } from "@/lib/utils";
import type { CartItem, CreateOrderRequest, ShippingAddress } from "@/types";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getCommerceMessages } from "@/lib/i18n/commerce-messages";
import { sharedMessages } from "@/lib/i18n/shared-messages";
import { handleOnboardingRequired } from "@/lib/onboarding-required";

import { findQuantityProblem, OrderInputError, UAE_EMIRATES, validateShippingAddress, type ShippingAddressErrors } from "@/lib/order-contract";
import { completeCheckoutAttempt, getCheckoutAttemptKey } from "@/lib/checkout-idempotency";
import { SessionUnavailable } from "@/components/common/SessionUnavailable";
import { confirmSignedOut } from "@/lib/confirm-signed-out";

// 응답 code가 status보다 자세하므로 먼저 본다.
const CODE_MESSAGES = new Map([
    ['COMMERCE_UNAVAILABLE', 'commerceUnavailable'],
    ['ORDER_QUANTITY_LIMIT', 'quantityLimit'],
    ['OPEN_ORDER_LIMIT', 'openOrderLimit'],
    ['ORDER_TOO_FREQUENT', 'orderTooFrequent'],
    ['ORDER_DAILY_LIMIT', 'orderDailyLimit'],
    ['ORDER_CLOSED', 'orderClosed'],
] as const);
type CodeMessage = typeof CODE_MESSAGES extends Map<unknown, infer Message> ? Message : never;
type CheckoutError = CodeMessage | 'orderError' | 'networkError' | 'addressError' | 'orderConflict' | 'retryStateError';

const EMPTY_ADDRESS: ShippingAddress = { recipientName: '', phone: '', countryCode: 'AE', emirate: '', addressLine1: '', addressLine2: '' };

export default function CheckoutClient({ ordersOpen }: { ordersOpen: boolean }) {
    const { locale } = useLanguage();
    const text = getCommerceMessages(locale);
    const { data: session, status } = useSession();
    const { items, clearCart } = useCartStore();
    const loading = status === 'loading';
    const id = session?.user?.id;
    const [ownerId, setOwnerId] = useState<string | null>(null);
    // 재조회 중에는 다른 회원임이 확인되기 전까지 기존 입력을 유지한다.
    const confirmedId = status === 'authenticated' && id ? id : null;
    const userId = loading && (!id || id === ownerId) ? ownerId : confirmedId;
    if (ownerId !== userId) setOwnerId(userId);

    // skipHydration 대응: 수동 rehydrate 트리거 — 완료 여부는 store의 onRehydrateStorage가 판단
    const hasHydrated = useCartStore((s) => s.hasHydrated);
    useEffect(() => {
        useCartStore.persist.rehydrate();
    }, []);

    if (!ordersOpen) {
        return (
            <div className="min-h-screen bg-black pt-20 pb-24 text-white">
                <p role="status" className="max-w-2xl mx-auto px-6 py-24 text-center text-zinc-300">
                    {text.commerceUnavailable}
                </p>
            </div>
        );
    }

    // hydration 완료 전 스켈레톤
    if (!hasHydrated) {
        return (
            <div className="min-h-screen bg-black pt-20 pb-24 text-white">
                <div className="max-w-2xl mx-auto px-6 space-y-4 animate-pulse">
                    <div className="h-8 w-48 bg-zinc-800 rounded" />
                    <div className="h-40 bg-zinc-900 rounded-xl" />
                    <div className="h-40 bg-zinc-900 rounded-xl" />
                </div>
            </div>
        );
    }

    const sessionKey = userId ? `member:${userId}` : status;
    return (
        <CheckoutContent key={items.length ? sessionKey : 'empty'} userId={userId}
            loading={loading} items={items} clearCart={clearCart} />
    );
}

function CheckoutContent({ userId, loading, items, clearCart }: {
    userId: string | null;
    loading: boolean;
    items: CartItem[];
    clearCart: () => void;
}) {
    const { locale } = useLanguage();
    const text = getCommerceMessages(locale);
    const router = useRouter();
    const submissionLock = useRef(false);
    const [address, setAddress] = useState(EMPTY_ADDRESS);
    const [errors, setErrors] = useState<ShippingAddressErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState<CheckoutError | null>(null);
    const [openOrderId, setOpenOrderId] = useState<string | null>(null);
    const [checkFailed, setCheckFailed] = useState(false);
    const mounted = useRef(true);
    // 회원 전환과 동시에 이전 요청의 이동과 장바구니 변경을 차단한다.
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    if (checkFailed) return <SessionUnavailable />;

    const subtotal = items.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
    const { shipping, total } = calculateOrderTotals(subtotal);

    const quantityProblem = findQuantityProblem(items.map((item) => ({ productId: item.product.id, quantity: item.quantity, size: item.size, color: item.color }))) !== null;
    const shownError = quantityProblem ? 'quantityLimit' : errorMessage;

    const handleLogin = async () => {
        if (loading || userId || submissionLock.current) return;
        submissionLock.current = true;
        const signedOut = await confirmSignedOut();
        if (!mounted.current) return;
        if (signedOut) router.push('/login?callbackUrl=/checkout');
        else setCheckFailed(true);
    };

    const changeField = (field: keyof ShippingAddress, value: string) => {
        setAddress({ ...address, [field]: value });
        if (errors[field]) setErrors({ ...errors, [field]: undefined });
    };

    const fieldError = (field: keyof ShippingAddress) => {
        const reason = errors[field];
        if (!reason) return null;
        let message: string = text[reason];
        if (field === 'phone' && reason === 'invalid') message = text.invalidPhone;
        if (field === 'recipientName' && reason === 'tooShort') message = text.nameTooShort;
        if (field === 'addressLine1' && reason === 'tooShort') message = text.streetTooShort;
        if (field === 'emirate') message = text.emirateRequired;
        return <p id={`${field}-error`} className="mt-1 text-sm text-red-400">{message}</p>;
    };

    const handleOrder = async (form: HTMLFormElement) => {
        if (!userId || loading || items.length === 0 || quantityProblem || submissionLock.current) return;
        setErrorMessage(null);
        const result = validateShippingAddress(address);
        if (!result.ok) {
            setErrors(result.error);
            const first = form.elements.namedItem(Object.keys(result.error)[0]);
            if (first instanceof HTMLElement) first.focus();
            return;
        }
        submissionLock.current = true;
        setIsSubmitting(true);

        const request: Omit<CreateOrderRequest, 'idempotencyKey'> = {
            items: items.map((i) => ({
                productId: i.product.id,
                quantity: i.quantity,
                size: i.size,
                color: i.color,
            })),
            shippingAddress: result.value,
        };

        try {
            let key: string;
            try { key = await getCheckoutAttemptKey(request, userId); }
            catch (error) {
                if (mounted.current) setErrorMessage(error instanceof OrderInputError ? 'addressError' : 'retryStateError');
                return;
            }
            if (!mounted.current) return;
            const payload: CreateOrderRequest = { ...request, idempotencyKey: key, ownerId: userId };
            const res = await fetch("/api/orders", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
            });

            if (!mounted.current) return;
            if (res.status === 401) {
                setAddress(EMPTY_ADDRESS);
                router.push("/login?callbackUrl=/checkout");
                return;
            }

            const data = await res.json();
            if (!mounted.current) return;

            if (res.ok && data.success) {
                completeCheckoutAttempt(key);
                clearCart();
                // 서버 장바구니도 비움 — 재로그인/다른 기기에서 주문 완료한 cart가 되살아나지 않게
                void fetch("/api/cart", {
                    method: "PUT",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ items: [], ownerId: userId }),
                }).catch(() => {});
                router.push("/mypage/orders");
                return;
            }

            if (handleOnboardingRequired(data, sharedMessages[locale])) return;

            // 닫힌 주문의 key를 지워야 다음 요청이 새 주문이 된다.
            if (data.code === 'ORDER_CLOSED') completeCheckoutAttempt(key);
            setOpenOrderId(data.code === 'OPEN_ORDER_LIMIT' && typeof data.orderIds?.[0] === 'string' ? data.orderIds[0] : null);
            setErrorMessage(CODE_MESSAGES.get(data.code)
                ?? (res.status === 400 ? 'addressError' : res.status === 409 ? 'orderConflict' : 'orderError'));
        } catch {
            if (mounted.current) setErrorMessage('networkError');
        } finally {
            submissionLock.current = false;
            if (mounted.current) setIsSubmitting(false);
        }
    };

    const summary = (
        <>
            {/* 상품 목록 */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.05 }}
                className="bg-zinc-900/50 border border-white/5 rounded-xl overflow-hidden mb-6"
            >
                <div className="p-4 border-b border-white/5">
                    <h2 className="text-sm font-bold text-zinc-400 uppercase tracking-widest">{text.products}</h2>
                </div>
                <div className="divide-y divide-white/5">
                    {items.map((item) => (
                        <div
                            key={`${item.product.id}-${item.color ?? "default"}-${item.size ?? "default"}`}
                            className="flex gap-4 p-4"
                        >
                            {/* 이미지 */}
                            <div className="relative w-16 h-20 shrink-0 bg-zinc-800 rounded-md overflow-hidden">
                                <Image
                                    src={item.product.imageUrl}
                                    alt={item.product.name}
                                    fill
                                    className="object-cover"
                                />
                            </div>

                            {/* 정보 */}
                            <div className="flex-1 flex flex-col justify-between">
                                <div>
                                    <p className="text-xs text-zinc-500 font-medium uppercase tracking-wider">
                                        {item.product.brand}
                                    </p>
                                    <p className="text-sm font-bold text-white line-clamp-2 mt-0.5">
                                        {item.product.name}
                                    </p>
                                    {(item.color || item.size) && (
                                        <p className="text-xs text-zinc-400 mt-1">
                                            {[item.color, item.size].filter(Boolean).join(" / ")}
                                        </p>
                                    )}
                                </div>
                                <div className="flex items-center justify-between mt-2">
                                    <p className="text-sm font-bold text-brand-neon">
                                        {formatPrice(item.product.price)}
                                    </p>
                                    <p className="text-xs text-zinc-400">
                                        {text.quantity} {item.quantity}
                                    </p>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </motion.div>

            {/* 결제 요약 */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="bg-zinc-900/50 border border-white/5 rounded-xl p-6 mb-6"
            >
                <h2 className="text-sm font-bold text-zinc-400 uppercase tracking-widest mb-4">{text.summary}</h2>
                <div className="space-y-3">
                    <div className="flex justify-between text-sm text-zinc-300">
                        <span>{text.subtotal}</span>
                        <span>{formatPrice(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-sm text-zinc-300">
                        <span>{text.shipping}</span>
                        <span>{shipping === 0 ? text.free : formatPrice(shipping)}</span>
                    </div>
                    {shipping > 0 && (
                        <p className="text-xs text-zinc-500">
                            {text.shippingHint}
                        </p>
                    )}
                    <div className="flex justify-between text-base font-bold text-white pt-3 border-t border-white/5">
                        <span>{text.total}</span>
                        <span className="text-brand-neon">{formatPrice(total)}</span>
                    </div>
                </div>
            </motion.div>
        </>
    );

    return (
        <div className="min-h-screen bg-black pt-20 pb-24 text-white">
            <div className="max-w-2xl mx-auto px-6">

                {/* 헤더 */}
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-4 mb-10"
                >
                    <button
                        onClick={() => router.back()}
                        className="p-2 hover:bg-white/10 rounded-full transition-colors text-zinc-400 hover:text-white"
                        aria-label={text.back}
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="flex items-center gap-2">
                        <ShoppingBag className="w-6 h-6 text-brand-neon" />
                        <h1 className="text-2xl font-bold font-outfit">{text.review}</h1>
                    </div>
                </motion.div>

                {/* 빈 카트 */}
                {items.length === 0 ? (
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex flex-col items-center justify-center text-center py-24 space-y-6"
                    >
                        <ShoppingBag className="w-20 h-20 text-zinc-700" />
                        <div className="space-y-2">
                            <p className="text-xl font-bold text-zinc-300">{text.empty}</p>
                            <p className="text-sm text-zinc-500">{text.emptyHint}</p>
                        </div>
                        <div className="flex gap-4">
                            <Link
                                href="/"
                                className="px-6 py-3 bg-zinc-900 border border-white/10 rounded-xl text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors font-medium text-sm"
                            >
                                {text.home}
                            </Link>
                            <Link
                                href="/shop"
                                className="px-6 py-3 bg-linear-to-r from-brand-neon to-purple-500 text-black rounded-xl font-bold text-sm hover:opacity-90 transition-opacity"
                            >
                                {text.start}
                            </Link>
                        </div>
                    </motion.div>
                ) : !userId ? (
                    <>
                        {summary}
                        {!loading && (
                            <>
                                <p className="mb-3 text-center text-sm text-zinc-300">{text.loginHint}</p>
                                <button type="button" onClick={handleLogin} className="w-full py-4 bg-brand-neon text-black font-bold text-lg rounded-xl">
                                    {text.login}
                                </button>
                            </>
                        )}
                    </>
                ) : (
                    <form noValidate onSubmit={(event) => { event.preventDefault(); void handleOrder(event.currentTarget); }}>
                        <fieldset className="bg-zinc-900/50 border border-white/5 rounded-xl p-6 mb-6 space-y-4" disabled={isSubmitting}>
                            <legend className="text-sm font-bold text-zinc-300 px-2">{text.deliveryAddress}</legend>
                            <p className="text-xs text-zinc-400">{text.country}: United Arab Emirates (AE)</p>
                            {(['recipientName', 'phone', 'addressLine1', 'addressLine2'] as const).map((field) => (
                                <div key={field} className="text-sm text-zinc-300">
                                    <label htmlFor={field}>{text[field]}</label>
                                    <input id={field} name={field} value={address[field] ?? ''} required={field !== 'addressLine2'} minLength={field === 'recipientName' ? 2 : field === 'addressLine1' ? 5 : undefined} maxLength={field === 'recipientName' ? 100 : field === 'phone' ? 30 : 250}
                                        type={field === 'phone' ? 'tel' : 'text'} autoComplete={field === 'recipientName' ? 'shipping name' : field === 'phone' ? 'shipping tel' : field === 'addressLine1' ? 'shipping address-line1' : 'shipping address-line2'}
                                        aria-invalid={!!errors[field]} aria-describedby={errors[field] ? `${field}-error` : undefined}
                                        onChange={(event) => changeField(field, event.target.value)}
                                        className="block mt-1 w-full bg-black border border-white/20 rounded-lg p-3 text-white" />
                                    {fieldError(field)}
                                    {field === 'phone' && <p className="mt-1 text-xs text-zinc-400">{text.phoneHint}</p>}
                                </div>
                            ))}
                            <div className="text-sm text-zinc-300">
                                <label htmlFor="emirate">{text.emirate}</label>
                                <select id="emirate" name="emirate" required value={address.emirate} autoComplete="shipping address-level1"
                                    aria-invalid={!!errors.emirate} aria-describedby={errors.emirate ? 'emirate-error' : undefined}
                                    onChange={(event) => changeField('emirate', event.target.value)} className="block mt-1 w-full bg-black border border-white/20 rounded-lg p-3 text-white">
                                    <option value="">{text.selectEmirate}</option>
                                    {UAE_EMIRATES.map((emirate) => <option key={emirate}>{emirate}</option>)}
                                </select>
                                {fieldError('emirate')}
                            </div>
                        </fieldset>
                        {summary}

                        {/* 에러 메시지 */}
                        {shownError && (
                            <motion.p
                                role="alert"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                className="text-red-400 text-sm text-center bg-red-400/10 rounded-lg px-4 py-3 mb-4"
                            >
                                {text[shownError]}
                                {shownError === 'openOrderLimit' && (
                                    <Link href={`/mypage/orders${openOrderId ? `#order-${openOrderId}` : ''}`} className="block mt-2 underline underline-offset-4">
                                        {text.viewUnpaidOrders}
                                    </Link>
                                )}
                            </motion.p>
                        )}

                        {/* 주문하기 버튼 */}
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.15 }}
                        >
                            <button
                                type="submit"
                                disabled={isSubmitting || items.length === 0 || quantityProblem || loading}
                                className="w-full py-4 bg-linear-to-r from-brand-neon to-purple-500 text-black font-bold text-lg rounded-xl flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                <Package className="w-5 h-5" />
                                {isSubmitting ? text.submitting : text.submit}
                            </button>
                            {errorMessage !== 'commerceUnavailable' && (
                                <p className="text-xs text-zinc-500 text-center mt-3">
                                    {text.pendingNotice}
                                </p>
                            )}
                        </motion.div>
                    </form>
                )}

            </div>
        </div>
    );
}
