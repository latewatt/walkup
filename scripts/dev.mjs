import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const bin = (name) => `./node_modules/.bin/${name}${isWin ? ".cmd" : ""}`;

const children = [
  spawn(bin("tsx"), ["watch", "server/index.ts"], { stdio: "inherit" }),
  spawn(bin("vite"), [], { stdio: "inherit" }),
];

let exiting = false;

function shutdown(code = 0) {
  if (exiting) return;
  exiting = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill("SIGTERM");
    }
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

for (const child of children) {
  child.on("exit", (code) => {
    if (!exiting) {
      shutdown(code ?? 0);
    }
  });
}
