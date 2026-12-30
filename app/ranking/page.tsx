// 인기 순위 캐시의 갱신 주기에 맞춰 페이지를 다시 생성한다.
export const revalidate = 1800;

import { getAllProducts, getPopularProductIds } from "@/lib/products";
import { RankingContent } from "./RankingContent";

export default async function RankingPage() {
    const [products, ids] = await Promise.all([getAllProducts(), getPopularProductIds()]);
    const ranks = new Map(ids.map((id, index) => [id, index]));
    const sortedProducts = products.toSorted((a, b) =>
        (ranks.get(a.id) ?? ids.length) - (ranks.get(b.id) ?? ids.length)
    );
    return <RankingContent products={sortedProducts} />;
}
