import { APIRequestContext, expect, request } from "@playwright/test";

export const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:7860";
export const API = `${BASE_URL}/api/v1`;
export const ADMIN_USER = process.env.LANGFLOW_ADMIN_USER ?? "admin";
export const ADMIN_PASSWORD = process.env.LANGFLOW_ADMIN_PASSWORD ?? "Admin@12345";

export interface TestUser {
  id: string;
  username: string;
  password: string;
}

/** Collision-free name so tests can run repeatedly against the same DB. */
export function uniqueName(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Fresh request context with no cookies, i.e. an anonymous HTTP client. */
export function anonymousClient(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE_URL });
}

/** POST /api/v1/login with form data, returns the raw response. */
export function loginRequest(client: APIRequestContext, username: string, password: string) {
  return client.post(`${API}/login`, { form: { username, password } });
}

export async function getToken(username: string, password: string): Promise<string> {
  const client = await anonymousClient();
  const res = await loginRequest(client, username, password);
  expect(res.status(), `login for ${username}`).toBe(200);
  const body = await res.json();
  await client.dispose();
  return body.access_token as string;
}

/** API client authenticated with a bearer token. */
export async function authedClient(token: string): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
}

export async function adminClient(): Promise<APIRequestContext> {
  return authedClient(await getToken(ADMIN_USER, ADMIN_PASSWORD));
}

/** Public self-registration endpoint (same call the Sign Up page makes). */
export async function signUp(username: string, password: string) {
  const client = await anonymousClient();
  const res = await client.post(`${API}/users/`, { data: { username, password } });
  const status = res.status();
  const body = await res.json().catch(() => ({}));
  await client.dispose();
  return { status, body };
}

/** Admin approval step: Langflow creates self-registered users as inactive. */
export async function activateUser(admin: APIRequestContext, userId: string) {
  const res = await admin.patch(`${API}/users/${userId}`, { data: { is_active: true } });
  expect(res.status(), "admin activates user").toBe(200);
}

/** Registers + approves a brand new user through the public API. */
export async function createActiveUser(admin: APIRequestContext, prefix = "user"): Promise<TestUser> {
  const username = uniqueName(prefix);
  const password = "Passw0rd!" + Math.random().toString(36).slice(2, 6);
  const { status, body } = await signUp(username, password);
  expect(status, "sign up").toBe(201);
  await activateUser(admin, body.id);
  return { id: body.id, username, password };
}

export async function createFlow(client: APIRequestContext, name: string, data: object = { nodes: [], edges: [] }) {
  const res = await client.post(`${API}/flows/`, { data: { name, data } });
  expect(res.status(), "create flow").toBe(201);
  return (await res.json()) as { id: string; name: string; folder_id: string };
}
