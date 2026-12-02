import type { APIRoute } from "astro";
import { getIdeaSlugByShortCode } from "../../lib/db";

export const prerender = false;

export const GET: APIRoute = async ({ params, redirect }) => {
  const code = params.code || "";
  const slug = await getIdeaSlugByShortCode(code);

  if (!slug) {
    return redirect("/idees", 302);
  }

  return redirect(
    `/idees/${encodeURIComponent(slug)}?utm_source=whatsapp&utm_medium=share-button&utm_campaign=partage-idee`,
    302
  );
};
