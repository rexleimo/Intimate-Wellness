import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("./", import.meta.url));
const executable = fileURLToPath(new URL("./.venv/Scripts/python.exe", import.meta.url));
const child = spawn(executable, process.argv.slice(2), {
  cwd,
  stdio: "inherit",
  env: { ...process.env, PYTHONUNBUFFERED: "1" },
});
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
