import { env } from "cloudflare:workers";
import { api } from "../../../api.js";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { return api(request, env); }
export const POST = GET;
export const PATCH = GET;
export const DELETE = GET;
