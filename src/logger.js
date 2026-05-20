import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const appLogPath = "logs/app.log";
const errorLogPath = "logs/error.log";

function timestamp() {
  return new Date().toISOString();
}

function format(level, message, meta) {
  const extra = meta ? ` ${JSON.stringify(meta)}` : "";
  return `[${timestamp()}] [${level}] ${message}${extra}`;
}

async function writeLine(filePath, line) {
  try {
    await mkdir(dirname(filePath), { recursive: true });
    await appendFile(filePath, `${line}\n`, "utf8");
  } catch (error) {
    console.error(format("ERROR", "Failed to write log file", {
      filePath,
      error: error.message
    }));
  }
}

export const logger = {
  info(message, meta) {
    const line = format("INFO", message, meta);
    console.log(line);
    void writeLine(appLogPath, line);
  },

  warn(message, meta) {
    const line = format("WARN", message, meta);
    console.warn(line);
    void writeLine(appLogPath, line);
  },

  error(message, errorOrMeta) {
    const meta =
      errorOrMeta instanceof Error
        ? { message: errorOrMeta.message, stack: errorOrMeta.stack }
        : errorOrMeta;

    const line = format("ERROR", message, meta);
    console.error(line);
    void writeLine(appLogPath, line);
    void writeLine(errorLogPath, line);
  }
};
