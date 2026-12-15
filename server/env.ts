export interface Statement {
  bind(...values: unknown[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}
export interface DatabaseSession {
  prepare(sql: string): Statement
  batch(statements: Statement[]): Promise<unknown[]>
}
export interface BucketObject { body: ReadableStream<Uint8Array>; httpMetadata?: { contentType?: string } }
export interface Bucket {
  put(key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string } }): Promise<unknown>
  get(key: string): Promise<BucketObject | null>
  delete(key: string): Promise<void>
}
export interface Env {
  DB: DatabaseSession & { withSession(constraint: 'first-primary'): DatabaseSession }
  OWNER_USERNAME?: string
  EDIT_PASSWORD_HASH?: string
  PUBLIC_READ_ACCESS?: string
  AMAP_KEY?: string
  MEDIA?: Bucket
}
