import type { ApiClient } from "./client";
import { httpApi } from "./http";

export { ApiError } from "./client";
export type { ApiClient } from "./client";

/** 页面只从这里取数据。 */
export const api: ApiClient = httpApi;
