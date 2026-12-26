import * as tus from "tus-js-client";

export type TusHandlers = { onProgress: (pct: number) => void; onError: (msg: string) => void; onSuccess: () => void };

/** Resumable upload to a private Supabase bucket. Re-running with the same file resumes where it stopped. */
export async function startTus(opts: { bucket: string; objectName: string; file: File; accessToken: string } & TusHandlers) {
  const upload = new tus.Upload(opts.file, {
    endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
    retryDelays: [0, 2000, 5000, 10000, 20000],
    headers: { authorization: `Bearer ${opts.accessToken}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
    uploadDataDuringCreation: true,
    removeFingerprintOnSuccess: true,
    metadata: { bucketName: opts.bucket, objectName: opts.objectName, contentType: opts.file.type || "video/mp4", cacheControl: "3600" },
    chunkSize: 6 * 1024 * 1024,
    onError: (e) => opts.onError(String(e.message ?? e)),
    onProgress: (sent, total) => opts.onProgress(Math.round((sent / total) * 100)),
    onSuccess: opts.onSuccess,
  });
  const previous = await upload.findPreviousUploads();
  if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
  upload.start();
}
