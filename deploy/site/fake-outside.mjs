import { createServer } from "node:http";

export function createFakeOutside({ now = Date.now } = {}) {
  const counts = { upload: 0, remove: 0, create: 0, poll: 0, cancel: 0, unknown: 0 };
  const predictions = new Map();

  return createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    function answer(code, body) {
      res.writeHead(code, {
        "x-potata-fake": "potata-site-check",
        "content-type": "application/json",
      });
      res.end(JSON.stringify(body));
    }

    if (req.method === "GET" && path === "/__fake") return answer(200, counts);

    if (req.method === "POST" && /^\/storage\/v1\/object\/[^/]+\/.+$/.test(path)) {
      // 사진을 보관하지 않고 전송이 끝난 요청만 센다.
      req.on("end", () => {
        counts.upload++;
        answer(200, {});
      });
      req.resume();
      return;
    }
    if (req.method === "DELETE" && /^\/storage\/v1\/object\/[^/]+$/.test(path)) {
      req.resume();
      counts.remove++;
      return answer(200, {});
    }

    if (req.method === "POST" && path === "/v1/predictions") {
      let image;
      try {
        const body = await new Response(req).json();
        image = body?.input?.garment_image;
      } catch {
        return answer(400, {});
      }
      if (typeof image !== "string") return answer(400, {});
      const id = String(++counts.create);
      const delay = image.includes("/never.") ? Infinity : image.includes("/slow-260.") ? 260_000 : 0;
      predictions.set(id, { readyAt: now() + delay, canceled: false });
      return answer(201, { id, status: "starting" });
    }

    const match = /^\/v1\/predictions\/([^/]+)(\/cancel)?$/.exec(path);
    if (match && req.method === (match[2] ? "POST" : "GET") && predictions.has(match[1])) {
      const id = match[1];
      const prediction = predictions.get(id);
      if (match[2]) {
        counts.cancel++;
        prediction.canceled = true;
      } else {
        counts.poll++;
      }
      if (prediction.canceled) return answer(200, { id, status: "canceled" });
      if (now() < prediction.readyAt) return answer(200, { id, status: "processing" });
      return answer(200, { id, status: "succeeded", output: "https://fake-outside.invalid/result.png" });
    }

    counts.unknown++;
    return answer(404, {});
  });
}

if (import.meta.main) createFakeOutside().listen(8080);
