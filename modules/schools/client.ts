export * from './infrastructure/manual-directory-client.ts';
// Browser-safe directory helpers. The public barrel also exports server code
// that imports node:crypto, which breaks the client bundle.
export {
  DIRECTORY_CAMPUS_FIELDS, directoryValuesEqual, campusTitle,
  type DirectoryCommand, type DirectoryDetail, type DirectoryListResult, type DirectoryValue,
} from './domain/manual-directory.ts';
export { DIRECTORY_OPTIONS } from './domain/directory-options.ts';
