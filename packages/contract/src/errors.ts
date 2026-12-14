/* 接口报错：服务端抛出或返回它，客户端解析成同一个类，code 用来区分具体原因。 */

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code = "error") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/** 写进响应体的形状 */
export interface ApiErrorBody {
  error: { code: string; message: string };
}
