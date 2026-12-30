// Local dev and preview. Production hosts can run the two artifacts separately.
import { resolve } from "node:path";
import { execFileSync, spawn } from "node:child_process";

const preview = process.argv[2] === "start";
const compile = Bun.spawn(
  [
    "cargo",
    "build",
    "--locked",
    "--message-format=json-render-diagnostics",
    ...(preview ? ["--release"] : []),
  ],
  { cwd: "backend", stderr: "inherit", stdout: "pipe" },
);
const output = await new Response(compile.stdout).text();
if (await compile.exited) process.exit(1);
const binary = output
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .find(
    (entry) => entry.executable && entry.target.name === "portfolio-api",
  )?.executable;
if (!binary) throw new Error("Missing Rust API executable");
const env = {
  ...process.env,
  NODE_ENV: preview ? "production" : "development",
};
const api = spawn(binary, [], { env: { ...env, PORT: "" }, stdio: "inherit" });
const node = execFileSync("node", ["-p", "process.execPath"], {
  encoding: "utf8",
}).trim();
const web = spawn(
  node,
  [
    resolve("node_modules/next/dist/bin/next"),
    ...(preview ? ["start"] : ["dev", "--turbopack"]),
  ],
  { env, stdio: "inherit" },
);
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of [api, web]) {
    if (child.exitCode === null) child.kill("SIGTERM");
  }
}
for (const child of [api, web]) {
  child.on("error", (err) => {
    console.error(err.message);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 1));
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
