// next.config.ts가 불러오는 파일이다. "server-only"와 `@/` 경로를 쓰면 설정을 읽지 못한다.

type Env = Readonly<Record<string, string | undefined>>;
interface ImagePattern {
  readonly protocol: "https" | "http";
  readonly hostname: string;
  readonly port?: string;
  readonly pathname?: string;
}

const SITE_PATTERNS: readonly ImagePattern[] = [
  { protocol: "https", hostname: "images.unsplash.com" },
  { protocol: "https", hostname: "api.dicebear.com" },
  { protocol: "https", hostname: "kream-phinf.pstatic.net" },
  // Supabase Storage (OOTD 업로드 이미지) — public 버킷 오브젝트
  { protocol: "https", hostname: "ptosrqkdatrygksyuvpm.supabase.co", pathname: "/storage/v1/object/public/**" },
  // Google 계정 프로필 사진(OAuth 로그인 유저 아바타)
  { protocol: "https", hostname: "lh3.googleusercontent.com" },
];
// `*`가 들어오면 허용 범위가 조용히 넓어지므로 쓸 수 있는 글자를 정해 둔다.
const IMAGE_BASE_URL = /^https:\/\/([A-Za-z0-9.-]+)((?:\/[A-Za-z0-9._~-]+)*)\/?$/;

/** 상품 사진 저장소의 공개 주소. 오류에 값을 넣지 않으려고 이유를 돌려주지 않는다. */
export function parseImageBaseUrl(raw: string): { readonly ok: true; readonly value: ImagePattern } | { readonly ok: false } {
  const match = IMAGE_BASE_URL.exec(raw);
  if (!match || raw.includes("..")) return { ok: false };
  return { ok: true, value: { protocol: "https", hostname: match[1].toLowerCase(), pathname: `${match[2]}/**` } };
}

/** 이 PC에서 켠 Medusa가 내주는 사진. 운영 주소에서는 언제나 null이다. */
function localPattern(env: Env): ImagePattern | null {
  if (env.CATALOG_SOURCE !== "medusa" || !URL.canParse(env.MEDUSA_URL ?? "")) return null;
  const { protocol, hostname, port } = new URL(env.MEDUSA_URL as string);
  return protocol === "http:" && hostname === "127.0.0.1" ? { protocol: "http", hostname, port, pathname: "/static/**" } : null;
}

/** `next.config.ts`의 이미지 설정. 저장소 주소가 틀리면 사진이 조용히 빠지지 않도록 build를 멈춘다. */
export function catalogImageConfig(env: Env): { remotePatterns: ImagePattern[]; dangerouslyAllowLocalIP?: true } {
  const remotePatterns = [...SITE_PATTERNS];
  if (env.CATALOG_IMAGE_BASE_URL) {
    const store = parseImageBaseUrl(env.CATALOG_IMAGE_BASE_URL);
    if (!store.ok) throw new Error("CATALOG_IMAGE_BASE_URL의 형식이 틀렸습니다. https 주소와 경로만 넣을 수 있습니다.");
    remotePatterns.push(store.value);
  }
  const local = localPattern(env);
  if (!local) return { remotePatterns };
  // Next는 내부 주소의 사진을 막는다. 이 PC의 시험에서만 연다.
  return { remotePatterns: [...remotePatterns, local], dangerouslyAllowLocalIP: true };
}

/** 화면이 보여 줄 수 있는 사진 주소인지 본다. 판정은 Next의 이미지 설정과 같아야 한다. */
export function createImageCheck(env: Env): (url: string) => boolean {
  const { remotePatterns } = catalogImageConfig(env);
  return (url) => {
    if (url.startsWith("/")) return /^\/products\/./.test(url) && !/\/\/|\.\.|%2e|[\\?#]/i.test(url);
    if (!URL.canParse(url)) return false;
    const { protocol, hostname, port, pathname } = new URL(url);
    return remotePatterns.some(
      (pattern) =>
        `${pattern.protocol}:` === protocol &&
        pattern.hostname === hostname &&
        (pattern.port === undefined || pattern.port === port) &&
        (pattern.pathname === undefined || pathname.startsWith(pattern.pathname.slice(0, -"**".length))),
    );
  };
}
