// @vitest-environment node
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { createFakeOutside } from "./fake-outside.mjs";

it("Caddy는 사이트와 가짜 서버에만 요청을 전달한다", () => {
  const config = readFileSync(new URL("./Caddyfile", import.meta.url), "utf8");
  const targets = Array.from(config.matchAll(/\breverse_proxy\s+([^\r\n]+)/g), (m) => m[1].trim());
  expect(targets.sort()).toEqual(["fake-outside:8080", "site:3000"]);
});

describe("가짜 외부 서비스", () => {
  let time: number;
  let origin: string;

  beforeEach(async () => {
    time = 0;
    const server = createFakeOutside({ now: () => time });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("시험 포트를 찾지 못했습니다.");
    origin = `http://127.0.0.1:${address.port}`;
    return async () => {
      server.close();
      await once(server, "close");
    };
  });

  async function request(path: string, method = "GET", body?: string, status = 200) {
    const response = await fetch(origin + path, { method, body });
    expect(response.status).toBe(status);
    expect(response.headers.get("x-potata-fake")).toBe("potata-site-check");
    return response.json();
  }

  async function create(file: string) {
    const body = JSON.stringify({ input: { garment_image: `https://fake-outside.invalid/${file}` } });
    const prediction = await request("/v1/predictions", "POST", body, 201);
    expect(prediction).toEqual({ id: expect.any(String), status: "starting" });
    return `/v1/predictions/${prediction.id}`;
  }

  it("느린 요청은 260초부터 성공하고 일반 요청은 바로 성공한다", async () => {
    const slow = await create("slow-260.jpg");
    const normal = await create("normal.jpg");
    expect((await request(normal)).status).toBe("succeeded");
    time = 259_000;
    expect((await request(slow)).status).toBe("processing");
    time = 260_000;
    expect(await request(slow)).toMatchObject({
      status: "succeeded",
      output: "https://fake-outside.invalid/result.png",
    });
    expect(await request("/__fake")).toMatchObject({ create: 2, poll: 3 });
  });

  it("한 시간이 지나도 처리 중인 요청은 취소한 뒤에도 취소 상태를 유지한다", async () => {
    const path = await create("never.jpg");
    time = 3_600_000;
    expect((await request(path)).status).toBe("processing");
    expect((await request(path + "/cancel", "POST")).status).toBe("canceled");
    expect((await request(path)).status).toBe("canceled");
    expect((await request("/__fake")).cancel).toBe(1);
  });

  it("올리기와 삭제는 성공하고 모르는 주소는 404이며 횟수만 공개한다", async () => {
    const bucket = "/storage/v1/object/profile-images";
    await request(bucket + "/user/photo.jpg", "POST", "photo");
    await request(bucket, "DELETE", JSON.stringify({ prefixes: ["user/photo.jpg"] }));
    await request("/unknown", "GET", undefined, 404);
    expect(await request("/__fake")).toEqual({
      upload: 1, remove: 1, create: 0, poll: 0, cancel: 0, unknown: 1,
    });
  });
});
