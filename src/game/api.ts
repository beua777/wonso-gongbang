// 서버 요청 한 곳. 로그인했으면 로그인 표를 함께 보내고, 실패는 화면에 보일 문장으로 돌려준다(예외를 던지지 않는다).
import { accessToken } from "./account";

export type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string; data?: Record<string, unknown> };

const OFFLINE = "인터넷에 연결되지 않았어요. 연결을 확인하고 다시 시도해 주세요.";

export async function call<T = Record<string, any>>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const token = await accessToken().catch(() => null);
  if (token) headers.authorization = `Bearer ${token}`;
  try {
    const r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.ok) return { ok: true, status: r.status, data: data as T };
    return { ok: false, status: r.status, error: typeof data.error === "string" ? data.error : r.status === 429 ? "잠시 뒤 다시 시도해 주세요." : "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.", data };
  } catch {
    return { ok: false, status: 0, error: OFFLINE };
  }
}
