import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { logger } from "@/lib/logger";

let pendingShare: Promise<void> = Promise.resolve();
const exportLifetime = 60 * 60 * 1000;
const exportName =
  /^(?:iwut_courses_\d+\.json|dev\.tokenteam\.iwut_logs_\d+\.zip)$/;
const pendingExports = new Set<string>();

function removeExport(file: File) {
  try {
    if (file.exists) file.delete();
  } catch {
    logger.warn("Failed to remove temporary export");
  }
}

function expiredExports() {
  const files: File[] = [];
  try {
    const cutoff = Date.now() - exportLifetime;
    for (const file of Paths.cache.list()) {
      if (!(file instanceof File) || !exportName.test(file.name)) continue;
      if (pendingExports.has(file.uri)) continue;
      const modified = file.lastModified;
      if (modified != null && modified <= cutoff) files.push(file);
    }
  } catch {
    logger.warn("Failed to inspect temporary exports");
  }
  return files;
}

export function cleanExpiredExports() {
  expiredExports().forEach(removeExport);
}

export function expiredExportBytes() {
  return expiredExports().reduce((sum, file) => sum + file.size, 0);
}

export async function shareExport(
  name: string,
  data: string | Uint8Array,
  options: Sharing.SharingOptions,
) {
  const file = new File(Paths.cache, name);
  pendingExports.add(file.uri);
  try {
    await file.write(data);
    const share = pendingShare.then(() =>
      Sharing.shareAsync(file.uri, options),
    );
    pendingShare = share.catch(() => {});
    await share;
    // Android 分享面板返回时，接收方可能尚未读取文件
    setTimeout(() => removeExport(file), exportLifetime);
  } catch (error) {
    removeExport(file);
    throw error;
  } finally {
    pendingExports.delete(file.uri);
  }
}
