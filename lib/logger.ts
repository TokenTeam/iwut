import { FileLogger, LogLevel } from "react-native-file-logger";
import {
  logger as nativeLogger,
  type transportFunctionType,
} from "react-native-logs";

import { IS_DEV } from "@/constants/is-dev";
import { appendLog, type LogLevelName } from "@/lib/log-buffer";

const isDebug = __DEV__ || IS_DEV;
const pending: { level: LogLevel; message: string }[] = [];
let fileReady = false;
let fileFailed = false;

const transport: transportFunctionType<object> = ({
  msg,
  level,
  extension,
}) => {
  const message = msg.trim();
  const method = level.text as LogLevelName;
  appendLog(method, extension, message);
  console[method](message);
  writeFileLog(level.severity, message);
};

export function logLocalInfo(module: string, message: string) {
  appendLog("info", module, message);
  writeFileLog(LogLevel.Info, message);
}

function writeFileLog(level: LogLevel, message: string) {
  if (fileFailed) return;
  if (fileReady) {
    FileLogger.write(level, message);
  } else {
    if (pending.length >= 100) pending.shift();
    pending.push({ level, message });
  }
}

export const logger = nativeLogger.createLogger({
  severity: isDebug ? "debug" : "info",
  levels: {
    debug: LogLevel.Debug,
    info: LogLevel.Info,
    warn: LogLevel.Warning,
    error: LogLevel.Error,
  },
  transport,
  async: false,
  printDate: false,
  fixedExtLvlLength: false,
});

void FileLogger.configure({
  captureConsole: false,
  logLevel: isDebug ? LogLevel.Debug : LogLevel.Info,
  dailyRolling: true,
  maximumFileSize: 1024 * 512,
  maximumNumberOfFiles: 5,
})
  .then(() => {
    fileReady = true;
    for (const entry of pending) {
      FileLogger.write(entry.level, entry.message);
    }
    pending.length = 0;
  })
  .catch(() => {
    fileFailed = true;
    pending.length = 0;
    console.warn("[Logger] Init failed");
  });
