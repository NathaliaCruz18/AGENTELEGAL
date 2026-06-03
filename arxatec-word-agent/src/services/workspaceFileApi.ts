import { buildWorkspaceApiPath } from "../config/apiUrls";
import type { FileProcessingStatus } from "../types/fileProcessing";
import { lawyerApiFetch, parseLawyerApiJson } from "./lawyerApiFetch";

export type UploadWorkspaceFileResult = {
  id: string;
  name: string;
  processing_status: FileProcessingStatus;
};

export type WorkspaceFileMeta = {
  id: string;
  name: string;
  processing_status?: FileProcessingStatus | null;
};

export async function uploadWorkspaceFile(params: {
  apiBaseUrl: string;
  workspaceId: string;
  accessToken: string;
  file: Blob;
  fileName: string;
  replaceFileId?: string;
  signal?: AbortSignal;
}): Promise<UploadWorkspaceFileResult> {
  const url = buildWorkspaceApiPath(params.apiBaseUrl, params.workspaceId, "/files/upload");
  const form = new FormData();
  form.append("file", params.file, params.fileName);
  form.append("module", "unit");
  if (params.replaceFileId) {
    form.append("fileId", params.replaceFileId);
    form.append("isReplacement", "true");
  }

  const response = await lawyerApiFetch(url, {
    method: "POST",
    accessToken: params.accessToken,
    body: form,
    signal: params.signal,
  });

  return parseLawyerApiJson<UploadWorkspaceFileResult>(response);
}

export async function getWorkspaceFileMeta(params: {
  apiBaseUrl: string;
  workspaceId: string;
  accessToken: string;
  fileId: string;
  signal?: AbortSignal;
}): Promise<WorkspaceFileMeta> {
  const url = buildWorkspaceApiPath(
    params.apiBaseUrl,
    params.workspaceId,
    `/files/${params.fileId}`,
  );
  const response = await lawyerApiFetch(url, {
    method: "GET",
    accessToken: params.accessToken,
    signal: params.signal,
  });
  return parseLawyerApiJson<WorkspaceFileMeta>(response);
}
