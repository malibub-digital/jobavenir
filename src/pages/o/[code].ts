import type { APIRoute } from "astro";
import { getJobSlugByShortCode } from "../../lib/db";

export const prerender = false;

export const GET: APIRoute = async ({ params, redirect }) => {
  const code = params.code || "";
  const slug = await getJobSlugByShortCode(code);

  if (!slug) {
    return redirect("/opportunites", 302);
  }

  return redirect(
    `/opportunites/${encodeURIComponent(slug)}?utm_source=whatsapp&utm_medium=share-button&utm_campaign=partage-opportunite`,
    302
  );
};
