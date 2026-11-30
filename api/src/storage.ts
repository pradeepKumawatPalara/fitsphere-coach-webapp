import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

// Object storage through signed links (CW-ADR-027): the browser sends and reads the file directly,
// the API never handles the bytes, and the R2 keys never leave the server. The content type and
// the exact size are part of the signature, so R2 refuses any other file.

export type ObjectStorage = {
  signPut(key: string, contentType: string, sizeBytes: number): Promise<string>
  signGet(key: string): Promise<string>
}

export type StorageSettings = {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

const PUT_SECONDS = 10 * 60
const GET_SECONDS = 5 * 60

export function createS3Storage(settings: StorageSettings): ObjectStorage {
  const client = new S3Client({
    endpoint: settings.endpoint,
    region: settings.region,
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    forcePathStyle: true,
  })
  return {
    signPut: (key, contentType, sizeBytes) =>
      getSignedUrl(
        client,
        new PutObjectCommand({ Bucket: settings.bucket, Key: key, ContentType: contentType, ContentLength: sizeBytes }),
        { expiresIn: PUT_SECONDS, signableHeaders: new Set(['content-type', 'content-length']) },
      ),
    signGet: (key) => getSignedUrl(client, new GetObjectCommand({ Bucket: settings.bucket, Key: key }), { expiresIn: GET_SECONDS }),
  }
}

/** Keys are made of ids only, never names or emails. */
export const avatarKey = (userId: string) => `coach-members/${userId}/avatar.jpg`
export const MAX_AVATAR_BYTES = 1024 * 1024
