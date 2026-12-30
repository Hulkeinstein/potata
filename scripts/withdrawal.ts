import { readFile, writeFile } from "node:fs/promises";
import { createRequire, type ResolveHook } from "node:module";
import { require as load } from "tsx/cjs/api";

// Node 22의 동기 해석 훅으로 이 명령에서만 Vitest와 같은 대체 모듈을 쓴다.
const { registerHooks } = createRequire(import.meta.url)("node:module") as {
  registerHooks(options: { resolve: ResolveHook }): void;
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") {
      return { shortCircuit: true, url: new URL("../test/stubs/server-only.ts", import.meta.url).href };
    }
    return next(specifier, context);
  },
});
const tasks: typeof import("../lib/withdrawal-replay") = load("../lib/withdrawal-replay.ts", import.meta.url);
const { prisma }: typeof import("../lib/prisma") = load("../lib/prisma.ts", import.meta.url);

const usage = `사용법:
  node scripts/withdrawal.ts export <사건파일> [--apply]
  node scripts/withdrawal.ts replay <사건파일>... [--apply]
  node scripts/withdrawal.ts photos [사건파일...] [--apply]`;

async function run(args: string[]) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const apply = args.at(-1) === "--apply";
  if (apply) args.pop();
  const [command, ...files] = args;
  if (!["photos", "export", "replay"].includes(command)
    || (command === "export" && files.length !== 1)
    || (command === "replay" && !files.length)
    || files.some(file => !file || file.startsWith("-"))) {
    console.error(usage);
    process.exitCode = 1;
    return;
  }
  const target = new URL(process.env.DATABASE_URL ?? "");
  if (!["postgres:", "postgresql:"].includes(target.protocol) || !target.hostname
    || !/^\/[\w.-]+$/.test(target.pathname) || ["host", "database", "dbname", "port"].some(k => target.searchParams.has(k))) {
    throw new Error("DB 대상 확인 실패");
  }
  console.log(`${apply ? "실행" : "미리보기"} DB 호스트 ${target.host} / 이름 ${target.pathname.slice(1)}`);
  if (command === "photos") console.log(tasks.withdrawalPhotoTarget());
  if (command === "export") {
    const events = await tasks.exportWithdrawalEvents();
    if (apply) await writeFile(files[0], JSON.stringify(events), { flag: "wx", mode: 0o600 });
    console.log(`탈퇴 사건 ${events.length}건`);
    return;
  }
  const contents: unknown[] = [];
  for (const file of files) contents.push(JSON.parse(await readFile(file, "utf8")));
  const events = tasks.mergeWithdrawalEvents(contents);
  if (command === "photos") {
    const result = await tasks.retryWithdrawalPhotos(apply, events);
    const { total, pending } = result;
    console.log(`사진 정리 대상 ${total}명`);
    if (!apply) {
      console.log(`DB에서 확인된 탈퇴 ${result.withdrawn}명 / 파일로만 확인되고 DB에 없는 회원 ${result.missing}명 / 파일에 있으나 탈퇴 전인 회원 ${result.active}명`);
    }
    if (apply) console.log(`남은 회원 ${pending}명`);
    if (pending) process.exitCode = 1;
    return;
  }
  const { applied, missing, skipped, pending, admins } = await tasks.replayWithdrawals(events, apply);
  console.log(`대상 ${events.length - missing - skipped - admins}명 / 복원본에 없는 회원 ${missing}명 / 이미 탈퇴 ${skipped}명 / 관리자라서 건너뜀 ${admins}명`);
  console.log("사진 정리에도 같은 사건 파일을 모두 사용하세요. node scripts/withdrawal.ts photos <사건파일>...");
  if (apply) console.log(`재적용 ${applied}명 / 남은 회원 ${pending}명`);
  if (pending) process.exitCode = 1;
}

run(process.argv.slice(2)).finally(() => prisma.$disconnect()).catch(error => {
  console.error(error instanceof tasks.WithdrawalPreflightError
    ? error.message
    : "처리 중단. DB 대상과 연결, 사건 파일 형식과 내보낼 파일의 중복 여부를 확인하세요.");
  process.exitCode = 1;
});
