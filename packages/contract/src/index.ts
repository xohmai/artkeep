/* 共用约定的出口。只用类型的话从 @artkeep/contract/types 取，不会带进任何运行时代码。 */

export type * from "./types.ts";

export { ApiError, type ApiErrorBody } from "./errors.ts";
export {
  contentTypeOf,
  extOf,
  isActiveContent,
  isTextLike,
  kindOf,
  KIND_EXTS,
  responseContentType,
} from "./kind.ts";
export { AUDIT_CATEGORIES, AUDIT_CATEGORY_LABEL, categoryOf } from "./audit.ts";
export { formatBytes, ID_ALPHABET, randomId } from "./format.ts";
export {
  API_KEY_DISPLAY_LENGTH,
  API_KEY_PREFIX,
  API_KEY_SCOPES,
  ARTIFACT_ID_LENGTH,
  DAY,
  DEFAULT_LIMITS,
  DEFAULT_VISIBILITY,
  HANDLE_MAX_LENGTH,
  HANDLE_RE,
  NAME_MAX_LENGTH,
  PASSPHRASE_HEADER,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  ROLE_LABEL,
  SESSION_COOKIE,
  VISIBILITIES,
  VISIBILITY_LABEL,
} from "./constants.ts";
