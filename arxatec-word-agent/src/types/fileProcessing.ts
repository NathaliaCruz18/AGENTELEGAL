/** Alineado con `FILE_PROCESSING_STATUSES` de lawyer-service. */
export const FILE_PROCESSING_STATUS = {
  QUEUED: "queued",
  PROCESSING: "processing",
  COMPLETED: "completed",
  PARTIALLY_COMPLETED: "partially_completed",
  FAILED: "failed",
} as const;

export type FileProcessingStatus =
  (typeof FILE_PROCESSING_STATUS)[keyof typeof FILE_PROCESSING_STATUS];

export function isFileProcessingReady(status: string | null | undefined): boolean {
  return (
    status === FILE_PROCESSING_STATUS.COMPLETED ||
    status === FILE_PROCESSING_STATUS.PARTIALLY_COMPLETED
  );
}

export function isFileProcessingFailed(status: string | null | undefined): boolean {
  return status === FILE_PROCESSING_STATUS.FAILED;
}

export function isFileProcessingInProgress(status: string | null | undefined): boolean {
  return (
    status === FILE_PROCESSING_STATUS.QUEUED || status === FILE_PROCESSING_STATUS.PROCESSING
  );
}
